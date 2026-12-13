import { nativeImage } from 'electron';
import type {
  LiveViewingFrame,
  LiveViewingState,
  LiveViewingStatus,
  ScreenDiffResult,
} from '../../src/types/perception';
import type { ScreenCaptureService } from '../screenCaptureService';
import {
  ScreenDiffService,
  DIFF_GRID_WIDTH,
  DIFF_GRID_HEIGHT,
} from './ScreenDiffService';

export const DEFAULT_LIVE_FPS = 3;
export const MIN_LIVE_FPS = 1;
export const MAX_LIVE_FPS = 5;
export const DEFAULT_FRAME_FRESHNESS_TTL_MS = 5000;

export type LiveFrameListener = (frame: LiveViewingFrame) => void;
export type LiveStatusListener = (status: LiveViewingStatus) => void;

export class LiveScreenViewer {
  private screenCaptureService: ScreenCaptureService;
  private screenDiffService: ScreenDiffService;

  private state: LiveViewingState = 'stopped';
  private sessionId: string | null = null;
  private sourceId: string | null = null;
  private sourceName: string | null = null;
  private fps: number = DEFAULT_LIVE_FPS;
  private frameCount = 0;
  private lastFrameTimestamp: number | null = null;
  private error: string | null = null;

  private timer: NodeJS.Timeout | null = null;
  private isCapturingFrame = false;

  // Bounded single-frame in-memory cache for user-triggered analysis (never written to disk)
  private latestFrameBuffer: Buffer | null = null;
  private latestFrameMeta: {
    sessionId: string;
    sequence: number;
    sourceId: string;
    sourceName: string;
    width: number;
    height: number;
    timestamp: number;
    screenDiff: ScreenDiffResult | null;
  } | null = null;

  private frameListeners: Set<LiveFrameListener> = new Set();
  private statusListeners: Set<LiveStatusListener> = new Set();

  constructor(deps: {
    screenCaptureService: ScreenCaptureService;
    screenDiffService?: ScreenDiffService;
  }) {
    this.screenCaptureService = deps.screenCaptureService;
    this.screenDiffService = deps.screenDiffService || new ScreenDiffService();
  }

  public onFrame(listener: LiveFrameListener): () => void {
    this.frameListeners.add(listener);
    return () => this.frameListeners.delete(listener);
  }

  public onStatusChange(listener: LiveStatusListener): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  public getStatus(): LiveViewingStatus {
    return {
      state: this.state,
      sessionId: this.sessionId,
      sourceId: this.sourceId,
      sourceName: this.sourceName,
      fps: this.fps,
      frameCount: this.frameCount,
      lastFrameTimestamp: this.lastFrameTimestamp,
      error: this.error,
    };
  }

  /**
   * Returns the latest in-memory frame buffer & metadata ONLY if a live session is actively running
   * and the frame is within the freshness TTL (default 5 seconds).
   * Never returns paused, stopped, or stale frames.
   */
  public getLatestFrameForAnalysis(maxAgeMs: number = DEFAULT_FRAME_FRESHNESS_TTL_MS): {
    buffer: Buffer;
    sessionId: string;
    sequence: number;
    sourceId: string;
    sourceName: string;
    width: number;
    height: number;
    timestamp: number;
    screenDiff: ScreenDiffResult | null;
  } | null {
    if (
      this.state !== 'running' ||
      !this.latestFrameBuffer ||
      !this.latestFrameMeta
    ) {
      return null;
    }
    if (Date.now() - this.latestFrameMeta.timestamp > maxAgeMs) {
      return null;
    }
    return {
      buffer: this.latestFrameBuffer,
      ...this.latestFrameMeta,
    };
  }

  public async start(
    sourceId: string,
    options?: { fps?: number }
  ): Promise<LiveViewingStatus> {
    if (!sourceId || typeof sourceId !== 'string' || !sourceId.trim()) {
      this.state = 'error';
      this.error = 'A valid screen or window source ID is required.';
      this.emitStatus();
      return this.getStatus();
    }

    // Safely stop any existing session before starting a new one (prevents duplicate loops)
    if (this.state !== 'stopped') {
      this.stop();
    }

    const requestedFps = options?.fps ?? DEFAULT_LIVE_FPS;
    this.fps = Math.max(MIN_LIVE_FPS, Math.min(MAX_LIVE_FPS, Math.round(requestedFps)));
    this.state = 'starting';
    this.sourceId = sourceId.trim();
    this.sourceName = null;
    this.frameCount = 0;
    this.lastFrameTimestamp = null;
    this.error = null;
    this.sessionId = `live-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    this.screenDiffService.clear();
    this.emitStatus();

    const activeSession = this.sessionId;

    // Verify source with an initial frame capture before entering steady running loop
    try {
      await this.captureAndEmitFrame(activeSession);
      if (this.sessionId !== activeSession) {
        return this.getStatus();
      }
      this.state = 'running';
      this.emitStatus();
      this.scheduleNextTick(activeSession);
    } catch (err: any) {
      if (this.sessionId === activeSession) {
        this.cleanupSessionResources();
        this.state = 'error';
        this.error = err?.message || 'Failed to start live screen viewing.';
        this.emitStatus();
      }
    }

    return this.getStatus();
  }

  public pause(): LiveViewingStatus {
    if (this.state !== 'running') {
      return this.getStatus();
    }
    this.clearTimer();
    this.state = 'paused';
    this.emitStatus();
    return this.getStatus();
  }

  public resume(): LiveViewingStatus {
    if (this.state !== 'paused' || !this.sessionId || !this.sourceId) {
      return this.getStatus();
    }
    this.state = 'running';
    this.error = null;
    this.emitStatus();
    this.scheduleNextTick(this.sessionId);
    return this.getStatus();
  }

  public stop(): LiveViewingStatus {
    if (this.state === 'stopped') {
      return this.getStatus();
    }
    this.state = 'stopping';
    this.emitStatus();

    this.cleanupSessionResources();
    this.state = 'stopped';
    this.error = null;
    this.emitStatus();
    return this.getStatus();
  }

  public dispose(): void {
    this.stop();
    this.frameListeners.clear();
    this.statusListeners.clear();
  }

  private cleanupSessionResources(): void {
    this.clearTimer();
    this.sessionId = null;
    this.sourceId = null;
    this.sourceName = null;
    this.latestFrameBuffer = null;
    this.latestFrameMeta = null;
    this.isCapturingFrame = false;
    this.screenDiffService.clear();
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private scheduleNextTick(expectedSessionId: string): void {
    this.clearTimer();
    if (this.state !== 'running' || this.sessionId !== expectedSessionId) {
      return;
    }

    const intervalMs = Math.round(1000 / this.fps);
    this.timer = setTimeout(async () => {
      if (this.state !== 'running' || this.sessionId !== expectedSessionId) {
        return;
      }
      if (!this.isCapturingFrame) {
        try {
          await this.captureAndEmitFrame(expectedSessionId);
        } catch (err: any) {
          if (this.sessionId === expectedSessionId && this.state === 'running') {
            this.cleanupSessionResources();
            this.state = 'error';
            this.error = err?.message || 'Live screen capture failed.';
            this.emitStatus();
            return;
          }
        }
      }
      this.scheduleNextTick(expectedSessionId);
    }, intervalMs);
  }

  private async captureAndEmitFrame(expectedSessionId: string): Promise<void> {
    if (!this.sourceId || this.sessionId !== expectedSessionId) {
      return;
    }

    this.isCapturingFrame = true;
    try {
      const captured = await this.screenCaptureService.captureSourceFrame(this.sourceId, {
        previewMaxWidth: 640,
        analysisMaxWidth: 1280,
        jpegQuality: 70,
      });

      // Guard against stale frames arriving after stop/pause/restart
      if (
        this.sessionId !== expectedSessionId ||
        (this.state !== 'starting' && this.state !== 'running')
      ) {
        return;
      }

      const now = Date.now();
      this.sourceName = captured.sourceName;
      this.frameCount += 1;
      this.lastFrameTimestamp = now;

      const screenDiff = this.computeDiff(
        captured.buffer,
        captured.width,
        captured.height,
        now
      );

      // Replace previous buffer reference cleanly (only keep latest frame)
      this.latestFrameBuffer = captured.buffer;
      this.latestFrameMeta = {
        sessionId: expectedSessionId,
        sequence: this.frameCount,
        sourceId: this.sourceId,
        sourceName: captured.sourceName,
        width: captured.width,
        height: captured.height,
        timestamp: now,
        screenDiff,
      };

      const frame: LiveViewingFrame = {
        sessionId: expectedSessionId,
        sequence: this.frameCount,
        sourceId: this.sourceId,
        sourceName: captured.sourceName,
        previewDataUrl: captured.previewDataUrl,
        width: captured.width,
        height: captured.height,
        timestamp: now,
        screenDiff,
      };

      for (const listener of this.frameListeners) {
        try {
          listener(frame);
        } catch {}
      }
    } finally {
      this.isCapturingFrame = false;
    }
  }

  private computeDiff(
    jpegBuffer: Buffer,
    width: number,
    height: number,
    timestamp: number
  ): ScreenDiffResult | null {
    try {
      let grid: Uint8Array;
      if (nativeImage && typeof nativeImage.createFromBuffer === 'function') {
        const img = nativeImage.createFromBuffer(jpegBuffer);
        if (!img.isEmpty()) {
          const resized = img.resize({ width: DIFF_GRID_WIDTH, height: DIFF_GRID_HEIGHT });
          grid = this.screenDiffService.computeGridSignatureFromBitmap(
            resized.toBitmap(),
            DIFF_GRID_WIDTH,
            DIFF_GRID_HEIGHT
          );
          return this.screenDiffService.compareAndUpdate(grid, width, height, timestamp);
        }
      }
      grid = new Uint8Array(DIFF_GRID_WIDTH * DIFF_GRID_HEIGHT);
      for (let i = 0; i < grid.length && jpegBuffer.length > 0; i++) {
        grid[i] =
          jpegBuffer[
            (i * Math.max(1, Math.floor(jpegBuffer.length / grid.length))) % jpegBuffer.length
          ];
      }
      return this.screenDiffService.compareAndUpdate(grid, width, height, timestamp);
    } catch {
      return null;
    }
  }

  private emitStatus(): void {
    const snap = this.getStatus();
    for (const listener of this.statusListeners) {
      try {
        listener(snap);
      } catch {}
    }
  }
}

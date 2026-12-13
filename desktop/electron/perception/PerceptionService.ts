import { nativeImage, type BrowserWindow } from 'electron';
import type {
  OcrResult,
  PerceptionSnapshot,
  PerceptionStatus,
  ScreenDiffResult,
} from '../../src/types/perception';
import type { ScreenCaptureService } from '../screenCaptureService';
import { ActiveWindowService } from './ActiveWindowService';
import { LocalOcrService } from './LocalOcrService';
import { UiElementExtractor } from './UiElementExtractor';
import {
  ScreenDiffService,
  DIFF_GRID_WIDTH,
  DIFF_GRID_HEIGHT,
} from './ScreenDiffService';
import { PerceptionContextBuilder } from './PerceptionContextBuilder';

export class PerceptionService {
  private screenCaptureService: ScreenCaptureService;
  private activeWindowService: ActiveWindowService;
  private ocrService: LocalOcrService;
  private uiExtractor: UiElementExtractor;
  private screenDiffService: ScreenDiffService;
  private contextBuilder: PerceptionContextBuilder;

  private observationPaused = false;
  private latestSnapshot: PerceptionSnapshot | null = null;
  private inflightPerception: Promise<PerceptionSnapshot> | null = null;
  private snapshotListeners: Set<(snapshot: PerceptionSnapshot | null) => void> = new Set();

  constructor(deps: {
    screenCaptureService: ScreenCaptureService;
    activeWindowService?: ActiveWindowService;
    ocrService?: LocalOcrService;
    uiExtractor?: UiElementExtractor;
    screenDiffService?: ScreenDiffService;
    contextBuilder?: PerceptionContextBuilder;
  }) {
    this.screenCaptureService = deps.screenCaptureService;
    this.activeWindowService = deps.activeWindowService || new ActiveWindowService();
    this.ocrService = deps.ocrService || new LocalOcrService();
    this.uiExtractor = deps.uiExtractor || new UiElementExtractor();
    this.screenDiffService = deps.screenDiffService || new ScreenDiffService();
    this.contextBuilder = deps.contextBuilder || new PerceptionContextBuilder();
  }

  public getStatus(): PerceptionStatus {
    return {
      observationPaused: this.observationPaused,
      hasActiveSnapshot: this.latestSnapshot !== null,
      lastCaptureTimestamp: this.latestSnapshot?.timestamp ?? null,
      ocrAvailable: this.ocrService.isLastKnownAvailable(),
      activeWindowSupported: this.activeWindowService.isSupportedPlatform(),
    };
  }

  public getLatestSnapshot(): PerceptionSnapshot | null {
    return this.latestSnapshot;
  }

  public onSnapshotChange(
    listener: (snapshot: PerceptionSnapshot | null) => void
  ): () => void {
    this.snapshotListeners.add(listener);
    return () => this.snapshotListeners.delete(listener);
  }

  public recordSnapshot(snapshot: PerceptionSnapshot | null): void {
    this.latestSnapshot = snapshot;
    for (const listener of this.snapshotListeners) {
      try {
        listener(snapshot);
      } catch {}
    }
  }

  public computeScreenDiffFromBuffer(
    jpegBuffer: Buffer,
    width: number,
    height: number,
    timestamp: number = Date.now()
  ): ScreenDiffResult {
    const signature = this.computeSignatureFromJpeg(jpegBuffer, width, height);
    return this.screenDiffService.compareAndUpdate(signature, width, height, timestamp);
  }

  public pauseObservation(): PerceptionStatus {
    this.observationPaused = true;
    console.log('[PerceptionService] Screen observation paused by user.');
    return this.getStatus();
  }

  public resumeObservation(): PerceptionStatus {
    this.observationPaused = false;
    console.log('[PerceptionService] Screen observation resumed by user.');
    return this.getStatus();
  }

  public clearContext(): void {
    this.screenDiffService.clear();
    this.recordSnapshot(null);
    console.log('[PerceptionService] In-memory perception context cleared.');
  }

  /**
   * Inspects only the active foreground window without capturing a screenshot.
   */
  public async inspectActiveWindow() {
    if (this.observationPaused) {
      return {
        activeWindow: null,
        rawUiElements: [],
        error: 'Perception observation is currently paused.',
      };
    }
    return await this.activeWindowService.getActiveWindow({ includeUiElements: true });
  }

  /**
   * Performs user-initiated perception:
   * 1. Inspects active foreground window & UIA elements before hiding AURA.
   * 2. Captures primary display via ScreenCaptureService (preserving single-use token & TTL).
   * 3. Computes lightweight screen diff in memory.
   * 4. Runs local WinRT OCR in memory without disk writes.
   * 5. Builds structured PerceptionSnapshot.
   */
  public async captureAndPerceive(
    mainWindow?: BrowserWindow | null
  ): Promise<PerceptionSnapshot> {
    if (this.observationPaused) {
      throw new Error('Screen perception is paused. Resume observation before capturing.');
    }

    if (this.inflightPerception) {
      return this.inflightPerception;
    }

    this.inflightPerception = this.executePerception(mainWindow).finally(() => {
      this.inflightPerception = null;
    });

    return this.inflightPerception;
  }

  private async executePerception(
    mainWindow?: BrowserWindow | null
  ): Promise<PerceptionSnapshot> {
    const errors: string[] = [];
    const unavailableCapabilities: string[] = [];
    const timestamp = Date.now();

    // 1. Inspect foreground window BEFORE hiding AURA window so we capture the user's focus
    const windowRes = await this.activeWindowService.getActiveWindow({
      includeUiElements: true,
    });
    if (windowRes.error) {
      errors.push(windowRes.error);
    }

    const activeWindow = windowRes.activeWindow;
    if (activeWindow && !activeWindow.eligibleForCapture) {
      const reason =
        activeWindow.ineligibilityReason || 'Active window is not eligible for capture.';
      errors.push(reason);

      const emptyOcr: OcrResult = {
        available: this.ocrService.isLastKnownAvailable(),
        engine: 'Windows.Media.Ocr',
        text: '',
        redactedText: '',
        lines: [],
        confidence: null,
        confidenceNote: 'Skipped OCR because foreground window is ineligible for capture.',
        durationMs: 0,
      };

      const snapshot = this.contextBuilder.build({
        captureId: null,
        timestamp,
        activeWindow,
        screenDiff: null,
        ocrResult: emptyOcr,
        uiElements: this.uiExtractor.extract({ activeWindow, rawUiaElements: [] }),
        userInitiated: true,
        observationPaused: this.observationPaused,
        errors,
        unavailableCapabilities,
      });

      this.recordSnapshot(snapshot);
      return snapshot;
    }

    // 2. Capture primary display and immediately consume single-use token
    let captureResult;
    let storedCapture = null;
    try {
      captureResult = await this.screenCaptureService.capturePrimaryDisplay(mainWindow);
      storedCapture = this.screenCaptureService.consumeCapture(captureResult.captureId);
    } catch (capErr: any) {
      errors.push(capErr?.message || 'Screen capture failed.');
      const fallbackOcr: OcrResult = {
        available: this.ocrService.isLastKnownAvailable(),
        engine: 'Windows.Media.Ocr',
        text: '',
        redactedText: '',
        lines: [],
        confidence: null,
        confidenceNote: 'Skipped OCR because screen capture failed.',
        durationMs: 0,
      };

      const snapshot = this.contextBuilder.build({
        captureId: null,
        timestamp,
        activeWindow,
        screenDiff: null,
        ocrResult: fallbackOcr,
        uiElements: this.uiExtractor.extract({
          activeWindow,
          rawUiaElements: windowRes.rawUiElements,
        }),
        userInitiated: true,
        observationPaused: this.observationPaused,
        errors,
        unavailableCapabilities,
      });
      this.recordSnapshot(snapshot);
      return snapshot;
    }

    let screenDiff: ScreenDiffResult | null = null;
    let ocrResult: OcrResult;

    try {
      // 3. Lightweight screen diff in memory
      if (storedCapture) {
        try {
          const signature = this.computeSignatureFromJpeg(
            storedCapture.buffer,
            storedCapture.width,
            storedCapture.height
          );
          screenDiff = this.screenDiffService.compareAndUpdate(
            signature,
            storedCapture.width,
            storedCapture.height,
            timestamp
          );
        } catch (diffErr: any) {
          errors.push(`Screen diff failed: ${diffErr?.message || String(diffErr)}`);
        }
      }

      // 4. Local OCR in memory
      if (storedCapture) {
        ocrResult = await this.ocrService.recognizeBuffer(storedCapture.buffer);
        if (ocrResult.error) {
          errors.push(ocrResult.error);
        }
      } else {
        ocrResult = {
          available: false,
          engine: 'Windows.Media.Ocr',
          text: '',
          redactedText: '',
          lines: [],
          confidence: null,
          confidenceNote: 'Captured buffer unavailable for OCR.',
          durationMs: 0,
          error: 'Captured image buffer missing or expired.',
        };
      }
    } finally {
      // Ensure capture token & buffer references are always cleaned up, even on failure
      if (captureResult?.captureId) {
        this.screenCaptureService.discardCapture(captureResult.captureId);
      }
      storedCapture = null;
    }

    // 5. Extract structured UI elements
    const uiElements = this.uiExtractor.extract({
      activeWindow,
      rawUiaElements: windowRes.rawUiElements,
      ocrResult,
    });

    // 6. Build structured snapshot (privacy-safe, never logs raw OCR text)
    const snapshot = this.contextBuilder.build({
      captureId: captureResult.captureId,
      previewDataUrl: captureResult.previewDataUrl,
      timestamp,
      activeWindow,
      screenDimensions: { width: captureResult.width, height: captureResult.height },
      screenDiff,
      ocrResult,
      uiElements,
      userInitiated: true,
      observationPaused: this.observationPaused,
      errors,
      unavailableCapabilities,
    });

    this.recordSnapshot(snapshot);

    console.log(
      `[PerceptionService] Snapshot built: app=${activeWindow?.processName || 'none'}, ` +
        `ocrLines=${ocrResult.lines.length}, uiElements=${uiElements.length}, ` +
        `changed=${screenDiff?.changed ?? 'n/a'}`
    );

    return snapshot;
  }

  private computeSignatureFromJpeg(
    jpegBuffer: Buffer,
    width: number,
    height: number
  ): Uint8Array {
    try {
      if (nativeImage && typeof nativeImage.createFromBuffer === 'function') {
        const img = nativeImage.createFromBuffer(jpegBuffer);
        if (!img.isEmpty()) {
          const resized = img.resize({ width: DIFF_GRID_WIDTH, height: DIFF_GRID_HEIGHT });
          const bitmap = resized.toBitmap();
          return this.screenDiffService.computeGridSignatureFromBitmap(
            bitmap,
            DIFF_GRID_WIDTH,
            DIFF_GRID_HEIGHT
          );
        }
      }
    } catch {
      // Fallback for headless test environments without Electron nativeImage
    }

    // Deterministic compact fallback signature from compressed buffer bytes
    const grid = new Uint8Array(DIFF_GRID_WIDTH * DIFF_GRID_HEIGHT);
    if (jpegBuffer.length > 0) {
      for (let i = 0; i < grid.length; i++) {
        grid[i] = jpegBuffer[(i * Math.max(1, Math.floor(jpegBuffer.length / grid.length))) % jpegBuffer.length];
      }
    }
    void width;
    void height;
    return grid;
  }
}

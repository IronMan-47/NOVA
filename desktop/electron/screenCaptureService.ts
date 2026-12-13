import { desktopCapturer, screen, BrowserWindow } from 'electron';
import type { ScreenCaptureResult } from '../src/types/screen';
import type { CaptureSourceInfo } from '../src/types/perception';

export interface StoredCapture {
  id: string;
  buffer: Buffer;
  base64: string;
  previewDataUrl: string;
  width: number;
  height: number;
  createdAt: number;
  expiresAt: number;
}

export const CAPTURE_TTL_MS = 120000; // 2 minutes expiration
export const MAX_CAPTURE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB max

export class ScreenCaptureService {
  private captures: Map<string, StoredCapture> = new Map();
  private cleanupInterval: NodeJS.Timeout | null = null;

  constructor() {
    // Periodic garbage collection for expired captures every 30 seconds
    this.cleanupInterval = setInterval(() => {
      this.cleanupExpired();
    }, 30000);
  }

  public async capturePrimaryDisplay(mainWindow?: BrowserWindow | null): Promise<ScreenCaptureResult> {
    const wasVisible = mainWindow ? mainWindow.isVisible() : false;

    try {
      // 1. Temporarily hide AURA window so it doesn't capture itself
      if (mainWindow && wasVisible) {
        mainWindow.hide();
        // Give Windows DWM compositor 200ms to repaint underlying desktop
        await new Promise((resolve) => setTimeout(resolve, 200));
      }

      // 2. Query primary display metrics
      const primaryDisplay = screen.getPrimaryDisplay();
      const bounds = primaryDisplay.bounds;

      // Scale appropriately: max width 1600px to optimize local LLM token budget & inference latency
      const maxDimension = 1600;
      const scale = Math.min(1, maxDimension / Math.max(bounds.width, bounds.height));
      const targetWidth = Math.round(bounds.width * scale);
      const targetHeight = Math.round(bounds.height * scale);

      // 3. Desktop capturer query for screen sources
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: targetWidth, height: targetHeight },
      });

      if (!sources || sources.length === 0) {
        throw new Error('No desktop display source detected for capture.');
      }

      // Match primary display source by id or fallback to the first screen source
      const primarySource =
        sources.find((s) => s.display_id === primaryDisplay.id.toString()) || sources[0];

      if (!primarySource || !primarySource.thumbnail || primarySource.thumbnail.isEmpty()) {
        throw new Error('Desktop capturer returned an empty thumbnail.');
      }

      // 4. Encode to efficient JPEG (quality 80)
      const jpegBuffer = primarySource.thumbnail.toJPEG(80);
      if (jpegBuffer.length > MAX_CAPTURE_SIZE_BYTES) {
        throw new Error('Screenshot exceeded the 5MB payload limit.');
      }

      const base64 = jpegBuffer.toString('base64');

      // 5. Generate a lightweight preview thumbnail (width 320px) for the UI composer card
      const previewThumb = primarySource.thumbnail.resize({ width: 320, quality: 'good' });
      const previewDataUrl = previewThumb.toDataURL();

      // 6. Store in memory with single-use token and 2-minute expiration
      const now = Date.now();
      const expiresAt = now + CAPTURE_TTL_MS;
      const captureId = `cap-${now}-${Math.random().toString(36).substring(2, 9)}`;

      const stored: StoredCapture = {
        id: captureId,
        buffer: jpegBuffer,
        base64,
        previewDataUrl,
        width: targetWidth,
        height: targetHeight,
        createdAt: now,
        expiresAt,
      };

      this.captures.set(captureId, stored);

      console.log(
        `[ScreenCapture] Primary display captured: ${targetWidth}x${targetHeight} (${Math.round(
          jpegBuffer.length / 1024
        )} KB). ID: ${captureId}`
      );

      return {
        captureId,
        previewDataUrl,
        width: targetWidth,
        height: targetHeight,
        createdAt: now,
        expiresAt,
      };
    } finally {
      // 7. Always restore AURA window in finally block
      if (mainWindow && wasVisible && !mainWindow.isDestroyed()) {
        mainWindow.show();
      }
    }
  }

  /**
   * Consumes a capture handle (single-use). Removes it from memory upon retrieval.
   * If expired or non-existent, returns null.
   */
  public consumeCapture(captureId: string): StoredCapture | null {
    this.cleanupExpired();
    const item = this.captures.get(captureId);
    if (!item) return null;

    // Immediately remove from memory (single-use security guarantee)
    this.captures.delete(captureId);

    if (Date.now() > item.expiresAt) {
      console.warn(`[ScreenCapture] Attempted to consume expired capture: ${captureId}`);
      return null;
    }

    return item;
  }

  /**
   * Explicitly discards an unused screenshot (e.g. user clicked remove attachment in UI).
   */
  public discardCapture(captureId: string): boolean {
    const deleted = this.captures.delete(captureId);
    if (deleted) {
      console.log(`[ScreenCapture] Capture discarded by user: ${captureId}`);
    }
    return deleted;
  }

  public getCapture(captureId: string): StoredCapture | null {
    const item = this.captures.get(captureId);
    if (!item || Date.now() > item.expiresAt) return null;
    return item;
  }

  public getCaptureCount(): number {
    this.cleanupExpired();
    return this.captures.size;
  }

  public cleanupExpired(): void {
    const now = Date.now();
    for (const [id, item] of this.captures.entries()) {
      if (now > item.expiresAt) {
        this.captures.delete(id);
      }
    }
  }

  public clearAll(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    this.captures.clear();
  }

  /**
   * Lists available monitors and application windows for user-selected live viewing.
   */
  public async listCaptureSources(): Promise<CaptureSourceInfo[]> {
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 160, height: 90 },
      fetchWindowIcons: false,
    });

    return (sources || [])
      .filter((s) => s.id && s.name && !s.thumbnail.isEmpty())
      .map((s) => ({
        id: s.id,
        name: s.name,
        type: s.id.startsWith('screen:') ? 'screen' : 'window',
        displayId: s.display_id || undefined,
        thumbnailDataUrl: s.thumbnail.toDataURL(),
      }));
  }

  /**
   * Captures a single frame from a specific screen or window source without persisting to disk.
   * Returns a compact preview DataURL for UI rendering and a bounded JPEG buffer for analysis.
   */
  public async captureSourceFrame(
    sourceId: string,
    options?: { previewMaxWidth?: number; analysisMaxWidth?: number; jpegQuality?: number }
  ): Promise<{
    sourceName: string;
    previewDataUrl: string;
    buffer: Buffer;
    width: number;
    height: number;
  }> {
    if (!sourceId || typeof sourceId !== 'string') {
      throw new Error('Invalid capture source ID.');
    }

    const analysisMaxWidth = options?.analysisMaxWidth ?? 1280;
    const previewMaxWidth = options?.previewMaxWidth ?? 640;
    const jpegQuality = options?.jpegQuality ?? 75;

    const targetType = sourceId.startsWith('screen:') ? ['screen'] : ['window', 'screen'];
    const sources = await desktopCapturer.getSources({
      types: targetType as Array<'screen' | 'window'>,
      thumbnailSize: { width: analysisMaxWidth, height: Math.round((analysisMaxWidth * 9) / 16) },
      fetchWindowIcons: false,
    });

    const match = sources.find((s) => s.id === sourceId);
    if (!match || !match.thumbnail || match.thumbnail.isEmpty()) {
      throw new Error(`Capture source "${sourceId}" is unavailable or disconnected.`);
    }

    const size = match.thumbnail.getSize();
    if (size.width <= 0 || size.height <= 0) {
      throw new Error(`Capture source "${match.name}" returned zero-sized frame.`);
    }

    const jpegBuffer = match.thumbnail.toJPEG(jpegQuality);
    if (jpegBuffer.length > MAX_CAPTURE_SIZE_BYTES) {
      throw new Error('Captured frame exceeded the 5MB payload limit.');
    }

    const previewWidth = Math.min(previewMaxWidth, size.width);
    const previewThumb = match.thumbnail.resize({ width: previewWidth, quality: 'good' });
    const previewDataUrl = previewThumb.toDataURL();

    return {
      sourceName: match.name,
      previewDataUrl,
      buffer: jpegBuffer,
      width: size.width,
      height: size.height,
    };
  }
}

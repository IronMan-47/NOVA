import type { ScreenDiffResult } from '../../src/types/perception';

export const DIFF_GRID_WIDTH = 32;
export const DIFF_GRID_HEIGHT = 18;
export const LUMA_NOISE_THRESHOLD = 15; // Ignore subtle anti-aliasing / compression jitter (0-255 scale)
export const MIN_MEANINGFUL_CHANGE_RATIO = 0.02; // 2% of grid cells must change meaningfully

interface StoredGridSnapshot {
  signature: Uint8Array;
  width: number;
  height: number;
  timestamp: number;
}

export class ScreenDiffService {
  private previous: StoredGridSnapshot | null = null;

  /**
   * Computes a compact 32x18 grayscale luma signature from a raw RGBA/BGRA pixel buffer.
   * No full-resolution image data is retained.
   */
  public computeGridSignatureFromBitmap(
    bitmap: Uint8Array | Buffer,
    width: number,
    height: number
  ): Uint8Array {
    const grid = new Uint8Array(DIFF_GRID_WIDTH * DIFF_GRID_HEIGHT);
    if (!bitmap || bitmap.length === 0 || width <= 0 || height <= 0) {
      return grid;
    }

    const bytesPerPixel = 4;
    for (let gy = 0; gy < DIFF_GRID_HEIGHT; gy++) {
      const py = Math.min(height - 1, Math.floor(((gy + 0.5) / DIFF_GRID_HEIGHT) * height));
      for (let gx = 0; gx < DIFF_GRID_WIDTH; gx++) {
        const px = Math.min(width - 1, Math.floor(((gx + 0.5) / DIFF_GRID_WIDTH) * width));
        const offset = (py * width + px) * bytesPerPixel;
        if (offset + 2 < bitmap.length) {
          // Works cleanly for both BGRA (Electron NativeImage toBitmap on Windows) and RGBA
          const c0 = bitmap[offset];
          const c1 = bitmap[offset + 1];
          const c2 = bitmap[offset + 2];
          // Approximate luminance
          const luma = Math.round(0.299 * c2 + 0.587 * c1 + 0.114 * c0);
          grid[gy * DIFF_GRID_WIDTH + gx] = luma;
        }
      }
    }

    return grid;
  }

  /**
   * Compares a newly captured compact grid signature against the previous one.
   * Updates the bounded in-memory previous signature.
   */
  public compareAndUpdate(
    currentSignature: Uint8Array,
    width: number,
    height: number,
    timestamp: number = Date.now()
  ): ScreenDiffResult {
    if (!this.previous) {
      this.previous = {
        signature: new Uint8Array(currentSignature),
        width,
        height,
        timestamp,
      };
      return {
        hasPreviousCapture: false,
        changed: false,
        changeRatio: 0,
        changedRegionsCount: 0,
        resolutionChanged: false,
        currentDimensions: { width, height },
        previousTimestamp: null,
        timestamp,
        summary: 'Initial capture recorded; no prior capture to compare.',
      };
    }

    const prev = this.previous;
    const resolutionChanged = prev.width !== width || prev.height !== height;
    const cellCount = Math.min(prev.signature.length, currentSignature.length);

    let changedCells = 0;
    for (let i = 0; i < cellCount; i++) {
      const diff = Math.abs(currentSignature[i] - prev.signature[i]);
      if (diff > LUMA_NOISE_THRESHOLD) {
        changedCells++;
      }
    }

    const changeRatio = cellCount > 0 ? Number((changedCells / cellCount).toFixed(4)) : 0;
    const changed = resolutionChanged || changeRatio >= MIN_MEANINGFUL_CHANGE_RATIO;

    let summary: string;
    if (resolutionChanged) {
      summary = `Display resolution changed (${prev.width}x${prev.height} -> ${width}x${height}).`;
    } else if (changed) {
      summary = `Screen changed (${Math.round(changeRatio * 100)}% of sampled regions updated).`;
    } else {
      summary = `No meaningful screen change detected (${Math.round(changeRatio * 100)}% minor variance).`;
    }

    this.previous = {
      signature: new Uint8Array(currentSignature),
      width,
      height,
      timestamp,
    };

    return {
      hasPreviousCapture: true,
      changed,
      changeRatio,
      changedRegionsCount: changedCells,
      resolutionChanged,
      previousDimensions: { width: prev.width, height: prev.height },
      currentDimensions: { width, height },
      previousTimestamp: prev.timestamp,
      timestamp,
      summary,
    };
  }

  public hasPrevious(): boolean {
    return this.previous !== null;
  }

  public clear(): void {
    this.previous = null;
  }
}

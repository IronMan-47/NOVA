import { BrowserWindow, screen, app } from 'electron';
import path from 'path';
import fs from 'fs';
import type { WindowMode } from '../src/types/window';

export type WidgetCorner = 'bottom-right' | 'bottom-left' | 'top-left' | 'top-right';

export const DEFAULT_WIDGET_WIDTH = 176;
export const DEFAULT_WIDGET_HEIGHT = 188;
export const MINI_WIDGET_WIDTH = 132;
export const MINI_WIDGET_HEIGHT = 140;

export class WindowManager {
  private win: BrowserWindow | null = null;
  private currentMode: WindowMode = 'widget';
  private widgetPosition: { x: number; y: number } | null = null;
  private compactPosition: { x: number; y: number } | null = null;
  private widgetBoundsSize: { width: number; height: number } = {
    width: DEFAULT_WIDGET_WIDTH,
    height: DEFAULT_WIDGET_HEIGHT,
  };
  private configPath: string = '';
  private legacyConfigPath: string = '';

  constructor(browserWindow: BrowserWindow, initialMode: WindowMode = 'widget') {
    this.win = browserWindow;
    this.currentMode = initialMode;

    try {
      const userDataDir = app.getPath('userData');
      this.configPath = path.join(userDataDir, 'nova-widget-position.json');
      this.legacyConfigPath = path.join(userDataDir, 'aura-widget-position.json');
      this.widgetPosition = this.loadSavedWidgetPosition();
    } catch {
      // In test environments where app.getPath is not available
      this.widgetPosition = null;
    }
  }

  private loadSavedWidgetPosition(): { x: number; y: number } | null {
    const candidatePath =
      this.configPath && fs.existsSync(this.configPath)
        ? this.configPath
        : this.legacyConfigPath && fs.existsSync(this.legacyConfigPath)
          ? this.legacyConfigPath
          : '';
    if (!candidatePath) return null;

    try {
      const data = JSON.parse(fs.readFileSync(candidatePath, 'utf8'));
      if (typeof data.x === 'number' && typeof data.y === 'number') {
        // Validate coordinates against current connected displays
        const display = screen.getDisplayNearestPoint({ x: data.x, y: data.y });
        const workArea = display.workArea;

        const clampedX = Math.max(
          workArea.x,
          Math.min(data.x, workArea.x + workArea.width - this.widgetBoundsSize.width)
        );
        const clampedY = Math.max(
          workArea.y,
          Math.min(data.y, workArea.y + workArea.height - this.widgetBoundsSize.height)
        );

        return { x: clampedX, y: clampedY };
      }
    } catch (err) {
      console.warn('[WindowManager] Could not load saved widget position:', err);
    }
    return null;
  }

  private persistWidgetPosition(x: number, y: number): void {
    if (!this.configPath) return;
    try {
      const dir = path.dirname(this.configPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.configPath, JSON.stringify({ x, y }), 'utf8');
    } catch (err) {
      console.warn('[WindowManager] Could not persist widget position:', err);
    }
  }

  public getMode(): WindowMode {
    return this.currentMode;
  }

  public getPosition(): { x: number; y: number } {
    if (!this.win || this.win.isDestroyed()) {
      return this.widgetPosition ?? { x: 0, y: 0 };
    }
    const bounds = this.win.getBounds();
    return { x: bounds.x, y: bounds.y };
  }

  public setPosition(x: number, y: number): void {
    if (!this.win || this.win.isDestroyed()) return;

    try {
      const display = screen.getDisplayNearestPoint({ x, y });
      const workArea = display.workArea;

      // Keep within usable display boundaries
      const clampedX = Math.max(
        workArea.x,
        Math.min(x, workArea.x + workArea.width - this.widgetBoundsSize.width)
      );
      const clampedY = Math.max(
        workArea.y,
        Math.min(y, workArea.y + workArea.height - this.widgetBoundsSize.height)
      );

      this.win.setPosition(Math.round(clampedX), Math.round(clampedY));
      this.widgetPosition = { x: clampedX, y: clampedY };
      this.persistWidgetPosition(clampedX, clampedY);
    } catch (err) {
      console.error('[WindowManager] Error in setPosition:', err);
    }
  }

  public setWidgetSize(width: number, height: number): void {
    const safeWidth = Math.max(100, Math.min(420, Math.round(width)));
    const safeHeight = Math.max(100, Math.min(360, Math.round(height)));
    this.widgetBoundsSize = { width: safeWidth, height: safeHeight };

    if (!this.win || this.win.isDestroyed() || this.currentMode !== 'widget') return;

    try {
      const bounds = this.win.getBounds();
      const display = screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y });
      const workArea = display.workArea;
      const x = Math.max(workArea.x, Math.min(bounds.x, workArea.x + workArea.width - safeWidth));
      const y = Math.max(workArea.y, Math.min(bounds.y, workArea.y + workArea.height - safeHeight));

      this.win.setBounds({ x: Math.round(x), y: Math.round(y), width: safeWidth, height: safeHeight });
      this.widgetPosition = { x, y };
      this.persistWidgetPosition(x, y);
    } catch (err) {
      console.error('[WindowManager] Error in setWidgetSize:', err);
    }
  }

  public snapWidgetToCorner(corner: WidgetCorner): { x: number; y: number } | null {
    if (!this.win || this.win.isDestroyed()) return null;
    try {
      const bounds = this.win.getBounds();
      const display = screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y });
      const workArea = display.workArea;
      const margin = 20;
      const w = this.currentMode === 'widget' ? this.widgetBoundsSize.width : bounds.width;
      const h = this.currentMode === 'widget' ? this.widgetBoundsSize.height : bounds.height;

      const x =
        corner === 'bottom-left' || corner === 'top-left'
          ? workArea.x + margin
          : workArea.x + workArea.width - w - margin;
      const y =
        corner === 'top-left' || corner === 'top-right'
          ? workArea.y + margin
          : workArea.y + workArea.height - h - margin;

      this.win.setPosition(Math.round(x), Math.round(y));
      if (this.currentMode === 'widget') {
        this.widgetPosition = { x, y };
        this.persistWidgetPosition(x, y);
      }
      return { x: Math.round(x), y: Math.round(y) };
    } catch (err) {
      console.error('[WindowManager] Error in snapWidgetToCorner:', err);
      return null;
    }
  }

  public async setMode(mode: WindowMode): Promise<void> {
    if (!this.win || this.win.isDestroyed()) return;

    try {
      this.currentMode = mode;
      const primaryDisplay = screen.getPrimaryDisplay();
      const workArea = primaryDisplay.workArea;

      if (mode === 'widget') {
        const width = this.widgetBoundsSize.width;
        const height = this.widgetBoundsSize.height;

        // Restore last manually selected widget position or place in bottom-right margin
        let x = this.widgetPosition?.x ?? (workArea.x + workArea.width - width - 24);
        let y = this.widgetPosition?.y ?? (workArea.y + workArea.height - height - 24);

        // Clamp to screen
        x = Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - width));
        y = Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - height));

        this.win.setAlwaysOnTop(true);
        this.win.setResizable(false);
        this.win.setBounds({ x: Math.round(x), y: Math.round(y), width, height });

        this.setIgnoreMouseEvents(true, true);
        this.win.show();
      } else if (mode === 'compact') {
        const width = 440;
        const height = 660;

        // Ensure full mouse interaction in compact mode
        this.setIgnoreMouseEvents(false);

        // Align to bottom-right above taskbar or user preference
        let x = this.compactPosition?.x ?? (workArea.x + workArea.width - width - 24);
        let y = this.compactPosition?.y ?? (workArea.y + workArea.height - height - 24);

        x = Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - width));
        y = Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - height));

        this.win.setAlwaysOnTop(true);
        this.win.setResizable(true);
        this.win.setBounds({ x: Math.round(x), y: Math.round(y), width, height });
        this.win.show();
        this.win.focus();
      } else if (mode === 'fullscreen') {
        this.setIgnoreMouseEvents(false);

        const x = workArea.x + 24;
        const y = workArea.y + 24;
        const width = workArea.width - 48;
        const height = workArea.height - 48;

        this.win.setAlwaysOnTop(false);
        this.win.setResizable(true);
        this.win.setBounds({
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(width),
          height: Math.round(height),
        });
        this.win.show();
        this.win.focus();
      }

      this.win.webContents.send('window:mode-changed', mode);
    } catch (err) {
      console.error('[WindowManager] Error in setMode:', err);
    }
  }

  public setIgnoreMouseEvents(ignore: boolean, forward = true): void {
    if (!this.win || this.win.isDestroyed()) return;
    try {
      if (this.currentMode === 'widget') {
        this.win.setIgnoreMouseEvents(ignore, { forward });
      } else {
        this.win.setIgnoreMouseEvents(false);
      }
    } catch (err) {
      try {
        this.win.setIgnoreMouseEvents(ignore);
      } catch (fallbackErr) {
        console.warn('[WindowManager] setIgnoreMouseEvents fallback error:', fallbackErr);
      }
    }
  }

  public savePosition(): void {
    if (!this.win || this.win.isDestroyed()) return;
    try {
      const bounds = this.win.getBounds();
      if (this.currentMode === 'widget') {
        this.widgetPosition = { x: bounds.x, y: bounds.y };
        this.persistWidgetPosition(bounds.x, bounds.y);
      } else if (this.currentMode === 'compact') {
        this.compactPosition = { x: bounds.x, y: bounds.y };
      }
    } catch (err) {
      console.warn('[WindowManager] Error saving position:', err);
    }
  }

  public toggle(): void {
    if (!this.win || this.win.isDestroyed()) return;

    if (this.currentMode === 'widget') {
      this.setMode('compact');
    } else {
      this.setMode('widget');
    }
  }
}

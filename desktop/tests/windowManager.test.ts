import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock Electron screen & app modules before importing WindowManager
vi.mock('electron', () => {
  return {
    app: {
      getPath: () => './test-temp-data',
    },
    screen: {
      getPrimaryDisplay: () => ({
        workArea: {
          x: 0,
          y: 0,
          width: 1920,
          height: 1040,
        },
      }),
      getDisplayNearestPoint: () => ({
        workArea: {
          x: 0,
          y: 0,
          width: 1920,
          height: 1040,
        },
      }),
    },
    BrowserWindow: vi.fn(),
  };
});

import { WindowManager } from '../electron/windowManager';

describe('WindowManager', () => {
  let mockWin: any;
  let windowManager: WindowManager;

  beforeEach(() => {
    mockWin = {
      isDestroyed: vi.fn(() => false),
      setAlwaysOnTop: vi.fn(),
      setResizable: vi.fn(),
      setBounds: vi.fn(),
      setPosition: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      setIgnoreMouseEvents: vi.fn(),
      getBounds: vi.fn(() => ({ x: 1796, y: 916, width: 100, height: 100 })),
      webContents: {
        send: vi.fn(),
      },
    };
    windowManager = new WindowManager(mockWin, 'widget');
  });

  it('should initialize with widget mode', () => {
    expect(windowManager.getMode()).toBe('widget');
  });

  it('should switch to compact mode with proper dimensions and focus', async () => {
    await windowManager.setMode('compact');

    expect(windowManager.getMode()).toBe('compact');
    expect(mockWin.setAlwaysOnTop).toHaveBeenCalledWith(true);
    expect(mockWin.setResizable).toHaveBeenCalledWith(true);
    expect(mockWin.setBounds).toHaveBeenCalledWith(
      expect.objectContaining({
        width: 440,
        height: 660,
      })
    );
    expect(mockWin.setIgnoreMouseEvents).toHaveBeenCalledWith(false);
    expect(mockWin.show).toHaveBeenCalled();
    expect(mockWin.focus).toHaveBeenCalled();
    expect(mockWin.webContents.send).toHaveBeenCalledWith('window:mode-changed', 'compact');
  });

  it('should switch to fullscreen mode and disable alwaysOnTop', async () => {
    await windowManager.setMode('fullscreen');

    expect(windowManager.getMode()).toBe('fullscreen');
    expect(mockWin.setAlwaysOnTop).toHaveBeenCalledWith(false);
    expect(mockWin.setResizable).toHaveBeenCalledWith(true);
    expect(mockWin.setBounds).toHaveBeenCalledWith(
      expect.objectContaining({
        x: 24,
        y: 24,
        width: 1920 - 48,
        height: 1040 - 48,
      })
    );
    expect(mockWin.webContents.send).toHaveBeenCalledWith('window:mode-changed', 'fullscreen');
  });

  it('should toggle between widget and compact mode', async () => {
    expect(windowManager.getMode()).toBe('widget');

    windowManager.toggle();
    expect(windowManager.getMode()).toBe('compact');

    windowManager.toggle();
    expect(windowManager.getMode()).toBe('widget');
  });

  it('should enable ignoreMouseEvents with forwarding in widget mode', async () => {
    await windowManager.setMode('widget');
    expect(mockWin.setIgnoreMouseEvents).toHaveBeenCalledWith(true, { forward: true });

    windowManager.setIgnoreMouseEvents(false);
    expect(mockWin.setIgnoreMouseEvents).toHaveBeenCalledWith(false, { forward: true });
  });

  it('should set position and clamp within display workArea', () => {
    windowManager.setPosition(500, 400);
    expect(mockWin.setPosition).toHaveBeenCalledWith(500, 400);

    // Test out of bounds clamping using redesigned NOVA widget bounds (176x188)
    windowManager.setPosition(3000, 2000);
    expect(mockWin.setPosition).toHaveBeenCalledWith(1920 - 176, 1040 - 188);
  });
});

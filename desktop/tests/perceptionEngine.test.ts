import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ActiveWindowService } from '../electron/perception/ActiveWindowService';
import { LocalOcrService, sanitizeBoundingBox } from '../electron/perception/LocalOcrService';
import { UiElementExtractor } from '../electron/perception/UiElementExtractor';
import {
  ScreenDiffService,
  DIFF_GRID_WIDTH,
  DIFF_GRID_HEIGHT,
} from '../electron/perception/ScreenDiffService';
import {
  PerceptionContextBuilder,
  inferApplicationCategory,
} from '../electron/perception/PerceptionContextBuilder';
import { PerceptionService } from '../electron/perception/PerceptionService';
import { redactSensitiveText } from '../electron/perception/redaction';
import { ScreenCaptureService, CAPTURE_TTL_MS } from '../electron/screenCaptureService';
import { spawn } from 'child_process';
import path from 'path';

describe('AURA 2.0 M2: Perception Engine', () => {
  describe('1. Sensitive Data Redaction', () => {
    it('redacts API keys, bearer tokens, private keys, and password assignments', () => {
      const raw =
        'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secret\n' +
        'OPENAI_KEY=sk-1234567890abcdef1234567890\n' +
        'password="MySecretPassword123"';
      const res = redactSensitiveText(raw);
      expect(res.redactionCount).toBe(3);
      expect(res.redacted).not.toContain('eyJhbGciOiJIUzI1NiJ9.secret');
      expect(res.redacted).not.toContain('sk-1234567890abcdef1234567890');
      expect(res.redacted).not.toContain('MySecretPassword123');
      expect(res.redacted).toContain('[REDACTED_TOKEN]');
      expect(res.redacted).toContain('[REDACTED_API_KEY]');
      expect(res.redacted).toContain('[REDACTED]');
    });
  });

  describe('2. Active Window Detection & Edge Cases', () => {
    it('parses valid foreground window and UIA elements, redacting sensitive titles', async () => {
      const mockExecutor = vi.fn(async () => ({
        stdout: JSON.stringify({
          hasForegroundWindow: true,
          hwnd: '0x1234',
          processId: 4242,
          processName: 'Code',
          windowTitle: 'main.ts - Bearer abcdef1234567890',
          bounds: { x: 0, y: 0, width: 1920, height: 1080 },
          timestamp: 1700000000000,
          eligibleForCapture: true,
          uiElements: [
            { type: 'button', label: 'Run', bounds: { x: 100, y: 50, width: 40, height: 24 } },
            { type: 'input', label: 'Search', bounds: { x: 200, y: 10, width: 300, height: 28 } },
          ],
        }),
        stderr: '',
        exitCode: 0,
      }));

      const service = new ActiveWindowService(mockExecutor);
      const res = await service.getActiveWindow();

      expect(res.activeWindow).not.toBeNull();
      expect(res.activeWindow?.processName).toBe('Code');
      expect(res.activeWindow?.processId).toBe(4242);
      expect(res.activeWindow?.eligibleForCapture).toBe(true);
      expect(res.activeWindow?.windowTitle).toContain('[REDACTED_TOKEN]');
      expect(res.rawUiElements.length).toBe(2);
      expect(res.rawUiElements[0].type).toBe('button');
    });

    it('handles missing foreground window gracefully', async () => {
      const mockExecutor = vi.fn(async () => ({
        stdout: JSON.stringify({
          hasForegroundWindow: false,
          timestamp: 1700000000000,
          error: 'No foreground window detected.',
          uiElements: [],
        }),
        stderr: '',
        exitCode: 0,
      }));

      const service = new ActiveWindowService(mockExecutor);
      const res = await service.getActiveWindow();

      expect(res.activeWindow).toBeNull();
      expect(res.rawUiElements).toEqual([]);
      expect(res.error).toContain('No foreground window');
    });

    it('marks protected Windows desktops as ineligible for capture', async () => {
      const mockExecutor = vi.fn(async () => ({
        stdout: JSON.stringify({
          hasForegroundWindow: true,
          hwnd: '0x9999',
          processId: 888,
          processName: 'LockApp',
          windowTitle: 'Windows Default Lock Screen',
          bounds: { x: 0, y: 0, width: 1920, height: 1080 },
          timestamp: 1700000000000,
          eligibleForCapture: false,
          ineligibilityReason: 'Protected Windows security or system desktop (LockApp).',
          uiElements: [],
        }),
        stderr: '',
        exitCode: 0,
      }));

      const service = new ActiveWindowService(mockExecutor);
      const res = await service.getActiveWindow();

      expect(res.activeWindow?.eligibleForCapture).toBe(false);
      expect(res.activeWindow?.ineligibilityReason).toContain('LockApp');
    });

    it('deduplicates concurrent getActiveWindow calls to avoid spawning extra processes', async () => {
      const mockExecutor = vi.fn(async () => {
        await new Promise((r) => setTimeout(r, 30));
        return {
          stdout: JSON.stringify({
            hasForegroundWindow: true,
            hwnd: '0x1',
            processId: 100,
            processName: 'notepad',
            windowTitle: 'Untitled',
            bounds: { x: 0, y: 0, width: 800, height: 600 },
            timestamp: Date.now(),
            eligibleForCapture: true,
            uiElements: [],
          }),
          stderr: '',
          exitCode: 0,
        };
      });

      const service = new ActiveWindowService(mockExecutor);
      const [r1, r2, r3] = await Promise.all([
        service.getActiveWindow(),
        service.getActiveWindow(),
        service.getActiveWindow(),
      ]);

      expect(mockExecutor).toHaveBeenCalledTimes(1);
      expect(r1.activeWindow?.processName).toBe('notepad');
      expect(r2.activeWindow?.processName).toBe('notepad');
      expect(r3.activeWindow?.processName).toBe('notepad');
    });
  });

  describe('3. Local OCR Parsing, Bounding Box Validation & Confidence Handling', () => {
    it('validates bounding boxes and rejects zero, negative, or NaN dimensions', () => {
      expect(sanitizeBoundingBox({ x: 10.4, y: 20.6, width: 100, height: 30 })).toEqual({
        x: 10,
        y: 21,
        width: 100,
        height: 30,
      });
      expect(sanitizeBoundingBox({ x: -5, y: 10, width: 50, height: 20 })).toEqual({
        x: 0,
        y: 10,
        width: 50,
        height: 20,
      });
      expect(sanitizeBoundingBox({ x: 0, y: 0, width: 0, height: 20 })).toBeNull();
      expect(sanitizeBoundingBox({ x: 0, y: 0, width: -10, height: 20 })).toBeNull();
      expect(sanitizeBoundingBox({ x: NaN, y: 0, width: 20, height: 20 })).toBeNull();
    });

    it('parses WinRT OCR output honestly with confidenceSource="unavailable" when omitted', async () => {
      const mockExecutor = vi.fn(async () => ({
        stdout: JSON.stringify({
          available: true,
          engine: 'Windows.Media.Ocr',
          language: 'en-US',
          text: 'File Edit View\nAPI_KEY=sk-secretkey1234567890abcdef',
          lines: [
            {
              text: 'File Edit View',
              boundingBox: { x: 10, y: 5, width: 120, height: 18 },
              words: [{ text: 'File', boundingBox: { x: 10, y: 5, width: 30, height: 18 } }],
            },
            {
              text: 'API_KEY=sk-secretkey1234567890abcdef',
              boundingBox: { x: 10, y: 30, width: 250, height: 18 },
              words: [],
            },
          ],
        }),
        stderr: '',
        exitCode: 0,
      }));

      const ocr = new LocalOcrService(mockExecutor);
      const res = await ocr.recognizeBuffer(Buffer.from('fake-jpeg'));

      expect(res.available).toBe(true);
      expect(res.language).toBe('en-US');
      expect(res.confidence).toBeNull();
      expect(res.lines[0].confidenceSource).toBe('unavailable');
      expect(res.redactedText).toContain('[REDACTED_API_KEY]');
      expect(res.redactedText).not.toContain('sk-secretkey1234567890abcdef');
    });

    it('reports unsupported or unavailable OCR environments honestly without faking success', async () => {
      const mockExecutor = vi.fn(async () => ({
        stdout: JSON.stringify({
          available: false,
          engine: 'Windows.Media.Ocr',
          text: '',
          lines: [],
          error: 'No Windows OCR recognizer language packs are installed.',
        }),
        stderr: '',
        exitCode: 0,
      }));

      const ocr = new LocalOcrService(mockExecutor);
      const res = await ocr.recognizeBuffer(Buffer.from('fake-jpeg'));

      expect(res.available).toBe(false);
      expect(res.lines).toEqual([]);
      expect(res.error).toContain('No Windows OCR recognizer');
    });
  });

  describe('4. UI Element Classification', () => {
    it('never misclassifies OCR text lines as clickable buttons', () => {
      const extractor = new UiElementExtractor();
      const elements = extractor.extract({
        activeWindow: {
          hwnd: '0x100',
          processName: 'chrome',
          processId: 123,
          windowTitle: 'Example Page',
          bounds: { x: 0, y: 0, width: 1280, height: 720 },
          timestamp: Date.now(),
          eligibleForCapture: true,
          isAuraWindow: false,
        },
        rawUiaElements: [
          { type: 'button', label: 'Submit', bounds: { x: 500, y: 400, width: 80, height: 32 } },
        ],
        ocrResult: {
          available: true,
          engine: 'Windows.Media.Ocr',
          text: 'Cancel\nDelete Account',
          redactedText: 'Cancel\nDelete Account',
          lines: [
            {
              text: 'Cancel',
              boundingBox: { x: 100, y: 400, width: 60, height: 20 },
              confidence: null,
              confidenceSource: 'unavailable',
              words: [],
            },
          ],
          confidence: null,
          confidenceNote: 'n/a',
          durationMs: 10,
        },
      });

      const winEl = elements.find((e) => e.evidenceSource === 'window_bounds');
      const uiaBtn = elements.find((e) => e.evidenceSource === 'windows_uia');
      const ocrText = elements.find((e) => e.evidenceSource === 'ocr_text');

      expect(winEl?.type).toBe('window');
      expect(winEl?.coordinateSpace).toBe('screen');

      expect(uiaBtn?.type).toBe('button');
      expect(uiaBtn?.interactableHint).toBe(true);
      expect(uiaBtn?.coordinateSpace).toBe('screen');

      expect(ocrText?.type).toBe('text');
      expect(ocrText?.interactableHint).toBe(false);
      expect(ocrText?.coordinateSpace).toBe('capture');
    });
  });

  describe('5. Screen Diff Calculations & Resolution Handling', () => {
    it('detects initial capture, ignores minor noise, detects meaningful change, and handles resolution changes', () => {
      const diff = new ScreenDiffService();
      const size = DIFF_GRID_WIDTH * DIFF_GRID_HEIGHT;

      const frame1 = new Uint8Array(size).fill(100);
      const r1 = diff.compareAndUpdate(frame1, 1920, 1080, 1000);
      expect(r1.hasPreviousCapture).toBe(false);
      expect(r1.changed).toBe(false);

      // Minor noise (+5 luma, below 15 threshold)
      const frameNoise = new Uint8Array(size).fill(105);
      const r2 = diff.compareAndUpdate(frameNoise, 1920, 1080, 2000);
      expect(r2.hasPreviousCapture).toBe(true);
      expect(r2.changed).toBe(false);

      // Meaningful change across 50% of grid (+80 luma)
      const frameChanged = new Uint8Array(size).fill(105);
      for (let i = 0; i < size / 2; i++) {
        frameChanged[i] = 185;
      }
      const r3 = diff.compareAndUpdate(frameChanged, 1920, 1080, 3000);
      expect(r3.changed).toBe(true);
      expect(r3.changeRatio).toBeGreaterThanOrEqual(0.49);

      // Resolution change
      const r4 = diff.compareAndUpdate(frameChanged, 2560, 1440, 4000);
      expect(r4.resolutionChanged).toBe(true);
      expect(r4.changed).toBe(true);

      diff.clear();
      expect(diff.hasPrevious()).toBe(false);
    });
  });

  describe('6. Context Builder, Privacy Pause/Resume & Single-Use Capture Token Preservation', () => {
    let captureService: ScreenCaptureService;

    beforeEach(() => {
      captureService = new ScreenCaptureService();
    });

    it('categorizes known applications and includes uncertainty notes', () => {
      expect(inferApplicationCategory('Code')).toBe('code_editor');
      expect(inferApplicationCategory('msedge')).toBe('browser');
      expect(inferApplicationCategory('WindowsTerminal')).toBe('terminal');
      expect(inferApplicationCategory('unknown_binary')).toBe('unknown');

      const builder = new PerceptionContextBuilder();
      const snapshot = builder.build({
        captureId: 'cap-123',
        timestamp: Date.now(),
        activeWindow: null,
        screenDiff: null,
        ocrResult: {
          available: false,
          engine: 'Windows.Media.Ocr',
          text: '',
          redactedText: '',
          lines: [],
          confidence: null,
          confidenceNote: 'Unavailable',
          durationMs: 0,
        },
        uiElements: [],
        userInitiated: true,
        observationPaused: false,
      });

      expect(snapshot.unavailableCapabilities).toContain('local_ocr');
      expect(snapshot.unavailableCapabilities).toContain('active_window');
      expect(snapshot.inferredContext.confidence).toBe('unavailable');
      expect(snapshot.privacy.diskPersisted).toBe(false);
    });

    it('consumes single-use capture token during perception and leaves no leftover buffers', async () => {
      const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
      const now = Date.now();
      const captureId = `cap-${now}-consume`;

      vi.spyOn(captureService, 'capturePrimaryDisplay').mockImplementation(async () => {
        (captureService as any).captures.set(captureId, {
          id: captureId,
          buffer: fakeJpeg,
          base64: fakeJpeg.toString('base64'),
          previewDataUrl: 'data:image/jpeg;base64,test',
          width: 1280,
          height: 720,
          createdAt: now,
          expiresAt: now + CAPTURE_TTL_MS,
        });
        return {
          captureId,
          previewDataUrl: 'data:image/jpeg;base64,test',
          width: 1280,
          height: 720,
          createdAt: now,
          expiresAt: now + CAPTURE_TTL_MS,
        };
      });

      const activeWin = new ActiveWindowService(async () => ({
        stdout: JSON.stringify({
          hasForegroundWindow: true,
          hwnd: '0x11',
          processId: 55,
          processName: 'Code',
          windowTitle: 'app.ts',
          bounds: { x: 0, y: 0, width: 1280, height: 720 },
          timestamp: now,
          eligibleForCapture: true,
          uiElements: [],
        }),
        stderr: '',
        exitCode: 0,
      }));

      const ocr = new LocalOcrService(async () => ({
        stdout: JSON.stringify({
          available: true,
          engine: 'Windows.Media.Ocr',
          language: 'en-US',
          text: 'const x = 1;',
          lines: [
            {
              text: 'const x = 1;',
              boundingBox: { x: 10, y: 10, width: 80, height: 15 },
              words: [],
            },
          ],
        }),
        stderr: '',
        exitCode: 0,
      }));

      const perception = new PerceptionService({
        screenCaptureService: captureService,
        activeWindowService: activeWin,
        ocrService: ocr,
      });

      const snap = await perception.captureAndPerceive(null);
      expect(snap.captureId).toBe(captureId);
      expect(snap.ocrDerived.redactedText).toBe('const x = 1;');

      // Capture token must have been consumed (single-use) and cleaned up from memory
      expect(captureService.getCaptureCount()).toBe(0);
      expect(captureService.consumeCapture(captureId)).toBeNull();

      // Pause/Resume & Clear
      const paused = perception.pauseObservation();
      expect(paused.observationPaused).toBe(true);
      await expect(perception.captureAndPerceive(null)).rejects.toThrow('paused');

      const resumed = perception.resumeObservation();
      expect(resumed.observationPaused).toBe(false);

      perception.clearContext();
      expect(perception.getLatestSnapshot()).toBeNull();
    });
  });

  describe('7. Live Windows OS Integration (WinRT OCR & Active Window Helper)', () => {
    it.runIf(process.platform === 'win32')(
      'executes real ocrHelper.ps1 with an in-memory generated JPEG image',
      async () => {
        const ocrScript = path.resolve(process.cwd(), 'electron', 'ocrHelper.ps1');
        // Generate a real JPEG in memory via PowerShell System.Drawing and pipe to ocrHelper.ps1
        const psCmd = `
          Add-Type -AssemblyName System.Drawing
          $b = New-Object System.Drawing.Bitmap(260, 60)
          $g = [System.Drawing.Graphics]::FromImage($b)
          $g.Clear([System.Drawing.Color]::White)
          $g.DrawString("AURA M2 LIVE", (New-Object System.Drawing.Font("Arial", 18)), [System.Drawing.Brushes]::Black, 10, 15)
          $g.Dispose()
          $ms = New-Object System.IO.MemoryStream
          $b.Save($ms, [System.Drawing.Imaging.ImageFormat]::Jpeg)
          $b64 = [Convert]::ToBase64String($ms.ToArray())
          $ms.Dispose()
          $b.Dispose()
          $b64 | powershell -NoProfile -ExecutionPolicy Bypass -File "${ocrScript}"
        `;

        const rawOut = await new Promise<string>((resolve, reject) => {
          const child = spawn('powershell', ['-NoProfile', '-Command', psCmd], {
            windowsHide: true,
          });
          let out = '';
          let err = '';
          child.stdout?.on('data', (d) => (out += d.toString('utf8')));
          child.stderr?.on('data', (d) => (err += d.toString('utf8')));
          child.on('close', (code) => {
            if (code !== 0 && !out) reject(new Error(err || `Exit ${code}`));
            else resolve(out);
          });
        });

        const parsed = JSON.parse(rawOut.trim());
        expect(parsed.available).toBe(true);
        expect(parsed.text.toUpperCase()).toContain('AURA');
        expect(Array.isArray(parsed.lines)).toBe(true);
        expect(parsed.lines.length).toBeGreaterThan(0);
      },
      15000
    );
  });
});

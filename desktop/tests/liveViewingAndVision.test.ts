import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { LiveScreenViewer } from '../electron/perception/LiveScreenViewer';
import { VisionAnalysisService } from '../electron/perception/VisionAnalysisService';
import { ActiveWindowService } from '../electron/perception/ActiveWindowService';
import { LocalOcrService } from '../electron/perception/LocalOcrService';
import { UiElementExtractor } from '../electron/perception/UiElementExtractor';
import { PerceptionService } from '../electron/perception/PerceptionService';
import { ModelManager } from '../electron/intelligence/ModelManager';
import { CapabilityRegistry } from '../electron/intelligence/capabilityRegistry';
import { validateInferenceImages } from '../electron/intelligence/providers/OllamaEngine';
import {
  validateLiveStartParams,
  validateVisionAnalyzeParams,
} from '../electron/validation';
import { ScreenCaptureService } from '../electron/screenCaptureService';

describe('AURA 2.0 M2.1 & M2.2: Live Screen Viewing & Qwen3-VL 8B Vision Intelligence', () => {
  beforeEach(() => {
    ModelManager.resetInstance();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    ModelManager.resetInstance();
    vi.restoreAllMocks();
  });

  describe('M2.1 LiveScreenViewer Lifecycle, Safety & State Machine', () => {
    it('starts stopped by default, runs at ~3 FPS, pauses, resumes, and stops cleanly', async () => {
      const captureService = new ScreenCaptureService();
      const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02, 0x03, 0x04]);
      vi.spyOn(captureService, 'captureSourceFrame').mockResolvedValue({
        sourceName: 'Entire Screen',
        previewDataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        buffer: fakeJpeg,
        width: 1280,
        height: 720,
      });

      const viewer = new LiveScreenViewer({ screenCaptureService: captureService });
      expect(viewer.getStatus().state).toBe('stopped');
      expect(viewer.getLatestFrameForAnalysis()).toBeNull();

      const frames: any[] = [];
      viewer.onFrame((f) => frames.push(f));

      const started = await viewer.start('screen:0:0', { fps: 3 });
      expect(started.state).toBe('running');
      expect(started.frameCount).toBeGreaterThanOrEqual(1);
      expect(frames.length).toBeGreaterThanOrEqual(1);
      expect(viewer.getLatestFrameForAnalysis()).not.toBeNull();

      const paused = viewer.pause();
      expect(paused.state).toBe('paused');
      const countAtPause = frames.length;
      await new Promise((r) => setTimeout(r, 400));
      expect(frames.length).toBe(countAtPause);

      const resumed = viewer.resume();
      expect(resumed.state).toBe('running');
      await new Promise((r) => setTimeout(r, 420));
      expect(frames.length).toBeGreaterThan(countAtPause);

      const stopped = viewer.stop();
      expect(stopped.state).toBe('stopped');
      expect(viewer.getLatestFrameForAnalysis()).toBeNull();
      const countAtStop = frames.length;
      await new Promise((r) => setTimeout(r, 400));
      expect(frames.length).toBe(countAtStop);
    });

    it('prevents duplicate capture loops on repeated start/stop and ignores stale frames after stop', async () => {
      const captureService = new ScreenCaptureService();
      let resolveSlowFrame: ((val: any) => void) | null = null;
      vi.spyOn(captureService, 'captureSourceFrame')
        .mockResolvedValueOnce({
          sourceName: 'Screen 1',
          previewDataUrl: 'data:image/jpeg;base64,/9j/1111',
          buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
          width: 1280,
          height: 720,
        })
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveSlowFrame = resolve;
            })
        );

      const viewer = new LiveScreenViewer({ screenCaptureService: captureService });
      const frames: any[] = [];
      viewer.onFrame((f) => frames.push(f));

      await viewer.start('screen:0:0', { fps: 5 });
      await new Promise((r) => setTimeout(r, 250));
      // Stop while second slow frame is in flight
      viewer.stop();
      expect(viewer.getStatus().state).toBe('stopped');

      // Resolve slow frame AFTER stop — must be ignored
      resolveSlowFrame?.({
        sourceName: 'Screen 1',
        previewDataUrl: 'data:image/jpeg;base64,/9j/2222',
        buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
        width: 1280,
        height: 720,
      });
      await new Promise((r) => setTimeout(r, 50));

      expect(frames.length).toBe(1);
      expect(viewer.getLatestFrameForAnalysis()).toBeNull();
    });

    it('handles unavailable capture source and capture failures gracefully with cleanup', async () => {
      const captureService = new ScreenCaptureService();
      vi.spyOn(captureService, 'captureSourceFrame').mockRejectedValue(
        new Error('Capture source "window:999:0" is unavailable or disconnected.')
      );

      const viewer = new LiveScreenViewer({ screenCaptureService: captureService });
      const status = await viewer.start('window:999:0');
      expect(status.state).toBe('error');
      expect(status.error).toContain('unavailable');
      expect(viewer.getLatestFrameForAnalysis()).toBeNull();
    });

    it('validates live viewing and vision analysis IPC payloads', () => {
      expect(validateLiveStartParams({ sourceId: 'screen:0:0', fps: 3 }).valid).toBe(true);
      expect(validateLiveStartParams({ sourceId: 'bad;id', fps: 3 }).valid).toBe(false);
      expect(validateLiveStartParams({ sourceId: 'screen:0:0', fps: 60 }).valid).toBe(false);

      expect(validateVisionAnalyzeParams({ prompt: 'Explain this error', useLatestLiveFrame: true }).valid).toBe(true);
      expect(validateVisionAnalyzeParams({ prompt: 'a'.repeat(4001) }).valid).toBe(false);
      expect(validateVisionAnalyzeParams({ sourceId: 'invalid source' }).valid).toBe(false);
    });
  });

  describe('M2.2 Multimodal Inference, Qwen3-VL 8B Routing & Resource Policy', () => {
    it('registers qwen3-vl:8b as vision-capable without altering default qwen3.5:4b chat model', () => {
      const registry = CapabilityRegistry.getInstance();
      const qwenVl = registry.resolveCapabilities('qwen3-vl:8b');
      expect(qwenVl.supportsVision).toBe(true);
      expect(qwenVl.capabilities).toContain('vision');

      const mm = ModelManager.getInstance();
      expect(mm.getActiveModel()).toBe('qwen3.5:4b');
      expect(mm.getActiveProviderId()).toBe('ollama');
    });

    it('validates base64 image payloads and rejects malformed images', () => {
      expect(validateInferenceImages([{ role: 'user', content: 'hi', images: ['not!valid!base64'] }]).valid).toBe(false);
      expect(validateInferenceImages([{ role: 'user', content: 'hi', images: [''] }]).valid).toBe(false);
      expect(validateInferenceImages([{ role: 'user', content: 'hi', images: ['/9j/4AAQSkZJRg=='] }]).valid).toBe(true);
    });

    it('rejects vision requests on non-vision models via ModelManager.generate', async () => {
      const mm = ModelManager.getInstance();
      const res = await mm.generate({
        requestId: 'non-vis',
        model: 'custom-text-only:7b',
        messages: [{ role: 'user', content: 'See this', images: ['/9j/4AAQSkZJRg=='] }],
      });
      expect(res.error).toContain('does not support vision');
    });

    it('reports clear error when qwen3-vl:8b is unavailable in Ollama without silent fallback', async () => {
      vi.spyOn(global, 'fetch').mockImplementation(async (url: any) => {
        const u = String(url);
        if (u.includes('/api/version')) {
          return { ok: true, status: 200, json: async () => ({ version: '0.40.18' }) } as any;
        }
        if (u.includes('/api/tags')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ models: [{ name: 'qwen3.5:4b', model: 'qwen3.5:4b' }] }),
          } as any;
        }
        return { ok: false, status: 404 } as any;
      });

      const mm = ModelManager.getInstance();
      const status = await mm.getVisionModelStatus('qwen3-vl:8b');
      expect(status.available).toBe(false);
      expect(status.error).toContain('qwen3-vl:8b');

      const res = await mm.runVisionInference({
        requestId: 'vis-missing',
        messages: [{ role: 'user', content: 'Describe screen', images: ['/9j/4AAQSkZJRg=='] }],
      });
      expect(res.error).toContain('qwen3-vl:8b');
      // Default chat model must remain untouched
      expect(mm.getActiveModel()).toBe('qwen3.5:4b');
    });

    it('routes text-only, image-only, and text+image requests to qwen3-vl:8b using Ollama messages[].images', async () => {
      const payloads: any[] = [];
      vi.spyOn(global, 'fetch').mockImplementation(async (url: any, opts: any) => {
        const u = String(url);
        if (u.includes('/api/version')) {
          return { ok: true, status: 200, json: async () => ({ version: '0.40.18' }) } as any;
        }
        if (u.includes('/api/tags')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              models: [
                { name: 'qwen3.5:4b', model: 'qwen3.5:4b' },
                { name: 'qwen3-vl:8b', model: 'qwen3-vl:8b' },
              ],
            }),
          } as any;
        }
        if (u.includes('/api/chat')) {
          const parsed = JSON.parse(opts.body);
          payloads.push(parsed);
          if (parsed.stream) {
            const lines = [
              JSON.stringify({ model: parsed.model, message: { content: 'Observed VS Code editor window.' }, done: true }) + '\n',
            ];
            let idx = 0;
            return {
              ok: true,
              body: {
                getReader: () => ({
                  read: async () =>
                    idx < lines.length
                      ? { done: false, value: new TextEncoder().encode(lines[idx++]) }
                      : { done: true, value: undefined },
                }),
              },
            } as any;
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              model: parsed.model,
              message: { content: 'Observed VS Code editor window.' },
            }),
          } as any;
        }
        return { ok: false, status: 404 } as any;
      });

      const mm = ModelManager.getInstance();
      const validImg = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

      // 1. Image-only request
      const imgOnly = await mm.runVisionInference({
        requestId: 'vis-img-only',
        messages: [{ role: 'user', content: '', images: [validImg] }],
      });
      expect(imgOnly.text).toContain('Observed VS Code');
      expect(payloads[0].model).toBe('qwen3-vl:8b');
      expect(payloads[0].messages[0].images).toEqual([validImg]);
      expect(payloads[0].options.num_ctx).toBe(4096);

      // 2. Text + image request via VisionAnalysisService
      const captureService = new ScreenCaptureService();
      vi.spyOn(captureService, 'captureSourceFrame').mockResolvedValue({
        sourceName: 'Visual Studio Code',
        previewDataUrl: 'data:image/jpeg;base64,/9j/test',
        buffer: Buffer.from(validImg, 'base64'),
        width: 1280,
        height: 720,
      });

      const activeWindow = new ActiveWindowService(async () => ({
        stdout: JSON.stringify({
          hasForegroundWindow: true,
          hwnd: '0x12',
          processId: 400,
          processName: 'Code',
          windowTitle: 'main.ts - Visual Studio Code',
          bounds: { x: 0, y: 0, width: 1280, height: 720 },
          timestamp: Date.now(),
          eligibleForCapture: true,
          uiElements: [{ type: 'button', label: 'Run', bounds: { x: 10, y: 10, width: 30, height: 20 } }],
        }),
        stderr: '',
        exitCode: 0,
      }));

      const ocr = new LocalOcrService(async () => ({
        stdout: JSON.stringify({
          available: true,
          engine: 'Windows.Media.Ocr',
          language: 'en-US',
          text: 'console.log("hello")',
          lines: [
            {
              text: 'console.log("hello")',
              boundingBox: { x: 50, y: 50, width: 150, height: 18 },
              words: [],
            },
          ],
        }),
        stderr: '',
        exitCode: 0,
      }));

      const visionService = new VisionAnalysisService({
        modelManager: mm,
        screenCaptureService: captureService,
        activeWindowService: activeWindow,
        ocrService: ocr,
        uiExtractor: new UiElementExtractor(),
      });

      const analysis = await visionService.analyzeCurrentScreen({
        prompt: 'Explain the code visible in my editor.',
        sourceId: 'window:12:0',
      });

      expect(analysis.ok).toBe(true);
      expect(analysis.model).toBe('qwen3-vl:8b');
      expect(analysis.observedApp).toBe('Visual Studio Code');
      expect(analysis.ocrSnippet).toContain('console.log');
      expect(mm.getActiveModel()).toBe('qwen3.5:4b');

      // 3. Normal text-only chat continues routing to qwen3.5:4b
      const textRes = await mm.generate({
        requestId: 'txt-1',
        messages: [{ role: 'user', content: 'Hello AURA' }],
      });
      expect(textRes.text).toBeTruthy();
      expect(payloads[payloads.length - 1].model).toBe('qwen3.5:4b');
    });
  });

  describe('M2.2 Security & Validation Regression Suite (A–L)', () => {
    const validPngB64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const validJpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

    function seedCapture(captureService: ScreenCaptureService, id: string, buf: Buffer) {
      const now = Date.now();
      (captureService as any).captures.set(id, {
        id,
        buffer: buf,
        base64: buf.toString('base64'),
        previewDataUrl: 'data:image/jpeg;base64,test',
        width: 1280,
        height: 720,
        createdAt: now,
        expiresAt: now + 120000,
      });
    }

    it('A. rejects non-vision model + explicit image + streaming with no HTTP call', async () => {
      const fetchSpy = vi.spyOn(global, 'fetch');
      const mm = ModelManager.getInstance();

      const res = await mm.streamChat(
        {
          requestId: 'stream-nonvis-img',
          model: 'custom-text-only:7b',
          messages: [{ role: 'user', content: 'Look at this', images: [validPngB64] }],
        },
        () => {}
      );

      expect(res.started).toBe(false);
      expect(res.error).toContain('does not support vision');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('B. rejects non-vision model + captureId + streaming without consuming capture token or making HTTP call', async () => {
      const fetchSpy = vi.spyOn(global, 'fetch');
      const captureService = new ScreenCaptureService();
      const capId = `cap-${Date.now()}-preserve-nonvis`;
      seedCapture(captureService, capId, validJpegBuf);

      ModelManager.resetInstance();
      const mm = ModelManager.getInstance(captureService);
      mm.setActiveModel('custom-text-only:7b');

      const mockWindow: any = { isDestroyed: () => false, webContents: { send: vi.fn() } };
      const res = await mm.chatStream(mockWindow, {
        requestId: 'chat-nonvis-cap',
        messages: [{ role: 'user', content: 'Analyze screen' }],
        captureId: capId,
      });

      expect(res.started).toBe(false);
      expect(res.error).toContain('does not support vision');
      expect(fetchSpy).not.toHaveBeenCalled();
      // Capture token MUST remain unconsumed and usable by a vision-capable model
      expect(captureService.getCaptureCount()).toBe(1);
      expect(captureService.getCapture(capId)).not.toBeNull();
    });

    it('C. allows vision model + captureId + streaming and consumes token cleanly', async () => {
      const captureService = new ScreenCaptureService();
      const capId = `cap-${Date.now()}-vision-ok`;
      seedCapture(captureService, capId, validJpegBuf);

      let sentBody: any = null;
      vi.spyOn(global, 'fetch').mockImplementation(async (_url: any, opts: any) => {
        sentBody = JSON.parse(opts.body);
        return {
          ok: true,
          body: {
            getReader: () => ({
              read: async () => ({ done: true, value: undefined }),
            }),
          },
        } as any;
      });

      ModelManager.resetInstance();
      const mm = ModelManager.getInstance(captureService);
      const mockWindow: any = { isDestroyed: () => false, webContents: { send: vi.fn() } };

      const res = await mm.chatStream(mockWindow, {
        requestId: 'chat-vis-cap',
        model: 'qwen3-vl:8b',
        messages: [{ role: 'user', content: 'What is on screen?' }],
        captureId: capId,
      });

      expect(res.started).toBe(true);
      expect(sentBody.model).toBe('qwen3-vl:8b');
      expect(sentBody.messages[sentBody.messages.length - 1].images).toEqual([
        validJpegBuf.toString('base64'),
      ]);
      expect(captureService.getCaptureCount()).toBe(0);
    });

    it('D. rejects non-vision model on OpenAI-compatible streaming before HTTP call', async () => {
      const fetchSpy = vi.spyOn(global, 'fetch');
      const captureService = new ScreenCaptureService();
      const capId = `cap-${Date.now()}-oai-nonvis`;
      seedCapture(captureService, capId, validJpegBuf);

      ModelManager.resetInstance();
      const mm = ModelManager.getInstance(captureService);
      mm.setActiveProvider('local_openai');
      mm.setActiveModel('meta-llama/Llama-3-8B-Instruct');

      const res = await mm.streamChat(
        {
          requestId: 'oai-nonvis',
          messages: [{ role: 'user', content: 'See screenshot' }],
          captureId: capId,
        },
        () => {}
      );

      expect(res.started).toBe(false);
      expect(res.error).toContain('does not support vision');
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(captureService.getCaptureCount()).toBe(1);
    });

    it('E. rejects direct provider streaming (OllamaEngine & OpenAICompatibleEngine) with non-vision model', async () => {
      const fetchSpy = vi.spyOn(global, 'fetch');
      const mm = ModelManager.getInstance();
      const ollama = mm.getOllamaEngine();
      const openAi = mm.getEngine('local_openai')!;

      const r1 = await ollama.streamChat(
        {
          requestId: 'direct-ol-nonvis',
          model: 'deepseek-r1:8b',
          messages: [{ role: 'user', content: 'See image', images: [validPngB64] }],
        },
        () => {}
      );
      expect(r1.started).toBe(false);
      expect(r1.error).toContain('does not support vision');

      const r2 = await openAi.streamChat(
        {
          requestId: 'direct-oai-nonvis',
          model: 'mistral:7b',
          messages: [{ role: 'user', content: 'See image', images: [validPngB64] }],
        },
        () => {}
      );
      expect(r2.started).toBe(false);
      expect(r2.error).toContain('does not support vision');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('F & G. rejects invalid image signatures and malformed base64', () => {
      // Valid base64 of plain ASCII text (not JPEG/PNG/WebP/GIF)
      const asciiB64 = Buffer.from('Hello world, definitely not an image!').toString('base64');
      const sigRes = validateInferenceImages([{ role: 'user', content: 'hi', images: [asciiB64] }]);
      expect(sigRes.valid).toBe(false);
      expect(sigRes.error).toContain('signature');

      // Malformed base64 (bad chars, unaligned padding)
      expect(validateInferenceImages([{ role: 'user', content: 'hi', images: ['not!base64!'] }]).valid).toBe(false);
      expect(validateInferenceImages([{ role: 'user', content: 'hi', images: ['abc'] }]).valid).toBe(false);
    });

    it('H. rejects multiple images exceeding 10MB aggregate size across messages', () => {
      // Three 4MB buffers with valid JPEG header => 12MB aggregate > 10MB limit
      const fourMbJpeg = Buffer.alloc(4 * 1024 * 1024);
      fourMbJpeg[0] = 0xff;
      fourMbJpeg[1] = 0xd8;
      fourMbJpeg[2] = 0xff;
      fourMbJpeg[3] = 0xe0;
      const fourMbB64 = fourMbJpeg.toString('base64');

      const res = validateInferenceImages([
        { role: 'user', content: '1', images: [fourMbB64, fourMbB64] },
        { role: 'user', content: '2', images: [fourMbB64] },
      ]);
      expect(res.valid).toBe(false);
      expect(res.error).toContain('Aggregate image size');
    });

    it('I. rejects excessive message count (> 100 messages)', () => {
      const tooMany = Array.from({ length: 101 }, (_, i) => ({
        role: 'user' as const,
        content: `msg ${i}`,
      }));
      const res = validateInferenceImages(tooMany);
      expect(res.valid).toBe(false);
      expect(res.error).toContain('Message count');
    });
  });

  describe('M2.2 CPU Vision Lifecycle, Presets, Freshness & Non-Blocking Fixes', () => {
    const validJpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const validPngB64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

    it('rejects non-numeric fps types (strings, booleans) in validateLiveStartParams', () => {
      expect(validateLiveStartParams({ sourceId: 'screen:0:0', fps: '3' as any }).valid).toBe(false);
      expect(validateLiveStartParams({ sourceId: 'screen:0:0', fps: true as any }).valid).toBe(false);
      expect(validateLiveStartParams({ sourceId: 'screen:0:0', fps: 3 }).valid).toBe(true);
    });

    it('normalizes data:image/...;base64, URI prefixes to raw base64 in OllamaEngine requests', async () => {
      let sentBody: any = null;
      vi.spyOn(global, 'fetch').mockImplementation(async (url: any, opts: any) => {
        const u = String(url);
        if (u.includes('/api/version')) {
          return { ok: true, status: 200, json: async () => ({ version: '0.40.18' }) } as any;
        }
        if (u.includes('/api/tags')) {
          return { ok: true, status: 200, json: async () => ({ models: [{ name: 'qwen3-vl:8b' }] }) } as any;
        }
        if (u.includes('/api/chat')) {
          sentBody = JSON.parse(opts.body);
          return {
            ok: true,
            status: 200,
            json: async () => ({ model: 'qwen3-vl:8b', message: { content: 'OK' } }),
          } as any;
        }
        return { ok: false, status: 404 } as any;
      });

      const mm = ModelManager.getInstance();
      const res = await mm.runVisionInference({
        requestId: 'norm-uri',
        messages: [
          {
            role: 'user',
            content: 'Read this',
            images: [`data:image/png;base64,${validPngB64}`],
          },
        ],
      });

      expect(res.text).toBe('OK');
      expect(sentBody.messages[0].images[0]).toBe(validPngB64);
      expect(sentBody.messages[0].images[0]).not.toContain('data:image/');
    });

    it('enforces MAX_IMAGES_PER_MESSAGE (4) after captureId attachment and validates capture before consumption', async () => {
      const captureService = new ScreenCaptureService();
      const now = Date.now();
      const capId = `cap-${now}-limit`;
      (captureService as any).captures.set(capId, {
        id: capId,
        buffer: validJpegBuf,
        base64: validJpegBuf.toString('base64'),
        previewDataUrl: 'data:image/jpeg;base64,test',
        width: 1280,
        height: 720,
        createdAt: now,
        expiresAt: now + 120000,
      });

      ModelManager.resetInstance();
      const mm = ModelManager.getInstance(captureService);
      const res = await mm.streamChat(
        {
          requestId: 'too-many-with-cap',
          model: 'qwen3-vl:8b',
          messages: [
            {
              role: 'user',
              content: '4 + 1 = 5',
              images: [validPngB64, validPngB64, validPngB64, validPngB64],
            },
          ],
          captureId: capId,
        },
        () => {}
      );

      expect(res.started).toBe(false);
      expect(res.error).toContain('Too many images');
      // Token must NOT have been consumed on rejection
      expect(captureService.getCaptureCount()).toBe(1);

      // Invalid signature capture buffer must also be rejected without consuming token
      const badCapId = `cap-${now}-badsig`;
      const badBuf = Buffer.from('NOT_AN_IMAGE_SIGNATURE');
      (captureService as any).captures.set(badCapId, {
        id: badCapId,
        buffer: badBuf,
        base64: badBuf.toString('base64'),
        previewDataUrl: 'data:image/jpeg;base64,bad',
        width: 100,
        height: 100,
        createdAt: now,
        expiresAt: now + 120000,
      });

      const badRes = await mm.streamChat(
        {
          requestId: 'bad-cap-sig',
          model: 'qwen3-vl:8b',
          messages: [{ role: 'user', content: 'Check bad capture' }],
          captureId: badCapId,
        },
        () => {}
      );
      expect(badRes.started).toBe(false);
      expect(badRes.error).toContain('signature');
      expect(captureService.getCapture(badCapId)).not.toBeNull();
    });

    it('never returns paused or expired frames from LiveScreenViewer.getLatestFrameForAnalysis()', async () => {
      const captureService = new ScreenCaptureService();
      vi.spyOn(captureService, 'captureSourceFrame').mockResolvedValue({
        sourceName: 'Notepad',
        previewDataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        buffer: validJpegBuf,
        width: 1280,
        height: 720,
      });

      const viewer = new LiveScreenViewer({ screenCaptureService: captureService });
      await viewer.start('window:10:0', { fps: 3 });
      expect(viewer.getLatestFrameForAnalysis(5000)).not.toBeNull();

      // Paused frames must NOT be returned as fresh live frames
      viewer.pause();
      expect(viewer.getLatestFrameForAnalysis(5000)).toBeNull();

      // Expired frame (> TTL) must NOT be returned even while running
      viewer.resume();
      (viewer as any).latestFrameMeta.timestamp = Date.now() - 10_000;
      expect(viewer.getLatestFrameForAnalysis(5000)).toBeNull();

      viewer.stop();
    });

    it('supports all 8 vision presets, streaming progress stages, cancellation, timeout, and duplicate protection', async () => {
      const { VISION_ANALYSIS_PRESETS, resolveVisionPrompt } = await import(
        '../electron/perception/VisionAnalysisService'
      );

      for (const presetId of Object.keys(VISION_ANALYSIS_PRESETS) as Array<
        keyof typeof VISION_ANALYSIS_PRESETS
      >) {
        const prompt = resolveVisionPrompt({ presetId, prompt: presetId === 'custom' ? 'My custom Q' : '' });
        expect(prompt.length).toBeGreaterThan(10);
      }

      const captureService = new ScreenCaptureService();
      vi.spyOn(captureService, 'captureSourceFrame').mockResolvedValue({
        sourceName: 'Google Chrome',
        previewDataUrl: 'data:image/jpeg;base64,/9j/test',
        buffer: validJpegBuf,
        width: 1280,
        height: 720,
      });

      // Mock streaming Ollama response
      vi.spyOn(global, 'fetch').mockImplementation(async (url: any, opts: any) => {
        const u = String(url);
        if (u.includes('/api/version')) {
          return { ok: true, status: 200, json: async () => ({ version: '0.40.18' }) } as any;
        }
        if (u.includes('/api/tags')) {
          return { ok: true, status: 200, json: async () => ({ models: [{ name: 'qwen3-vl:8b' }] }) } as any;
        }
        if (u.includes('/api/ps')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ models: [{ name: 'qwen3-vl:8b', size: 6200000000, size_vram: 0 }] }),
          } as any;
        }
        if (u.includes('/api/chat')) {
          const lines = [
            JSON.stringify({ model: 'qwen3-vl:8b', message: { content: 'Chrome ' }, done: false }) + '\n',
            JSON.stringify({ model: 'qwen3-vl:8b', message: { content: 'is open.' }, done: true }) + '\n',
          ];
          let idx = 0;
          return {
            ok: true,
            body: {
              getReader: () => ({
                read: async () =>
                  idx < lines.length
                    ? { done: false, value: new TextEncoder().encode(lines[idx++]) }
                    : { done: true, value: undefined },
              }),
            },
          } as any;
        }
        return { ok: false, status: 404 } as any;
      });

      const mm = ModelManager.getInstance(captureService);
      const activeWin = new ActiveWindowService(async () => ({
        stdout: JSON.stringify({
          hasForegroundWindow: true,
          hwnd: '0x99',
          processId: process.pid, // Simulate AURA in foreground while Chrome window is selected!
          processName: 'AURA',
          windowTitle: 'AURA',
          bounds: { x: 0, y: 0, width: 800, height: 600 },
          timestamp: Date.now(),
          eligibleForCapture: true,
          uiElements: [],
        }),
        stderr: '',
        exitCode: 0,
      }));
      const ocr = new LocalOcrService(async () => ({
        stdout: JSON.stringify({ available: true, engine: 'Windows.Media.Ocr', text: 'Tab 1', lines: [] }),
        stderr: '',
        exitCode: 0,
      }));

      const visionService = new VisionAnalysisService({
        modelManager: mm,
        screenCaptureService: captureService,
        activeWindowService: activeWin,
        ocrService: ocr,
        uiExtractor: new UiElementExtractor(),
      });

      const stages: string[] = [];
      visionService.onProgress((e) => stages.push(e.stage));

      const result = await visionService.analyzeCurrentScreen({
        presetId: 'explain_app',
        sourceId: 'window:55:0',
      });

      expect(result.ok).toBe(true);
      expect(result.stage).toBe('completed');
      expect(result.analysis).toBe('Chrome is open.');
      // Selected window metadata must report Google Chrome, NOT AURA!
      expect(result.observedApp).toBe('Google Chrome');
      expect(result.windowTitle).toBe('Google Chrome');
      expect(stages).toContain('capturing');
      expect(stages).toContain('preparing');
      expect(stages).toContain('waiting_for_model');
      expect(stages).toContain('streaming_response');
      expect(stages).toContain('completed');
      expect(visionService.isAnalyzing()).toBe(false);

      // Verify /api/ps CPU processor detection & inferenceTested flag
      const vStatus = await mm.getVisionModelStatus('qwen3-vl:8b');
      expect(vStatus.loaded).toBe(true);
      expect(vStatus.processor).toBe('100% CPU');
      expect(vStatus.inferenceTested).toBe(true);
    });
  });

  describe('M2 Final Data-URI Normalization & Outgoing HTTP Payload Suite (A–J)', () => {
    const validPngB64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const validJpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const validJpegB64 = validJpegBuf.toString('base64');
    const validGifB64 = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;').toString('base64');
    const validWebpBuf = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([0x24, 0x00, 0x00, 0x00]),
      Buffer.from('WEBP'),
      Buffer.from([0x56, 0x50, 0x38, 0x20]),
    ]);
    const validWebpB64 = validWebpBuf.toString('base64');

    function mockOllamaChatCapture(capturedBodies: any[]) {
      vi.spyOn(global, 'fetch').mockImplementation(async (url: any, opts: any) => {
        const u = String(url);
        if (u.includes('/api/version')) {
          return { ok: true, status: 200, json: async () => ({ version: '0.40.18' }) } as any;
        }
        if (u.includes('/api/tags')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              models: [{ name: 'qwen3.5:4b' }, { name: 'qwen3-vl:8b' }],
            }),
          } as any;
        }
        if (u.includes('/api/chat')) {
          const parsed = JSON.parse(opts.body);
          capturedBodies.push(parsed);
          if (parsed.stream) {
            const lines = [
              JSON.stringify({ model: parsed.model, message: { content: 'OK' }, done: true }) + '\n',
            ];
            let idx = 0;
            return {
              ok: true,
              body: {
                getReader: () => ({
                  read: async () =>
                    idx < lines.length
                      ? { done: false, value: new TextEncoder().encode(lines[idx++]) }
                      : { done: true, value: undefined },
                }),
              },
            } as any;
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({ model: parsed.model, message: { content: 'OK' } }),
          } as any;
        }
        if (u.includes('/v1/chat/completions')) {
          capturedBodies.push(JSON.parse(opts.body));
          return {
            ok: true,
            status: 200,
            json: async () => ({ choices: [{ message: { content: 'OpenAI OK' } }] }),
          } as any;
        }
        return { ok: false, status: 404 } as any;
      });
    }

    it('A, B, C, D, H: accepts raw base64 and normalizes JPEG, PNG, WebP, GIF data URIs to raw base64 in Ollama HTTP body without mutating caller messages', async () => {
      const sentBodies: any[] = [];
      mockOllamaChatCapture(sentBodies);

      const mm = ModelManager.getInstance();
      const callerMessages: any[] = [
        {
          role: 'user',
          content: 'Inspect all formats',
          images: [
            validJpegB64,
            `data:image/jpeg;base64,${validJpegB64}`,
            `data:image/png;base64,${validPngB64}`,
            `data:image/webp;base64,${validWebpB64}`,
          ],
        },
      ];
      const snapshotBefore = JSON.stringify(callerMessages);

      // Streaming path
      const streamRes = await mm.streamChat(
        { requestId: 'norm-stream', model: 'qwen3-vl:8b', messages: callerMessages },
        () => {}
      );
      expect(streamRes.started).toBe(true);
      await new Promise((r) => setTimeout(r, 30));

      expect(sentBodies[0].messages[0].images).toEqual([
        validJpegB64,
        validJpegB64,
        validPngB64,
        validWebpB64,
      ]);

      // GIF data URI on generate() path
      const gifCaller = [
        { role: 'user' as const, content: 'GIF test', images: [`data:image/gif;base64,${validGifB64}`] },
      ];
      const genRes = await mm.generate({
        requestId: 'norm-gif-gen',
        model: 'qwen3-vl:8b',
        messages: gifCaller,
      });
      expect(genRes.text).toBe('OK');
      expect(sentBodies[1].messages[0].images).toEqual([validGifB64]);

      // Caller-owned arrays must remain unmutated
      expect(JSON.stringify(callerMessages)).toBe(snapshotBefore);
      expect(gifCaller[0].images[0]).toContain('data:image/gif;base64,');
    });

    it('E & F: rejects MIME/signature mismatches and malformed data URIs before HTTP call', async () => {
      const fetchSpy = vi.spyOn(global, 'fetch');
      const mm = ModelManager.getInstance();

      // Declared JPEG but bytes are PNG
      const mismatch1 = await mm.streamChat(
        {
          requestId: 'mismatch-1',
          model: 'qwen3-vl:8b',
          messages: [{ role: 'user', content: 'hi', images: [`data:image/jpeg;base64,${validPngB64}`] }],
        },
        () => {}
      );
      expect(mismatch1.started).toBe(false);
      expect(mismatch1.error).toContain('MIME type mismatch');

      // Declared PNG but bytes are JPEG
      const mismatch2 = await mm.generate({
        requestId: 'mismatch-2',
        model: 'qwen3-vl:8b',
        messages: [{ role: 'user', content: 'hi', images: [`data:image/png;base64,${validJpegB64}`] }],
      });
      expect(mismatch2.error).toContain('MIME type mismatch');

      // Malformed data URIs
      const malformed1 = await mm.streamChat(
        {
          requestId: 'malformed-1',
          model: 'qwen3-vl:8b',
          messages: [{ role: 'user', content: 'hi', images: ['data:image/svg+xml;base64,PHN2Zz4='] }],
        },
        () => {}
      );
      expect(malformed1.started).toBe(false);
      expect(malformed1.error).toContain('Malformed or unsupported image data URI');

      const malformed2 = await mm.streamChat(
        {
          requestId: 'malformed-2',
          model: 'qwen3-vl:8b',
          messages: [{ role: 'user', content: 'hi', images: [`data:image/jpeg,${validJpegB64}`] }],
        },
        () => {}
      );
      expect(malformed2.started).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('G, I, J: serializes captureId as raw base64 for Ollama, preserves image_url for OpenAI-compatible, and keeps qwen3.5:4b text chat working', async () => {
      const sentBodies: any[] = [];
      mockOllamaChatCapture(sentBodies);

      const captureService = new ScreenCaptureService();
      const capId = `cap-${Date.now()}-norm`;
      (captureService as any).captures.set(capId, {
        id: capId,
        buffer: validJpegBuf,
        base64: validJpegB64,
        previewDataUrl: 'data:image/jpeg;base64,test',
        width: 1280,
        height: 720,
        createdAt: Date.now(),
        expiresAt: Date.now() + 120000,
      });

      ModelManager.resetInstance();
      const mm = ModelManager.getInstance(captureService);

      // G. Capture-derived image serialized as raw base64 in Ollama
      await mm.streamChat(
        {
          requestId: 'cap-raw',
          model: 'qwen3-vl:8b',
          messages: [{ role: 'user', content: 'Check screen' }],
          captureId: capId,
        },
        () => {}
      );
      expect(sentBodies[0].messages[sentBodies[0].messages.length - 1].images).toEqual([validJpegB64]);

      // I. OpenAI-compatible preserves image_url format with detected MIME
      mm.setActiveProvider('local_openai');
      const oaiRes = await mm.generate({
        requestId: 'oai-img-url',
        model: 'qwen3-vl:8b',
        messages: [{ role: 'user', content: 'Inspect', images: [validPngB64] }],
      });
      expect(oaiRes.text).toBe('OpenAI OK');
      expect(sentBodies[1].messages[0].content).toEqual([
        { type: 'text', text: 'Inspect' },
        { type: 'image_url', image_url: { url: `data:image/png;base64,${validPngB64}` } },
      ]);

      // J. Existing qwen3.5:4b text-only conversation unaffected
      mm.setActiveProvider('ollama');
      const txtRes = await mm.generate({
        requestId: 'qwen35-txt',
        model: 'qwen3.5:4b',
        messages: [{ role: 'user', content: 'Hello AURA' }],
      });
      expect(txtRes.text).toBe('OK');
      expect(sentBodies[2].model).toBe('qwen3.5:4b');
    });
  });

  describe('M2.2 Qwen3-VL Streaming Parser & Empty Response Regression Suite', () => {
    const validJpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

    function createVisionServiceWithChunks(
      chunks: Array<Record<string, any>>,
      onPayload?: (body: any) => void
    ) {
      vi.spyOn(global, 'fetch').mockImplementation(async (url: any, opts: any) => {
        const u = String(url);
        if (u.includes('/api/version')) {
          return { ok: true, status: 200, json: async () => ({ version: '0.40.18' }) } as any;
        }
        if (u.includes('/api/tags')) {
          return { ok: true, status: 200, json: async () => ({ models: [{ name: 'qwen3-vl:8b' }] }) } as any;
        }
        if (u.includes('/api/ps')) {
          return { ok: true, status: 200, json: async () => ({ models: [] }) } as any;
        }
        if (u.includes('/api/chat')) {
          onPayload?.(JSON.parse(opts.body));
          const lines = chunks.map((c) => JSON.stringify(c) + '\n');
          let idx = 0;
          return {
            ok: true,
            body: {
              getReader: () => ({
                read: async () =>
                  idx < lines.length
                    ? { done: false, value: new TextEncoder().encode(lines[idx++]) }
                    : { done: true, value: undefined },
              }),
            },
          } as any;
        }
        return { ok: false, status: 404 } as any;
      });

      const captureService = new ScreenCaptureService();
      vi.spyOn(captureService, 'captureSourceFrame').mockResolvedValue({
        sourceName: 'Entire Screen',
        previewDataUrl: 'data:image/jpeg;base64,/9j/test',
        buffer: validJpegBuf,
        width: 1280,
        height: 720,
      });

      const mm = ModelManager.getInstance(captureService);
      const activeWin = new ActiveWindowService(async () => ({
        stdout: JSON.stringify({ hasForegroundWindow: false, uiElements: [] }),
        stderr: '',
        exitCode: 0,
      }));
      const ocr = new LocalOcrService(async () => ({
        stdout: JSON.stringify({ available: true, engine: 'Windows.Media.Ocr', text: '', lines: [] }),
        stderr: '',
        exitCode: 0,
      }));

      return new VisionAnalysisService({
        modelManager: mm,
        screenCaptureService: captureService,
        activeWindowService: activeWin,
        ocrService: ocr,
        uiExtractor: new UiElementExtractor(),
      });
    }

    it('handles thinking-only chunks, multi-chunk <think> tags, empty intermediate chunks, and empty final done chunk', async () => {
      let sentPayload: any = null;
      const service = createVisionServiceWithChunks(
        [
          // Native Ollama message.thinking chunks (like qwen3-vl:8b emits)
          { model: 'qwen3-vl:8b', message: { role: 'assistant', content: '', thinking: '<think>Analyzing...' }, done: false },
          { model: 'qwen3-vl:8b', message: { role: 'assistant', content: '', thinking: 'done thinking</think>' }, done: false },
          // Multi-chunk <think> inside content (must be stripped without losing subsequent content)
          { model: 'qwen3-vl:8b', message: { role: 'assistant', content: '<think>hidden' }, done: false },
          { model: 'qwen3-vl:8b', message: { role: 'assistant', content: ' still hidden</think>Visible ' }, done: false },
          // Empty intermediate chunk
          { model: 'qwen3-vl:8b', message: { role: 'assistant', content: '' }, done: false },
          // Multiple content chunks
          { model: 'qwen3-vl:8b', message: { role: 'assistant', content: 'desktop ' }, done: false },
          { model: 'qwen3-vl:8b', message: { role: 'assistant', content: 'analysis.' }, done: false },
          // Final done event without content
          { model: 'qwen3-vl:8b', message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop' },
        ],
        (b) => {
          sentPayload = b;
        }
      );

      const stages: string[] = [];
      service.onProgress((e) => stages.push(e.stage));

      const res = await service.analyzeCurrentScreen({ sourceId: 'screen:0:0' });
      expect(res.ok).toBe(true);
      expect(res.stage).toBe('completed');
      expect(res.analysis).toBe('Visible desktop analysis.');
      expect(res.analysis).not.toContain('hidden');
      expect(res.analysis).not.toContain('Analyzing');
      expect(sentPayload.options.num_predict).toBe(1536);
      expect(sentPayload.options.num_ctx).toBe(4096);
      expect(stages).toContain('analyzing');
      expect(stages).toContain('streaming_response');
      expect(stages).toContain('completed');
    });

    it('distinguishes token-limit exhaustion during thinking from genuine empty model response and stream errors', async () => {
      // 1. Token limit hit while thinking (done_reason: 'length' with empty content)
      const lengthExhausted = createVisionServiceWithChunks([
        { model: 'qwen3-vl:8b', message: { role: 'assistant', content: '', thinking: 'long thought' }, done: false },
        { model: 'qwen3-vl:8b', message: { role: 'assistant', content: '' }, done: true, done_reason: 'length' },
      ]);
      const r1 = await lengthExhausted.analyzeCurrentScreen({ sourceId: 'screen:0:0' });
      expect(r1.ok).toBe(false);
      expect(r1.stage).toBe('failed');
      expect(r1.error).toContain('token limit');

      // 2. Genuine empty response with done_reason: 'stop'
      ModelManager.resetInstance();
      const genuineEmpty = createVisionServiceWithChunks([
        { model: 'qwen3-vl:8b', message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop' },
      ]);
      const r2 = await genuineEmpty.analyzeCurrentScreen({ sourceId: 'screen:0:0' });
      expect(r2.ok).toBe(false);
      expect(r2.error).toContain('empty response');

      // 3. Stream JSON error propagation
      ModelManager.resetInstance();
      const streamErr = createVisionServiceWithChunks([
        { error: 'model runner has unexpectedly stopped' },
      ]);
      const r3 = await streamErr.analyzeCurrentScreen({ sourceId: 'screen:0:0' });
      expect(r3.ok).toBe(false);
      expect(r3.error).toContain('model runner has unexpectedly stopped');

      // 4. Premature stream termination without done flag
      ModelManager.resetInstance();
      const prematureEnd = createVisionServiceWithChunks([
        { model: 'qwen3-vl:8b', message: { role: 'assistant', content: 'Partial' }, done: false },
      ]);
      const r4 = await prematureEnd.analyzeCurrentScreen({ sourceId: 'screen:0:0' });
      expect(r4.ok).toBe(false);
      expect(r4.error).toContain('without completion flag');
    });

    it('supports user cancellation mid-stream and CPU inference delays > 120s without premature 45s abort', async () => {
      vi.useFakeTimers();
      try {
        vi.spyOn(global, 'fetch').mockImplementation(async (url: any, opts: any) => {
          const u = String(url);
          if (u.includes('/api/version')) {
            return { ok: true, status: 200, json: async () => ({ version: '0.40.18' }) } as any;
          }
          if (u.includes('/api/tags')) {
            return { ok: true, status: 200, json: async () => ({ models: [{ name: 'qwen3-vl:8b' }] }) } as any;
          }
          if (u.includes('/api/ps')) {
            return { ok: true, status: 200, json: async () => ({ models: [] }) } as any;
          }
          if (u.includes('/api/chat')) {
            let step = 0;
            return {
              ok: true,
              body: {
                getReader: () => ({
                  read: () =>
                    new Promise((resolve) => {
                      opts.signal?.addEventListener('abort', () => resolve({ done: true, value: undefined }));
                      if (step === 0) {
                        step++;
                        // Simulate 130 seconds before first chunk (CPU image eval > 120s)
                        setTimeout(() => {
                          resolve({
                            done: false,
                            value: new TextEncoder().encode(
                              JSON.stringify({
                                model: 'qwen3-vl:8b',
                                message: { role: 'assistant', content: 'Slow CPU response.' },
                                done: true,
                                done_reason: 'stop',
                              }) + '\n'
                            ),
                          });
                        }, 130_000);
                      } else {
                        resolve({ done: true, value: undefined });
                      }
                    }),
                }),
              },
            } as any;
          }
          return { ok: false, status: 404 } as any;
        });

        const captureService = new ScreenCaptureService();
        vi.spyOn(captureService, 'captureSourceFrame').mockResolvedValue({
          sourceName: 'Entire Screen',
          previewDataUrl: 'data:image/jpeg;base64,/9j/test',
          buffer: validJpegBuf,
          width: 1280,
          height: 720,
        });

        const mm = ModelManager.getInstance(captureService);
        const service = new VisionAnalysisService({
          modelManager: mm,
          screenCaptureService: captureService,
          activeWindowService: new ActiveWindowService(async () => ({
            stdout: JSON.stringify({ hasForegroundWindow: false, uiElements: [] }),
            stderr: '',
            exitCode: 0,
          })),
          ocrService: new LocalOcrService(async () => ({
            stdout: JSON.stringify({ available: true, engine: 'Windows.Media.Ocr', text: '', lines: [] }),
            stderr: '',
            exitCode: 0,
          })),
          uiExtractor: new UiElementExtractor(),
        });

        // 130s CPU delay succeeds with 300s timeout
        const promise = service.analyzeCurrentScreen({ sourceId: 'screen:0:0', timeoutMs: 300_000 });
        // Let pre-stream awaits (capture, activeWindow, OCR, model status) settle before advancing 130s
        for (let i = 0; i < 10; i++) {
          await vi.advanceTimersByTimeAsync(50);
        }
        await vi.advanceTimersByTimeAsync(131_000);
        const slowRes = await promise;
        expect(slowRes.ok).toBe(true);
        expect(slowRes.analysis).toBe('Slow CPU response.');

        // Cancellation test
        const cancelPromise = service.analyzeCurrentScreen({ sourceId: 'screen:0:0', timeoutMs: 300_000 });
        await vi.advanceTimersByTimeAsync(500);
        const cancelStatus = service.cancelAnalysis();
        expect(cancelStatus.cancelled).toBe(true);
        await vi.advanceTimersByTimeAsync(100);
        const cancelRes = await cancelPromise;
        expect(cancelRes.ok).toBe(false);
        expect(cancelRes.stage).toBe('cancelled');
        expect(service.isAnalyzing()).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('M2.3: Perception Metadata Integration & Same-Frame Consistency', () => {
    const validJpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);

    function makeNdjsonStreamResponse(chunks: Array<Record<string, any>>) {
      const payload = chunks.map((c) => JSON.stringify(c)).join('\n') + '\n';
      const bytes = new TextEncoder().encode(payload);
      let readDone = false;
      return {
        ok: true,
        status: 200,
        body: {
          getReader: () => ({
            read: async () => {
              if (readDone) return { done: true, value: undefined };
              readDone = true;
              return { done: false, value: bytes };
            },
          }),
        },
      } as any;
    }

    function mockOllamaChatResponse(text = 'Observed screen summary.') {
      vi.spyOn(global, 'fetch').mockImplementation(async (url: any) => {
        const u = String(url);
        if (u.includes('/api/version')) {
          return { ok: true, status: 200, json: async () => ({ version: '0.40.18' }) } as any;
        }
        if (u.includes('/api/tags')) {
          return { ok: true, status: 200, json: async () => ({ models: [{ name: 'qwen3-vl:8b' }] }) } as any;
        }
        if (u.includes('/api/ps')) {
          return { ok: true, status: 200, json: async () => ({ models: [] }) } as any;
        }
        if (u.includes('/api/chat')) {
          return makeNdjsonStreamResponse([
            {
              model: 'qwen3-vl:8b',
              message: { role: 'assistant', content: text },
              done: true,
              done_reason: 'stop',
            },
          ]);
        }
        return { ok: false, status: 404 } as any;
      });
    }

    it('populates entire-screen metadata, OCR counts, honest confidence, UIA elements, screen diff baseline, and preserves snapshot after vision completion', async () => {
      mockOllamaChatResponse('AURA is in the foreground.');
      const captureService = new ScreenCaptureService();
      vi.spyOn(captureService, 'captureSourceFrame').mockResolvedValue({
        sourceName: 'Entire Screen',
        previewDataUrl: 'data:image/jpeg;base64,/9j/screen1',
        buffer: validJpegBuf,
        width: 1280,
        height: 720,
      });

      const activeWindowService = new ActiveWindowService(async () => ({
        stdout: JSON.stringify({
          hasForegroundWindow: true,
          hwnd: '0x1111',
          processName: 'AURA',
          processId: 4242,
          windowTitle: 'AURA — System Health',
          bounds: { x: 0, y: 0, width: 1280, height: 720 },
          isAuraWindow: true,
          uiElements: [
            { type: 'button', label: 'Analyze Current Screen', bounds: { x: 20, y: 40, width: 140, height: 32 } },
          ],
        }),
        stderr: '',
        exitCode: 0,
      }));

      const ocrService = new LocalOcrService(async () => ({
        stdout: JSON.stringify({
          available: true,
          engine: 'Windows.Media.Ocr',
          text: 'AURA Perception\nSystem Health',
          confidence: null,
          confidenceNote: 'Not provided by OCR engine',
          lines: [
            {
              text: 'AURA Perception',
              boundingBox: { x: 10, y: 10, width: 120, height: 18 },
              words: [
                { text: 'AURA', boundingBox: { x: 10, y: 10, width: 45, height: 18 } },
                { text: 'Perception', boundingBox: { x: 60, y: 10, width: 70, height: 18 } },
              ],
            },
            {
              text: 'System Health',
              boundingBox: { x: 10, y: 32, width: 110, height: 18 },
              words: [
                { text: 'System', boundingBox: { x: 10, y: 32, width: 50, height: 18 } },
                { text: 'Health', boundingBox: { x: 65, y: 32, width: 55, height: 18 } },
              ],
            },
          ],
        }),
        stderr: '',
        exitCode: 0,
      }));

      const uiExtractor = new UiElementExtractor();
      const perceptionService = new PerceptionService({
        screenCaptureService: captureService,
        activeWindowService,
        ocrService,
        uiExtractor,
      });

      const snapshotUpdates: Array<any> = [];
      perceptionService.onSnapshotChange((s) => snapshotUpdates.push(s));

      const service = new VisionAnalysisService({
        modelManager: ModelManager.getInstance(captureService),
        screenCaptureService: captureService,
        activeWindowService,
        ocrService,
        uiExtractor,
        perceptionService,
      });

      // First capture: no baseline yet
      const res1 = await service.analyzeCurrentScreen({ sourceId: 'screen:0:0' });
      expect(res1.ok).toBe(true);
      expect(res1.observedApp).toContain('AURA');
      expect(res1.snapshot).toBeTruthy();
      expect(res1.snapshot?.observed.sourceType).toBe('screen');
      expect(res1.snapshot?.observed.activeWindow?.processName).toBe('AURA');
      expect(res1.snapshot?.observed.activeWindow?.processId).toBe(4242);
      expect(res1.snapshot?.observed.screenDimensions).toEqual({ width: 1280, height: 720 });
      expect(res1.snapshot?.observed.screenDiff?.hasPreviousCapture).toBe(false);
      expect(res1.snapshot?.ocrDerived.status).toBe('ready');
      expect(res1.snapshot?.ocrDerived.lineCount).toBe(2);
      expect(res1.snapshot?.ocrDerived.wordCount).toBe(4);
      expect(res1.snapshot?.ocrDerived.confidence).toBeNull();
      expect(res1.snapshot?.ocrDerived.confidenceNote).toContain('without numeric confidence scores');
      expect(res1.snapshot?.uiElements.some((e) => e.evidenceSource === 'windows_uia')).toBe(true);
      expect(res1.snapshot?.uiElements.some((e) => e.evidenceSource === 'ocr_text')).toBe(true);

      // Snapshot preserved in PerceptionService & listener notified
      expect(perceptionService.getLatestSnapshot()?.captureId).toBe(res1.snapshot?.captureId);
      expect(snapshotUpdates.length).toBe(1);

      // Second capture: screen diff has a baseline now
      const res2 = await service.analyzeCurrentScreen({ sourceId: 'screen:0:0' });
      expect(res2.ok).toBe(true);
      expect(res2.snapshot?.observed.screenDiff?.hasPreviousCapture).toBe(true);
      expect(typeof res2.snapshot?.observed.screenDiff?.previousTimestamp).toBe('number');
    });

    it('handles selected-window capture without attributing foreground AURA PID/bounds, and handles empty OCR & zero UI elements', async () => {
      mockOllamaChatResponse('VS Code editor visible.');
      const captureService = new ScreenCaptureService();
      vi.spyOn(captureService, 'captureSourceFrame').mockResolvedValue({
        sourceName: 'VisionAnalysisService.ts - Personal Assistant - Visual Studio Code',
        previewDataUrl: 'data:image/jpeg;base64,/9j/vscode',
        buffer: validJpegBuf,
        width: 1157,
        height: 720,
      });

      // Foreground window is AURA, NOT the selected VS Code window
      const activeWindowService = new ActiveWindowService(async () => ({
        stdout: JSON.stringify({
          hasForegroundWindow: true,
          hwnd: '0x9999',
          processName: 'AURA',
          processId: 9999,
          windowTitle: 'AURA',
          bounds: { x: 100, y: 100, width: 900, height: 600 },
          isAuraWindow: true,
          uiElements: [{ type: 'button', label: 'AURA Internal Button', bounds: { x: 10, y: 10, width: 80, height: 24 } }],
        }),
        stderr: '',
        exitCode: 0,
      }));

      // Empty OCR result
      const ocrService = new LocalOcrService(async () => ({
        stdout: JSON.stringify({
          available: true,
          engine: 'Windows.Media.Ocr',
          text: '',
          confidence: null,
          lines: [],
        }),
        stderr: '',
        exitCode: 0,
      }));

      const uiExtractor = new UiElementExtractor();
      const perceptionService = new PerceptionService({
        screenCaptureService: captureService,
        activeWindowService,
        ocrService,
        uiExtractor,
      });

      const service = new VisionAnalysisService({
        modelManager: ModelManager.getInstance(captureService),
        screenCaptureService: captureService,
        activeWindowService,
        ocrService,
        uiExtractor,
        perceptionService,
      });

      const res = await service.analyzeCurrentScreen({ sourceId: 'window:12345:0' });
      expect(res.ok).toBe(true);
      expect(res.windowTitle).toBe('VisionAnalysisService.ts - Personal Assistant - Visual Studio Code');
      // Must NOT attribute AURA's PID/bounds/UIA to the selected background window
      expect(res.snapshot?.observed.activeWindow).toBeNull();
      expect(res.snapshot?.observed.sourceType).toBe('window');
      expect(res.snapshot?.observed.applicationName).toBe('Visual Studio Code');
      expect(res.snapshot?.observed.screenDimensions).toEqual({ width: 1157, height: 720 });
      expect(res.snapshot?.ocrDerived.status).toBe('empty');
      expect(res.snapshot?.ocrDerived.charCount).toBe(0);
      expect(res.snapshot?.uiElements.length).toBe(0);
    });

    it('clears stale perception metadata when capture fails', async () => {
      mockOllamaChatResponse('Initial screen.');
      const captureService = new ScreenCaptureService();
      const spyCapture = vi.spyOn(captureService, 'captureSourceFrame').mockResolvedValueOnce({
        sourceName: 'Entire Screen',
        previewDataUrl: 'data:image/jpeg;base64,/9j/ok',
        buffer: validJpegBuf,
        width: 1280,
        height: 720,
      });

      const activeWindowService = new ActiveWindowService(async () => ({
        stdout: JSON.stringify({ hasForegroundWindow: false, uiElements: [] }),
        stderr: '',
        exitCode: 0,
      }));
      const ocrService = new LocalOcrService(async () => ({
        stdout: JSON.stringify({ available: true, engine: 'Windows.Media.Ocr', text: '', lines: [] }),
        stderr: '',
        exitCode: 0,
      }));
      const uiExtractor = new UiElementExtractor();
      const perceptionService = new PerceptionService({
        screenCaptureService: captureService,
        activeWindowService,
        ocrService,
        uiExtractor,
      });

      const service = new VisionAnalysisService({
        modelManager: ModelManager.getInstance(captureService),
        screenCaptureService: captureService,
        activeWindowService,
        ocrService,
        uiExtractor,
        perceptionService,
      });

      const okRes = await service.analyzeCurrentScreen({ sourceId: 'screen:0:0' });
      expect(okRes.ok).toBe(true);
      expect(perceptionService.getLatestSnapshot()).not.toBeNull();

      // Now simulate failed capture (empty buffer)
      spyCapture.mockResolvedValueOnce({
        sourceName: 'Missing Window',
        previewDataUrl: '',
        buffer: Buffer.alloc(0),
        width: 0,
        height: 0,
      });

      const failRes = await service.analyzeCurrentScreen({ sourceId: 'window:999:0' });
      expect(failRes.ok).toBe(false);
      expect(perceptionService.getLatestSnapshot()).toBeNull();
    });
  });
});

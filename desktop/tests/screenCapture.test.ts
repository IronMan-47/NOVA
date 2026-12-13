import { describe, it, expect, vi, beforeEach } from 'vitest';
import { validateCaptureId } from '../electron/validation';
import { ScreenCaptureService, CAPTURE_TTL_MS, MAX_CAPTURE_SIZE_BYTES } from '../electron/screenCaptureService';
import { OllamaService, VISION_SYSTEM_INSTRUCTION } from '../electron/ollamaService';
import type { OllamaChatMessage } from '../src/services/ollama/types';

describe('Screen Capture & Awareness (Milestone 3)', () => {
  describe('IPC Validation for Capture IDs', () => {
    it('accepts valid capture IDs', () => {
      const res = validateCaptureId('cap-1730000000-abc1234');
      expect(res.valid).toBe(true);
      expect(res.value).toBe('cap-1730000000-abc1234');
    });

    it('rejects empty or whitespace-only capture IDs', () => {
      expect(validateCaptureId('').valid).toBe(false);
      expect(validateCaptureId('   ').valid).toBe(false);
    });

    it('rejects capture IDs that do not start with cap-', () => {
      expect(validateCaptureId('screenshot-1234').valid).toBe(false);
      expect(validateCaptureId('img_123').valid).toBe(false);
    });

    it('rejects capture IDs with path traversal or invalid characters', () => {
      expect(validateCaptureId('cap-../../../etc/passwd').valid).toBe(false);
      expect(validateCaptureId('cap-id;rm -rf /').valid).toBe(false);
    });

    it('rejects capture IDs exceeding 128 characters', () => {
      expect(validateCaptureId('cap-' + 'a'.repeat(126)).valid).toBe(false);
    });
  });

  describe('ScreenCaptureService Lifecycle & Single-Use Handles', () => {
    let service: ScreenCaptureService;

    beforeEach(() => {
      service = new ScreenCaptureService();
    });

    it('generates unique capture handles and stores them in memory', () => {
      // Simulate manually storing a capture (testing the storage & lifecycle layer)
      const fakeBuffer = Buffer.from('fake-jpeg-data');
      const now = Date.now();
      const captureId = `cap-${now}-test1`;

      (service as any).captures.set(captureId, {
        id: captureId,
        buffer: fakeBuffer,
        base64: fakeBuffer.toString('base64'),
        previewDataUrl: 'data:image/jpeg;base64,ZmFrZQ==',
        width: 1920,
        height: 1080,
        createdAt: now,
        expiresAt: now + CAPTURE_TTL_MS,
      });

      expect(service.getCaptureCount()).toBe(1);
      const retrieved = service.getCapture(captureId);
      expect(retrieved).not.toBeNull();
      expect(retrieved?.width).toBe(1920);
    });

    it('enforces single-use consumption: consuming deletes capture immediately', () => {
      const fakeBuffer = Buffer.from('fake-jpeg-data');
      const now = Date.now();
      const captureId = `cap-${now}-singleuse`;

      (service as any).captures.set(captureId, {
        id: captureId,
        buffer: fakeBuffer,
        base64: fakeBuffer.toString('base64'),
        previewDataUrl: 'data:image/jpeg;base64,ZmFrZQ==',
        width: 1920,
        height: 1080,
        createdAt: now,
        expiresAt: now + CAPTURE_TTL_MS,
      });

      // First consumption succeeds
      const consumed1 = service.consumeCapture(captureId);
      expect(consumed1).not.toBeNull();
      expect(consumed1?.id).toBe(captureId);

      // Second consumption fails (already consumed!)
      const consumed2 = service.consumeCapture(captureId);
      expect(consumed2).toBeNull();
      expect(service.getCaptureCount()).toBe(0);
    });

    it('expires captures after TTL (2 minutes)', () => {
      const fakeBuffer = Buffer.from('fake-jpeg-data');
      const pastTime = Date.now() - (CAPTURE_TTL_MS + 1000);
      const captureId = `cap-${pastTime}-expired`;

      (service as any).captures.set(captureId, {
        id: captureId,
        buffer: fakeBuffer,
        base64: fakeBuffer.toString('base64'),
        previewDataUrl: 'data:image/jpeg;base64,ZmFrZQ==',
        width: 1920,
        height: 1080,
        createdAt: pastTime,
        expiresAt: pastTime + CAPTURE_TTL_MS, // in the past
      });

      // Attempting to consume an expired capture must return null
      const consumed = service.consumeCapture(captureId);
      expect(consumed).toBeNull();
    });

    it('discards capture cleanly when user cancels attachment', () => {
      const fakeBuffer = Buffer.from('fake-jpeg-data');
      const now = Date.now();
      const captureId = `cap-${now}-discard`;

      (service as any).captures.set(captureId, {
        id: captureId,
        buffer: fakeBuffer,
        base64: fakeBuffer.toString('base64'),
        previewDataUrl: 'data:image/jpeg;base64,ZmFrZQ==',
        width: 1920,
        height: 1080,
        createdAt: now,
        expiresAt: now + CAPTURE_TTL_MS,
      });

      expect(service.discardCapture(captureId)).toBe(true);
      expect(service.getCaptureCount()).toBe(0);
      expect(service.discardCapture(captureId)).toBe(false);
    });

    it('clearAll() removes all stored captures and clears timers', () => {
      for (let i = 0; i < 3; i++) {
        const id = `cap-${Date.now()}-${i}`;
        (service as any).captures.set(id, {
          id,
          buffer: Buffer.from('test'),
          base64: 'test',
          previewDataUrl: 'data:test',
          width: 800,
          height: 600,
          createdAt: Date.now(),
          expiresAt: Date.now() + 10000,
        });
      }

      expect(service.getCaptureCount()).toBe(3);
      service.clearAll();
      expect(service.getCaptureCount()).toBe(0);
    });
  });

  describe('Ollama Vision Payload Integration', () => {
    it('attaches base64 image strictly to user message and appends vision directive', async () => {
      const captureService = new ScreenCaptureService();
      const ollamaService = new OllamaService(captureService);

      const fakeBuffer = Buffer.concat([
        Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
        Buffer.from('my-screen-pixels'),
      ]);
      const fakeBase64 = fakeBuffer.toString('base64');
      const now = Date.now();
      const captureId = `cap-${now}-vision`;

      (captureService as any).captures.set(captureId, {
        id: captureId,
        buffer: fakeBuffer,
        base64: fakeBase64,
        previewDataUrl: 'data:image/jpeg;base64,test',
        width: 1920,
        height: 1080,
        createdAt: now,
        expiresAt: now + CAPTURE_TTL_MS,
      });

      let capturedPayload: any = null;
      (global as any).fetch = vi.fn().mockImplementation((_url, opts) => {
        capturedPayload = JSON.parse(opts.body);
        return Promise.resolve({
          ok: true,
          body: {
            getReader: () => ({
              read: async () => ({ done: true, value: undefined }),
            }),
          },
        });
      });

      const mockWindow: any = {
        isDestroyed: () => false,
        webContents: { send: vi.fn() },
      };

      const messages: OllamaChatMessage[] = [
        { role: 'system', content: 'You are AURA.' },
        { role: 'user', content: 'What song is playing?' },
      ];

      await ollamaService.chatStream(mockWindow, {
        requestId: 'req-vision-1',
        messages,
        captureId,
      });

      expect(capturedPayload).not.toBeNull();
      const sentMessages = capturedPayload.messages;

      // System message has vision directive injected
      expect(sentMessages[0].role).toBe('system');
      expect(sentMessages[0].content).toContain(VISION_SYSTEM_INSTRUCTION);

      // User message has images array containing the base64 screenshot
      expect(sentMessages[1].role).toBe('user');
      expect(sentMessages[1].content).toBe('What song is playing?');
      expect(sentMessages[1].images).toEqual([fakeBase64]);

      // Capture was consumed (single-use)
      expect(captureService.getCapture(captureId)).toBeNull();
    });

    it('rejects request gracefully if captureId is expired or invalid', async () => {
      const captureService = new ScreenCaptureService();
      const ollamaService = new OllamaService(captureService);

      const mockWindow: any = {
        isDestroyed: () => false,
        webContents: { send: vi.fn() },
      };

      const result = await ollamaService.chatStream(mockWindow, {
        requestId: 'req-vision-fail',
        messages: [{ role: 'user', content: 'Analyze screen' }],
        captureId: 'cap-does-not-exist',
      });

      expect(result.started).toBe(false);
      expect(result.error).toContain('Screen capture has expired, is invalid, or was already consumed');
    });
  });
});

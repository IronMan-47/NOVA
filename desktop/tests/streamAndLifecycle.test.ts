import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OllamaService, DEFAULT_AURA_SYSTEM_PROMPT } from '../electron/ollamaService';
import { OllamaChatAdapter } from '../src/services/chat/ollamaAdapter';
import { ChatService } from '../src/services/chat/chatService';

describe('Stream Integrity, Model Discovery & Lifecycle', () => {
  describe('Model Discovery Side-Effects', () => {
    it('does not mutate or overwrite selectedModel or persist config during getModels()', async () => {
      const ollamaService = new OllamaService();
      const initialConfig = ollamaService.getConfig();
      expect(initialConfig.selectedModel).toBe('qwen3.5:4b');

      // Mock fetch returning models where 'qwen3.5:4b' is NOT present
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          models: [
            { name: 'llama3:8b', model: 'llama3:8b', size: 4000000000 },
            { name: 'mistral:7b', model: 'mistral:7b', size: 5000000000 },
          ],
        }),
      });
      (global as any).fetch = mockFetch;

      const res = await ollamaService.getModels();
      expect(res.models.length).toBe(2);

      // Verify config was NOT mutated
      const afterConfig = ollamaService.getConfig();
      expect(afterConfig.selectedModel).toBe('qwen3.5:4b');
      expect(afterConfig.endpoint).toBe(initialConfig.endpoint);
    });
  });

  describe('Stream Completion & Premature EOF', () => {
    it('notifies error when HTTP stream reaches EOF without terminal done flag', async () => {
      const ollamaService = new OllamaService();

      // Simulate stream that sends one chunk and closes without done: true
      const chunks = [
        new TextEncoder().encode(JSON.stringify({ model: 'qwen3.5:4b', message: { content: 'Incomplete' }, done: false }) + '\n'),
      ];
      let chunkIdx = 0;

      const mockBody = {
        getReader: () => ({
          read: async () => {
            if (chunkIdx < chunks.length) {
              return { done: false, value: chunks[chunkIdx++] };
            }
            return { done: true, value: undefined }; // Stream EOF without done message!
          },
        }),
      };

      (global as any).fetch = vi.fn().mockResolvedValue({
        ok: true,
        body: mockBody,
      });

      const sentChunks: any[] = [];
      const mockWindow: any = {
        isDestroyed: () => false,
        webContents: {
          send: (_channel: string, payload: any) => sentChunks.push(payload),
        },
      };

      const startRes = await ollamaService.chatStream(mockWindow, {
        requestId: 'req-incomplete-stream',
        messages: [{ role: 'user', content: 'Tell me a story' }],
      });

      expect(startRes.started).toBe(true);

      // Wait briefly for asynchronous stream loop to complete
      await new Promise((r) => setTimeout(r, 60));

      // Should have received the first content chunk, then an error chunk
      expect(sentChunks.length).toBe(2);
      expect(sentChunks[0].content).toBe('Incomplete');
      expect(sentChunks[0].done).toBe(false);

      // Final chunk must report error and done
      expect(sentChunks[1].done).toBe(true);
      expect(sentChunks[1].error).toContain('Stream ended prematurely without completion flag');
    });
  });

  describe('Lifecycle & AbortAll', () => {
    it('aborts all active requests on abortAll()', async () => {
      const ollamaService = new OllamaService();

      // Mock body that stays open until aborted
      let aborted = false;
      const mockBody = {
        getReader: () => ({
          read: () => {
            return new Promise((resolve) => {
              if (aborted) {
                resolve({ done: true, value: undefined });
              }
              // Wait until abort signal fires
            });
          },
        }),
      };

      (global as any).fetch = vi.fn().mockImplementation((_url, opts) => {
        opts.signal.addEventListener('abort', () => {
          aborted = true;
        });
        return Promise.resolve({
          ok: true,
          body: mockBody,
        });
      });

      const mockWindow: any = {
        isDestroyed: () => false,
        webContents: { send: vi.fn() },
      };

      // Start stream
      const streamPromise = await ollamaService.chatStream(mockWindow, {
        requestId: 'req-active-1',
        messages: [{ role: 'user', content: 'test' }],
      });

      expect(streamPromise.started).toBe(true);
      expect(ollamaService.getActiveRequestCount()).toBe(1);

      // Trigger abortAll
      ollamaService.abortAll();

      expect(ollamaService.getActiveRequestCount()).toBe(0);
    });
  });

  describe('System Prompt Configuration', () => {
    it('uses configured system prompt in adapter messages', async () => {
      let passedMessages: any[] = [];
      const mockWindow: any = {
        electronAPI: {
          ollamaChatStream: vi.fn().mockImplementation((params) => {
            passedMessages = params.messages;
            return Promise.resolve({ started: true });
          }),
          onOllamaChunk: vi.fn().mockReturnValue(() => {}),
        },
      };
      (global as any).window = mockWindow;

      const adapter = new OllamaChatAdapter();
      const customPrompt = 'Custom persona: Be extremely terse.';

      adapter.sendMessage(
        [{ id: '1', role: 'user', content: 'Hello', timestamp: Date.now(), status: 'complete' }],
        undefined,
        { systemPrompt: customPrompt }
      );

      expect(passedMessages.length).toBe(2);
      expect(passedMessages[0].role).toBe('system');
      expect(passedMessages[0].content).toBe(customPrompt);
      expect(passedMessages[1].role).toBe('user');
    });

    it('falls back to default system prompt when no custom prompt is specified', async () => {
      let passedMessages: any[] = [];
      const mockWindow: any = {
        electronAPI: {
          ollamaChatStream: vi.fn().mockImplementation((params) => {
            passedMessages = params.messages;
            return Promise.resolve({ started: true });
          }),
          onOllamaChunk: vi.fn().mockReturnValue(() => {}),
        },
      };
      (global as any).window = mockWindow;

      const adapter = new OllamaChatAdapter();

      adapter.sendMessage(
        [{ id: '1', role: 'user', content: 'Hello', timestamp: Date.now(), status: 'complete' }]
      );

      expect(passedMessages[0].content).toBe(DEFAULT_AURA_SYSTEM_PROMPT);
    });
  });
});

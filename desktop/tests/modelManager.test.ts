import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ModelManager } from '../electron/intelligence/ModelManager';
import { OllamaEngine } from '../electron/intelligence/providers/OllamaEngine';
import { OpenAICompatibleEngine } from '../electron/intelligence/providers/OpenAICompatibleEngine';
import { CapabilityRegistry } from '../electron/intelligence/capabilityRegistry';
import { OllamaService } from '../electron/ollamaService';
import {
  validateLocalLoopbackEndpoint,
  validateProviderId,
  validateModelName,
  validateCapability,
} from '../electron/validation';

describe('Milestone 1: Intelligence Abstraction & Model Manager', () => {
  let modelManager: ModelManager;

  beforeEach(() => {
    ModelManager.resetInstance();
    modelManager = ModelManager.getInstance();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    ModelManager.resetInstance();
    vi.restoreAllMocks();
  });

  describe('1. InferenceEngine Contract & Default State', () => {
    it('initializes OllamaEngine with expected provider ID, default model, and default loopback endpoint', () => {
      const ollama = modelManager.getOllamaEngine();
      expect(ollama).toBeInstanceOf(OllamaEngine);
      expect(ollama.providerId).toBe('ollama');
      expect(ollama.name).toBe('Ollama Local LLM');
      expect(ollama.defaultEndpoint).toBe('http://127.0.0.1:11434');
      expect(ollama.getEndpoint()).toBe('http://127.0.0.1:11434');
      expect(ollama.getConfig().selectedModel).toBe('qwen3.5:4b');
    });

    it('initializes OpenAICompatibleEngine with expected provider ID and default loopback endpoint', () => {
      const engine = modelManager.getEngine('local_openai') as OpenAICompatibleEngine;
      expect(engine).toBeInstanceOf(OpenAICompatibleEngine);
      expect(engine.providerId).toBe('local_openai');
      expect(engine.name).toBe('Local OpenAI-Compatible Server');
      expect(engine.defaultEndpoint).toBe('http://127.0.0.1:8000/v1');
      expect(engine.getEndpoint()).toBe('http://127.0.0.1:8000/v1');
    });

    it('defaults active provider to "ollama" and active model to "qwen3.5:4b"', () => {
      expect(modelManager.getActiveProviderId()).toBe('ollama');
      expect(modelManager.getActiveModel()).toBe('qwen3.5:4b');
      expect(modelManager.getActiveEngine().providerId).toBe('ollama');
    });
  });

  describe('2. Provider Discovery, Switching & Model Selection', () => {
    it('lists registered providers with descriptors and availability', async () => {
      vi.spyOn(global, 'fetch').mockImplementation(async (url: any) => {
        const urlStr = String(url);
        if (urlStr.includes('11434')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ version: '0.5.1' }),
          } as any;
        }
        return {
          ok: false,
          status: 503,
          json: async () => ({ error: 'Unavailable' }),
        } as any;
      });

      const providers = await modelManager.listProviders();
      expect(providers.length).toBe(2);

      const ollama = providers.find((p) => p.id === 'ollama');
      expect(ollama).toBeDefined();
      expect(ollama?.isLocal).toBe(true);
      expect(ollama?.isAvailable).toBe(true);
      expect(ollama?.version).toBe('0.5.1');

      const openai = providers.find((p) => p.id === 'local_openai');
      expect(openai).toBeDefined();
      expect(openai?.isLocal).toBe(true);
      expect(openai?.isAvailable).toBe(false);
    });

    it('switches active provider and respects registered engine', () => {
      const switchRes = modelManager.setActiveProvider('local_openai');
      expect(switchRes.success).toBe(true);
      expect(modelManager.getActiveProviderId()).toBe('local_openai');
      expect(modelManager.getActiveEngine().providerId).toBe('local_openai');

      const switchBack = modelManager.setActiveProvider('ollama');
      expect(switchBack.success).toBe(true);
      expect(modelManager.getActiveProviderId()).toBe('ollama');
    });

    it('rejects switching to unregistered provider', () => {
      const res = modelManager.setActiveProvider('cloud_anthropic');
      expect(res.success).toBe(false);
      expect(res.error).toContain('is not registered');
      expect(modelManager.getActiveProviderId()).toBe('ollama');
    });

    it('sets and retrieves active model across providers', () => {
      const res = modelManager.setActiveModel('llama3.2:3b');
      expect(res.success).toBe(true);
      expect(modelManager.getActiveModel()).toBe('llama3.2:3b');

      const ollamaConfig = modelManager.getOllamaEngine().getConfig();
      expect(ollamaConfig.selectedModel).toBe('llama3.2:3b');

      const emptyRes = modelManager.setActiveModel('   ');
      expect(emptyRes.success).toBe(false);
    });

    it('discovers models from provider listModels()', async () => {
      vi.spyOn(global, 'fetch').mockImplementation(async (url: any) => {
        const urlStr = String(url);
        if (urlStr.includes('11434')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              models: [
                { name: 'qwen3.5:4b', model: 'qwen3.5:4b', size: 2800000000 },
                { name: 'deepseek-r1:8b', model: 'deepseek-r1:8b', size: 4900000000 },
              ],
            }),
          } as any;
        }
        return { ok: false, status: 500 } as any;
      });

      const models = await modelManager.discoverModels('ollama');
      expect(models.length).toBe(2);
      expect(models[0].name).toBe('qwen3.5:4b');
      expect(models[0].capabilities).toContain('text');
      expect(models[0].capabilities).toContain('vision');
      expect(models[1].name).toBe('deepseek-r1:8b');
      expect(models[1].capabilities).toContain('reasoning');
    });

    it('discovers models from local OpenAI-compatible endpoint', async () => {
      vi.spyOn(global, 'fetch').mockImplementation(async (url: any) => {
        const urlStr = String(url);
        if (urlStr.includes('/v1/models')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              object: 'list',
              data: [
                { id: 'meta-llama/Llama-3-8B-Instruct', created: 123456 },
                { id: 'Qwen/Qwen2.5-Coder-7B-Instruct', created: 123457 },
              ],
            }),
          } as any;
        }
        return { ok: false, status: 404 } as any;
      });

      const models = await modelManager.discoverModels('local_openai');
      expect(models.length).toBe(2);
      expect(models[0].name).toBe('meta-llama/Llama-3-8B-Instruct');
      expect(models[1].name).toBe('Qwen/Qwen2.5-Coder-7B-Instruct');
      expect(models[1].capabilities).toContain('tool_calling');
    });
  });

  describe('3. Health Checks, Loopback SSRF & Timeouts', () => {
    it('returns healthy status on successful Ollama ping', async () => {
      vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ version: '0.5.4' }),
      } as any);

      const health = await modelManager.checkHealth('ollama');
      expect(health.ok).toBe(true);
      expect(health.version).toBe('0.5.4');
    });

    it('returns structured error when health check fails or throws', async () => {
      vi.spyOn(global, 'fetch').mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:11434'));

      const health = await modelManager.checkHealth('ollama');
      expect(health.ok).toBe(false);
      expect(health.error).toContain('ECONNREFUSED');
    });

    it('enforces loopback SSRF validation on custom endpoint health checks', () => {
      const badEndpoint = 'http://192.168.1.100:8000/v1';
      const valRes = validateLocalLoopbackEndpoint(badEndpoint);
      expect(valRes.valid).toBe(false);
      expect(valRes.error).toContain('Only loopback hosts');

      const validEndpoint = 'http://127.0.0.1:1234/v1';
      const okRes = validateLocalLoopbackEndpoint(validEndpoint);
      expect(okRes.valid).toBe(true);
      expect(okRes.value).toBe('http://127.0.0.1:1234/v1');

      const okLocalhost = validateLocalLoopbackEndpoint('http://localhost:5000');
      expect(okLocalhost.valid).toBe(true);
      expect(okLocalhost.value).toBe('http://localhost:5000');
    });

    it('rejects credentials, query strings, and non-http protocols in local loopback validation', () => {
      expect(validateLocalLoopbackEndpoint('https://localhost:8000').valid).toBe(false);
      expect(validateLocalLoopbackEndpoint('http://admin:secret@localhost:8000').valid).toBe(false);
      expect(validateLocalLoopbackEndpoint('http://localhost:8000?api_key=bad').valid).toBe(false);
      expect(validateLocalLoopbackEndpoint('http://localhost:99999').valid).toBe(false);
    });
  });

  describe('4. Streaming Generation, SSE Parsing & Think-Tag Sanitization', () => {
    it('streams NDJSON chunks from OllamaEngine and strips <think> blocks in standard channels', async () => {
      const engine = modelManager.getOllamaEngine();

      const lines = [
        JSON.stringify({ model: 'qwen3.5:4b', message: { content: '<think>Reasoning step</think>Final' }, done: false }) + '\n',
        JSON.stringify({ model: 'qwen3.5:4b', message: { content: ' answer.' }, done: true }) + '\n',
      ];
      let lineIdx = 0;

      const mockBody = {
        getReader: () => ({
          read: async () => {
            if (lineIdx < lines.length) {
              return { done: false, value: new TextEncoder().encode(lines[lineIdx++]) };
            }
            return { done: true, value: undefined };
          },
        }),
      };

      vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        body: mockBody,
      } as any);

      const receivedChunks: string[] = [];
      const res = await engine.streamChat(
        {
          requestId: 'test-req-1',
          messages: [{ role: 'user', content: 'What is 2+2?' }],
        },
        (chunk) => {
          if (chunk.content) receivedChunks.push(chunk.content);
        }
      );

      expect(res.started).toBe(true);
      // Wait for async stream reader loop
      await new Promise((r) => setTimeout(r, 60));
      expect(receivedChunks.join('')).toBe('Final answer.');
    });

    it('streams SSE chunks from OpenAICompatibleEngine and handles data: [DONE]', async () => {
      const engine = modelManager.getEngine('local_openai') as OpenAICompatibleEngine;

      const sseChunks = [
        'data: {"choices":[{"delta":{"content":"<think>Internal thought</think>Hello"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":" world!"}}]}\n\n',
        'data: [DONE]\n\n',
      ];
      let chunkIdx = 0;

      const mockBody = {
        getReader: () => ({
          read: async () => {
            if (chunkIdx < sseChunks.length) {
              return { done: false, value: new TextEncoder().encode(sseChunks[chunkIdx++]) };
            }
            return { done: true, value: undefined };
          },
        }),
      };

      vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        body: mockBody,
      } as any);

      const collected: string[] = [];
      let streamDone = false;

      const res = await engine.streamChat(
        {
          requestId: 'openai-stream-1',
          messages: [{ role: 'user', content: 'Hi' }],
        },
        (chunk) => {
          if (chunk.content) collected.push(chunk.content);
          if (chunk.done) streamDone = true;
        }
      );

      expect(res.started).toBe(true);
      // Wait for async reader loop
      await new Promise((r) => setTimeout(r, 60));
      expect(streamDone).toBe(true);
      expect(collected.join('')).toBe('Hello world!');
    });

    it('generates non-streaming responses via generate() contract', async () => {
      const engine = modelManager.getEngine('local_openai') as OpenAICompatibleEngine;

      vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: async () => ({
          id: 'chatcmpl-123',
          choices: [
            {
              message: {
                role: 'assistant',
                content: 'Non-streaming response from local model.',
              },
              finish_reason: 'stop',
            },
          ],
          usage: {
            prompt_tokens: 10,
            completion_tokens: 8,
            total_tokens: 18,
          },
        }),
      } as any);

      const result = await engine.generate({
        requestId: 'gen-test-1',
        messages: [{ role: 'user', content: 'Hello' }],
      });

      expect(result.text).toBe('Non-streaming response from local model.');
      expect(result.evalCount).toBe(8);
    });
  });

  describe('5. Stream Abort, Inactivity Timeout & Cancellation', () => {
    it('aborts active stream on engine.abort(requestId)', async () => {
      const engine = modelManager.getEngine('local_openai') as OpenAICompatibleEngine;

      let aborted = false;
      const mockBody = {
        getReader: () => ({
          read: () => {
            return new Promise((resolve) => {
              if (aborted) {
                resolve({ done: true, value: undefined });
              }
            });
          },
        }),
      };

      vi.spyOn(global, 'fetch').mockImplementation(async (_url: any, opts: any) => {
        opts.signal.addEventListener('abort', () => {
          aborted = true;
        });
        return {
          ok: true,
          body: mockBody,
        } as any;
      });

      const res = await engine.streamChat(
        {
          requestId: 'abort-test-req',
          messages: [{ role: 'user', content: 'Long request' }],
        },
        () => {}
      );

      expect(res.started).toBe(true);
      expect(engine.getActiveRequestCount()).toBe(1);

      engine.abort('abort-test-req');

      expect(aborted).toBe(true);
      expect(engine.getActiveRequestCount()).toBe(0);
    });

    it('ModelManager.abortAll() cancels across all registered engines', async () => {
      const ollama = modelManager.getOllamaEngine();
      const openAi = modelManager.getEngine('local_openai') as OpenAICompatibleEngine;

      let abortedOllama = false;
      let abortedOpenAi = false;

      const mockBodyOllama = {
        getReader: () => ({
          read: () => new Promise((resolve) => {
            if (abortedOllama) resolve({ done: true, value: undefined });
          }),
        }),
      };

      const mockBodyOpenAi = {
        getReader: () => ({
          read: () => new Promise((resolve) => {
            if (abortedOpenAi) resolve({ done: true, value: undefined });
          }),
        }),
      };

      vi.spyOn(global, 'fetch').mockImplementation(async (url: any, opts: any) => {
        const urlStr = String(url);
        if (urlStr.includes('11434')) {
          opts.signal.addEventListener('abort', () => {
            abortedOllama = true;
          });
          return { ok: true, body: mockBodyOllama } as any;
        }
        opts.signal.addEventListener('abort', () => {
          abortedOpenAi = true;
        });
        return { ok: true, body: mockBodyOpenAi } as any;
      });

      await ollama.streamChat(
        { requestId: 'all-ollama', messages: [{ role: 'user', content: '1' }] },
        () => {}
      );
      await openAi.streamChat(
        { requestId: 'all-openai', messages: [{ role: 'user', content: '2' }] },
        () => {}
      );

      expect(modelManager.getActiveRequestCount()).toBe(2);

      modelManager.abortAll();

      expect(modelManager.getActiveRequestCount()).toBe(0);
      expect(abortedOllama).toBe(true);
      expect(abortedOpenAi).toBe(true);
    });
  });

  describe('6. Error Handling & Malformed Provider Responses', () => {
    it('handles HTTP error status codes (e.g. 500) gracefully without crashing', async () => {
      const engine = modelManager.getEngine('local_openai') as OpenAICompatibleEngine;

      vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        json: async () => ({ error: { message: 'CUDA out of memory' } }),
      } as any);

      const res = await engine.streamChat(
        {
          requestId: 'err-500',
          messages: [{ role: 'user', content: 'Hi' }],
        },
        () => {}
      );

      expect(res.started).toBe(false);
      expect(res.error).toContain('CUDA out of memory');
    });

    it('handles null or missing response body gracefully', async () => {
      const engine = modelManager.getEngine('local_openai') as OpenAICompatibleEngine;

      vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        body: null,
      } as any);

      const res = await engine.streamChat(
        {
          requestId: 'no-body',
          messages: [{ role: 'user', content: 'Hi' }],
        },
        () => {}
      );

      expect(res.started).toBe(false);
      expect(res.error).toContain('Response body is empty');
    });

    it('tolerates malformed non-JSON lines in SSE streams', async () => {
      const engine = modelManager.getEngine('local_openai') as OpenAICompatibleEngine;

      const lines = [
        'data: {this is broken json}\n\n',
        'data: {"choices":[{"delta":{"content":"Valid chunk"}}]}\n\n',
        'data: [DONE]\n\n',
      ];
      let idx = 0;

      const mockBody = {
        getReader: () => ({
          read: async () => {
            if (idx < lines.length) {
              return { done: false, value: new TextEncoder().encode(lines[idx++]) };
            }
            return { done: true, value: undefined };
          },
        }),
      };

      vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        body: mockBody,
      } as any);

      const received: string[] = [];
      const res = await engine.streamChat(
        {
          requestId: 'corrupt-sse',
          messages: [{ role: 'user', content: 'Test' }],
        },
        (chunk) => {
          if (chunk.content) received.push(chunk.content);
        }
      );

      expect(res.started).toBe(true);
      await new Promise((r) => setTimeout(r, 60));
      expect(received).toEqual(['Valid chunk']);
    });
  });

  describe('7. Capability Registry & Heuristic Routing', () => {
    it('infers model capability profiles accurately', () => {
      const reg = CapabilityRegistry.getInstance();

      const qwen = reg.resolveCapabilities('qwen3.5:4b');
      expect(qwen.supportsVision).toBe(true);
      expect(qwen.supportsReasoning).toBe(true);
      expect(qwen.supportsTools).toBe(true);
      expect(qwen.capabilities).toContain('text');

      const deepseek = reg.resolveCapabilities('deepseek-r1:14b');
      expect(deepseek.supportsReasoning).toBe(true);
      expect(deepseek.supportsVision).toBe(false);

      const llava = reg.resolveCapabilities('llava:7b');
      expect(llava.supportsVision).toBe(true);

      const llama = reg.resolveCapabilities('llama3.1:8b');
      expect(llama.supportsTools).toBe(true);
      expect(llama.supportsVision).toBe(false);
    });

    it('selects best model based on requested capability', () => {
      const reg = CapabilityRegistry.getInstance();
      const available = ['mistral:7b', 'llava:13b', 'deepseek-r1:8b', 'llama3.1:8b'];

      const visionModel = reg.selectBestModel(available, 'vision', 'mistral:7b');
      expect(visionModel).toBe('llava:13b');

      const reasoningModel = reg.selectBestModel(available, 'reasoning', 'mistral:7b');
      expect(reasoningModel).toBe('deepseek-r1:8b');

      const toolModel = reg.selectBestModel(available, 'tool_calling', 'llama3.1:8b');
      expect(toolModel).toBe('llama3.1:8b');
    });

    it('exposes capability retrieval through ModelManager', () => {
      const caps = modelManager.getModelCapabilities('qwen3.5:4b');
      expect(caps.capabilities).toContain('vision');
      expect(caps.capabilities).toContain('reasoning');
      expect(caps.capabilities).toContain('tool_calling');
    });
  });

  describe('8. Backward Compatibility & Subclass Invariants', () => {
    it('ensures OllamaService is an instance of OllamaEngine with intact public API', () => {
      const legacyService = new OllamaService();
      expect(legacyService).toBeInstanceOf(OllamaEngine);

      expect(typeof legacyService.chatStream).toBe('function');
      expect(typeof legacyService.abortChat).toBe('function');
      expect(typeof legacyService.generateVoiceSummary).toBe('function');
      expect(typeof legacyService.abortSummary).toBe('function');
      expect(typeof legacyService.checkConnection).toBe('function');
      expect(typeof legacyService.getModels).toBe('function');
      expect(typeof legacyService.getConfig).toBe('function');
      expect(typeof legacyService.saveConfig).toBe('function');
      expect(typeof legacyService.abortAll).toBe('function');
    });

    it('preserves existing IPC validators for provider, model and capability', () => {
      expect(validateProviderId('ollama').valid).toBe(true);
      expect(validateProviderId('local_openai').valid).toBe(true);
      expect(validateProviderId('invalid provider!').valid).toBe(false);
      expect(validateProviderId('').valid).toBe(false);

      expect(validateModelName('qwen3.5:4b').valid).toBe(true);
      expect(validateModelName('meta-llama/Llama-3-8B-Instruct').valid).toBe(true);
      expect(validateModelName('').valid).toBe(false);

      expect(validateCapability('text').valid).toBe(true);
      expect(validateCapability('vision').valid).toBe(true);
      expect(validateCapability('reasoning').valid).toBe(true);
      expect(validateCapability('tool_calling').valid).toBe(true);
      expect(validateCapability('unsupported_cap').valid).toBe(false);
    });
  });
});

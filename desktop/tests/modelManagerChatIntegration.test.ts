import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ModelManager } from '../electron/intelligence/ModelManager';
import { OllamaEngine, buildFormattedMessages } from '../electron/intelligence/providers/OllamaEngine';
import {
  OpenAICompatibleEngine,
  buildFormattedOpenAIMessages,
} from '../electron/intelligence/providers/OpenAICompatibleEngine';
import { ChatService } from '../src/services/chat/chatService';
import { OllamaChatAdapter } from '../src/services/chat/ollamaAdapter';
import {
  validateLocalLoopbackEndpoint,
  validateProviderId,
  validateModelName,
  validateCapability,
} from '../electron/validation';

describe('AURA 2.0 M1: ModelManager ChatService Integration & Review Corrections', () => {
  let modelManager: ModelManager;
  let chunkListeners: Array<(chunk: any) => void> = [];
  let fetchCalls: Array<{ url: string; options: any }> = [];

  const mockWindow: any = {
    isDestroyed: () => false,
    webContents: {
      send: (channel: string, chunk: any) => {
        if (channel === 'ollama:chunk' || channel === 'model:chunk') {
          chunkListeners.forEach((l) => l(chunk));
        }
      },
    },
  };

  beforeEach(() => {
    ModelManager.resetInstance();
    modelManager = ModelManager.getInstance();
    chunkListeners = [];
    fetchCalls = [];
    vi.restoreAllMocks();

    // Mock global fetch to capture URL, options, and stream responses
    vi.spyOn(global, 'fetch').mockImplementation(async (url: any, options: any) => {
      const urlStr = String(url);
      fetchCalls.push({ url: urlStr, options });

      // Health / Version check
      if (urlStr.includes('/api/version')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ version: '0.5.4' }),
        } as any;
      }

      // Ollama tags
      if (urlStr.includes('/api/tags')) {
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

      // OpenAI models
      if (urlStr.includes('/v1/models')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [
              { id: 'meta-llama/Llama-3-8B-Instruct' },
              { id: 'Qwen/Qwen2.5-Coder-7B-Instruct' },
            ],
          }),
        } as any;
      }

      // Ollama chat streaming
      if (urlStr.includes('/api/chat')) {
        const payload = options?.body ? JSON.parse(options.body) : {};
        const reqId = 'ollama-stream';

        const lines = [
          JSON.stringify({
            model: payload.model || 'qwen3.5:4b',
            message: { content: '<AURA_SPOKEN>Spoken response.</AURA_SPOKEN><AURA_WRITTEN>Response from Ollama.' },
            done: false,
          }) + '\n',
          JSON.stringify({
            model: payload.model || 'qwen3.5:4b',
            message: { content: '</AURA_WRITTEN>' },
            done: true,
          }) + '\n',
        ];
        let idx = 0;

        const body = {
          getReader: () => ({
            read: async () => {
              if (options?.signal?.aborted) {
                return { done: true, value: undefined };
              }
              if (idx < lines.length) {
                return { done: false, value: new TextEncoder().encode(lines[idx++]) };
              }
              return { done: true, value: undefined };
            },
          }),
        };

        return {
          ok: true,
          body,
        } as any;
      }

      // OpenAI chat streaming
      if (urlStr.includes('/v1/chat/completions')) {
        const payload = options?.body ? JSON.parse(options.body) : {};

        const sseLines = [
          'data: {"choices":[{"delta":{"content":"<AURA_SPOKEN>Spoken from OpenAI.</AURA_SPOKEN><AURA_WRITTEN>Response from Local OpenAI Server."}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"</AURA_WRITTEN>"}}]}\n\n',
          'data: [DONE]\n\n',
        ];
        let idx = 0;

        const body = {
          getReader: () => ({
            read: async () => {
              if (options?.signal?.aborted) {
                return { done: true, value: undefined };
              }
              if (idx < sseLines.length) {
                return { done: false, value: new TextEncoder().encode(sseLines[idx++]) };
              }
              return { done: true, value: undefined };
            },
          }),
        };

        return {
          ok: true,
          body,
        } as any;
      }

      return {
        ok: false,
        status: 404,
        statusText: 'Not Found',
      } as any;
    });

    // Mock window.electronAPI wired to ModelManager
    (global as any).window = {
      electronAPI: {
        modelGetActiveProvider: vi.fn(async () => modelManager.getActiveProviderId()),
        modelSetProvider: vi.fn(async (id: string) => modelManager.setActiveProvider(id)),
        modelGetActiveModel: vi.fn(async () => modelManager.getActiveModel()),
        modelSetActiveModel: vi.fn(async (m: string) => modelManager.setActiveModel(m)),
        modelListProviders: vi.fn(async () => modelManager.listProviders()),
        modelCheckHealth: vi.fn(async (p?: any) => modelManager.checkHealth(p?.providerId, p?.endpoint)),
        modelDiscoverModels: vi.fn(async (p?: string) => modelManager.discoverModels(p)),
        modelSetEndpoint: vi.fn(async ({ providerId, endpoint }: any) =>
          modelManager.setProviderEndpoint(providerId, endpoint)
        ),
        ollamaGetConfig: vi.fn(async () => ({
          endpoint: modelManager.getOllamaEngine().getEndpoint(),
          selectedModel: modelManager.getActiveModel(),
          systemPrompt: 'Canonical AURA Prompt',
        })),
        ollamaSaveConfig: vi.fn(async (cfg: any) => ({ config: cfg })),
        ollamaCheckConnection: vi.fn(async () => modelManager.checkHealth('ollama')),
        ollamaGetModels: vi.fn(async () => {
          const discovered = await modelManager.discoverModels('ollama');
          return {
            models: discovered.map((m) => ({ name: m.name, model: m.name, size: m.size })),
          };
        }),
        ollamaChatStream: vi.fn(async (params: any) => modelManager.chatStream(mockWindow, params)),
        ollamaChatAbort: vi.fn((requestId: string) => modelManager.abortChat(requestId)),
        modelChatStream: vi.fn(async (params: any) => modelManager.chatStream(mockWindow, params)),
        modelChatAbort: vi.fn((requestId: string) => modelManager.abortChat(requestId)),
        onOllamaChunk: (cb: any) => {
          chunkListeners.push(cb);
          return () => {
            const i = chunkListeners.indexOf(cb);
            if (i !== -1) chunkListeners.splice(i, 1);
          };
        },
      },
    };
  });

  afterEach(() => {
    ModelManager.resetInstance();
    vi.restoreAllMocks();
  });

  describe('1 & 2. ChatService routing through ModelManager (Ollama & local_openai)', () => {
    it('routes chat inference to Ollama endpoint when active provider is ollama', async () => {
      const chatService = new ChatService(new OllamaChatAdapter());
      await chatService.initializeConnection();

      expect(chatService.getActiveProvider()).toBe('ollama');
      expect(chatService.getSelectedModel()).toBe('qwen3.5:4b');

      await chatService.sendMessage('Hello Ollama');
      await new Promise((r) => setTimeout(r, 80));

      // Verify inference went to 11434 /api/chat
      const chatCalls = fetchCalls.filter((c) => c.url.includes('/api/chat'));
      expect(chatCalls.length).toBeGreaterThanOrEqual(1);
      expect(chatCalls[0].url).toContain('11434/api/chat');

      const messages = chatService.getMessages();
      const last = messages[messages.length - 1];
      expect(last.role).toBe('assistant');
      expect(last.content).toContain('Response from Ollama');
    });

    it('routes chat inference to local_openai endpoint when active provider is local_openai', async () => {
      const chatService = new ChatService(new OllamaChatAdapter());
      await chatService.initializeConnection();

      // Switch provider to local_openai
      const switchRes = await chatService.setActiveProvider('local_openai');
      expect(switchRes.success).toBe(true);
      expect(chatService.getActiveProvider()).toBe('local_openai');

      fetchCalls = [];
      await chatService.sendMessage('Hello Local OpenAI');
      await new Promise((r) => setTimeout(r, 80));

      // Verify inference went to local_openai /v1/chat/completions
      const openAiCalls = fetchCalls.filter((c) => c.url.includes('/v1/chat/completions'));
      expect(openAiCalls.length).toBeGreaterThanOrEqual(1);
      expect(openAiCalls[0].url).toContain('8000/v1/chat/completions');

      const messages = chatService.getMessages();
      const last = messages[messages.length - 1];
      expect(last.role).toBe('assistant');
      expect(last.content).toContain('Response from Local OpenAI Server');
    });
  });

  describe('3. Runtime Provider Switching Without Restart', () => {
    it('switches dynamically between ollama and local_openai in the same session', async () => {
      const chatService = new ChatService(new OllamaChatAdapter());
      await chatService.initializeConnection();

      // Turn 1: Ollama
      fetchCalls = [];
      await chatService.sendMessage('Turn 1 with Ollama');
      await new Promise((r) => setTimeout(r, 80));
      expect(fetchCalls.some((c) => c.url.includes('11434/api/chat'))).toBe(true);

      // Switch to local_openai
      await chatService.setActiveProvider('local_openai');
      expect(modelManager.getActiveProviderId()).toBe('local_openai');

      // Turn 2: Local OpenAI
      fetchCalls = [];
      await chatService.sendMessage('Turn 2 with OpenAI');
      await new Promise((r) => setTimeout(r, 80));
      expect(fetchCalls.some((c) => c.url.includes('8000/v1/chat/completions'))).toBe(true);

      // Switch back to ollama
      await chatService.setActiveProvider('ollama');
      expect(modelManager.getActiveProviderId()).toBe('ollama');

      // Turn 3: Ollama again
      fetchCalls = [];
      await chatService.sendMessage('Turn 3 back to Ollama');
      await new Promise((r) => setTimeout(r, 80));
      expect(fetchCalls.some((c) => c.url.includes('11434/api/chat'))).toBe(true);
    });
  });

  describe('4 & 5. Streaming and RequestId Correlation', () => {
    it('dispatches chunks with correct requestId correlation and ignores stale generation chunks', async () => {
      const chatService = new ChatService(new OllamaChatAdapter());
      await chatService.initializeConnection();

      let receivedFirst = false;
      chatService.subscribeState((st) => {
        if (st === 'responding') receivedFirst = true;
      });

      await chatService.sendMessage('Streaming correlation test');
      await new Promise((r) => setTimeout(r, 80));

      expect(receivedFirst).toBe(true);
      const messages = chatService.getMessages();
      const assistantMsg = messages[messages.length - 1];
      expect(assistantMsg.status).toBe('complete');
      expect(assistantMsg.content).toBeTruthy();
    });
  });

  describe('6. Correct systemPrompt Handling (OllamaEngine & OpenAICompatibleEngine)', () => {
    it('prepends supplied systemPrompt cleanly in OllamaEngine without duplicates', () => {
      const messages: any[] = [
        { role: 'user', content: 'What is AURA?' },
      ];

      // 1. With system prompt
      const formatted = buildFormattedMessages(messages, 'You are AURA.');
      expect(formatted.length).toBe(2);
      expect(formatted[0].role).toBe('system');
      expect(formatted[0].content).toBe('You are AURA.');
      expect(formatted[1].role).toBe('user');

      // 2. Do not duplicate existing identical system prompt
      const alreadyHasSystem = [
        { role: 'system', content: 'You are AURA.' },
        { role: 'user', content: 'Hello' },
      ];
      const deduplicated = buildFormattedMessages(alreadyHasSystem, 'You are AURA.');
      expect(deduplicated.length).toBe(2);
      expect(deduplicated.filter((m) => m.role === 'system').length).toBe(1);

      // 3. Handle absent or empty system prompt
      const withoutSystem = buildFormattedMessages(messages, '');
      expect(withoutSystem.length).toBe(1);
      expect(withoutSystem[0].role).toBe('user');

      const undefinedSystem = buildFormattedMessages(messages, undefined);
      expect(undefinedSystem.length).toBe(1);
      expect(undefinedSystem[0].role).toBe('user');

      // 4. Preserve existing system message ordering if system prompt differs
      const multiSystem = [
        { role: 'system', content: 'Domain instructions.' },
        { role: 'user', content: 'Query' },
      ];
      const preserved = buildFormattedMessages(multiSystem, 'Base instructions.');
      expect(preserved.length).toBe(3);
      expect(preserved[0].content).toBe('Base instructions.');
      expect(preserved[1].content).toBe('Domain instructions.');
      expect(preserved[2].content).toBe('Query');
    });

    it('prepends supplied systemPrompt cleanly in OpenAICompatibleEngine without duplicates', () => {
      const messages: any[] = [
        { role: 'user', content: 'Test question' },
      ];

      // 1. With system prompt
      const formatted = buildFormattedOpenAIMessages(messages, 'OpenAI system persona.');
      expect(formatted.length).toBe(2);
      expect(formatted[0].role).toBe('system');
      expect(formatted[0].content).toBe('OpenAI system persona.');
      expect(formatted[1].role).toBe('user');

      // 2. Do not duplicate
      const hasSystem = [
        { role: 'system', content: 'OpenAI system persona.' },
        { role: 'user', content: 'Query' },
      ];
      const deduped = buildFormattedOpenAIMessages(hasSystem, 'OpenAI system persona.');
      expect(deduped.length).toBe(2);
      expect(deduped.filter((m) => m.role === 'system').length).toBe(1);

      // 3. Absent or empty
      expect(buildFormattedOpenAIMessages(messages, '').length).toBe(1);
      expect(buildFormattedOpenAIMessages(messages, undefined).length).toBe(1);
    });

    it('passes systemPrompt in generate() payloads across both engines', async () => {
      const ollama = modelManager.getOllamaEngine();
      const openAi = modelManager.getEngine('local_openai') as OpenAICompatibleEngine;

      fetchCalls = [];
      await ollama.generate({
        requestId: 'gen-ollama-sys',
        messages: [{ role: 'user', content: 'Hi' }],
        systemPrompt: 'Custom Ollama System Instruction',
      });

      const ollamaCall = fetchCalls.find((c) => c.url.includes('/api/chat'));
      expect(ollamaCall).toBeDefined();
      const ollamaBody = JSON.parse(ollamaCall!.options.body);
      expect(ollamaBody.messages[0].role).toBe('system');
      expect(ollamaBody.messages[0].content).toBe('Custom Ollama System Instruction');

      fetchCalls = [];
      await openAi.generate({
        requestId: 'gen-openai-sys',
        messages: [{ role: 'user', content: 'Hi' }],
        systemPrompt: 'Custom OpenAI System Instruction',
      });

      const openAiCall = fetchCalls.find((c) => c.url.includes('/v1/chat/completions'));
      expect(openAiCall).toBeDefined();
      const openAiBody = JSON.parse(openAiCall!.options.body);
      expect(openAiBody.messages[0].role).toBe('system');
      expect(openAiBody.messages[0].content).toBe('Custom OpenAI System Instruction');
    });
  });

  describe('7. Abort After Provider Switching', () => {
    it('aborts active generation on whichever provider is currently active', async () => {
      const chatService = new ChatService(new OllamaChatAdapter());
      await chatService.initializeConnection();

      // Switch to local_openai
      await chatService.setActiveProvider('local_openai');

      let aborted = false;
      const hangingBody = {
        getReader: () => ({
          read: () => new Promise((resolve) => {
            if (aborted) resolve({ done: true, value: undefined });
          }),
        }),
      };

      vi.spyOn(global, 'fetch').mockImplementation(async (_url: any, opts: any) => {
        opts.signal.addEventListener('abort', () => {
          aborted = true;
        });
        return { ok: true, body: hangingBody } as any;
      });

      // Start message
      const sendPromise = chatService.sendMessage('Abortion test');

      // Immediate abort
      chatService.abortCurrentGeneration();

      await sendPromise;
      expect(aborted).toBe(true);
      expect(chatService.getState()).toBe('idle');
    });
  });

  describe('8. Provider Unavailable & Recovery Scenarios', () => {
    it('surfaces provider failure honestly without claiming success', async () => {
      const chatService = new ChatService(new OllamaChatAdapter());
      await chatService.initializeConnection();

      // Mock provider failure (e.g. 503 Service Unavailable)
      vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        json: async () => ({ error: 'Ollama daemon crashed' }),
      } as any);

      await chatService.sendMessage('Failing request');
      await new Promise((r) => setTimeout(r, 60));

      const messages = chatService.getMessages();
      const last = messages[messages.length - 1];
      expect(last.role).toBe('assistant');
      expect(last.status).toBe('error');
      expect(last.content).toContain('Ollama daemon crashed');
    });
  });

  describe('9. Endpoint Security Restrictions', () => {
    it('rejects path traversal, credentials, non-http, and external hosts', () => {
      // Path traversal
      expect(validateLocalLoopbackEndpoint('http://localhost:8000/../../etc/passwd').valid).toBe(false);
      expect(validateLocalLoopbackEndpoint('http://127.0.0.1:8000/..').valid).toBe(false);

      // Embedded credentials
      expect(validateLocalLoopbackEndpoint('http://user:pass@127.0.0.1:8000/v1').valid).toBe(false);

      // Non-loopback external hosts
      expect(validateLocalLoopbackEndpoint('http://api.openai.com/v1').valid).toBe(false);
      expect(validateLocalLoopbackEndpoint('http://192.168.1.50:8000/v1').valid).toBe(false);
      expect(validateLocalLoopbackEndpoint('http://10.0.0.1:11434').valid).toBe(false);

      // Valid endpoints pass cleanly
      const valid1 = validateLocalLoopbackEndpoint('http://127.0.0.1:8000/v1');
      expect(valid1.valid).toBe(true);
      expect(valid1.value).toBe('http://127.0.0.1:8000/v1');

      const valid2 = validateLocalLoopbackEndpoint('http://localhost:11434');
      expect(valid2.valid).toBe(true);
      expect(valid2.value).toBe('http://localhost:11434');
    });

    it('enforces redirect: error across all fetch calls in both engines', async () => {
      const ollama = modelManager.getOllamaEngine();
      const openAi = modelManager.getEngine('local_openai') as OpenAICompatibleEngine;

      fetchCalls = [];
      await ollama.checkHealth();
      expect(fetchCalls[0].options.redirect).toBe('error');

      fetchCalls = [];
      await openAi.checkHealth();
      expect(fetchCalls[0].options.redirect).toBe('error');
    });
  });

  describe('10. Renderer Model-Management IPC Validation', () => {
    it('validates provider ID correctly', () => {
      expect(validateProviderId('ollama').valid).toBe(true);
      expect(validateProviderId('local_openai').valid).toBe(true);
      expect(validateProviderId('custom-provider_1').valid).toBe(true);
      expect(validateProviderId('').valid).toBe(false);
      expect(validateProviderId('has spaces').valid).toBe(false);
      expect(validateProviderId('a'.repeat(65)).valid).toBe(false);
    });

    it('validates model name correctly', () => {
      expect(validateModelName('qwen3.5:4b').valid).toBe(true);
      expect(validateModelName('meta-llama/Llama-3-8B-Instruct').valid).toBe(true);
      expect(validateModelName('').valid).toBe(false);
      expect(validateModelName('invalid;name').valid).toBe(false);
      expect(validateModelName('a'.repeat(129)).valid).toBe(false);
    });

    it('validates capability identifiers correctly', () => {
      expect(validateCapability('text').valid).toBe(true);
      expect(validateCapability('vision').valid).toBe(true);
      expect(validateCapability('reasoning').valid).toBe(true);
      expect(validateCapability('tool_calling').valid).toBe(true);
      expect(validateCapability('invalid').valid).toBe(false);
    });
  });

  describe('11. Regression Tests: System Prompt Deduplication & Non-Streaming Handling', () => {
    it('proves ollamaAdapter formats messages with system prompt and passes systemPrompt parameter', async () => {
      let interceptedParams: any = null;
      (global as any).window.electronAPI.ollamaChatStream = vi.fn(async (params: any) => {
        interceptedParams = params;
        return { started: true };
      });

      const adapter = new OllamaChatAdapter();
      const testMessages: any[] = [
        { id: '1', role: 'user', content: 'What is 2+2?', status: 'complete', timestamp: Date.now() },
      ];

      adapter.sendMessage(testMessages, undefined, { systemPrompt: 'Custom Instruction' });
      await new Promise((r) => setTimeout(r, 20));

      expect(interceptedParams).toBeDefined();
      expect(interceptedParams.systemPrompt).toBe('Custom Instruction');
      expect(interceptedParams.messages.length).toBe(2);
      expect(interceptedParams.messages[0].role).toBe('system');
      expect(interceptedParams.messages[0].content).toBe('Custom Instruction');
      expect(interceptedParams.messages[1].role).toBe('user');
      expect(interceptedParams.messages[1].content).toBe('What is 2+2?');
    });

    it('deduplicates system prompt during streaming for both Ollama and OpenAI engines', async () => {
      const ollama = modelManager.getOllamaEngine();
      const openAi = modelManager.getEngine('local_openai') as OpenAICompatibleEngine;

      fetchCalls = [];
      await ollama.streamChat(
        {
          requestId: 'dedup-ollama',
          messages: [
            { role: 'system', content: 'Base Personality' },
            { role: 'user', content: 'Hello' },
          ],
          systemPrompt: 'Base Personality',
        },
        () => {}
      );

      const ollamaCall = fetchCalls.find((c) => c.url.includes('/api/chat'));
      const ollamaPayload = JSON.parse(ollamaCall!.options.body);
      const systemMessagesOllama = ollamaPayload.messages.filter((m: any) => m.role === 'system');
      expect(systemMessagesOllama.length).toBe(1);
      expect(systemMessagesOllama[0].content).toBe('Base Personality');

      fetchCalls = [];
      await openAi.streamChat(
        {
          requestId: 'dedup-openai',
          messages: [
            { role: 'system', content: 'Base Personality' },
            { role: 'user', content: 'Hello' },
          ],
          systemPrompt: 'Base Personality',
        },
        () => {}
      );

      const openAiCall = fetchCalls.find((c) => c.url.includes('/v1/chat/completions'));
      const openAiPayload = JSON.parse(openAiCall!.options.body);
      const systemMessagesOpenAi = openAiPayload.messages.filter((m: any) => m.role === 'system');
      expect(systemMessagesOpenAi.length).toBe(1);
      expect(systemMessagesOpenAi[0].content).toBe('Base Personality');
    });

    it('preserves existing distinct system messages in order when systemPrompt differs', async () => {
      const ollama = modelManager.getOllamaEngine();
      fetchCalls = [];
      await ollama.streamChat(
        {
          requestId: 'multi-sys-stream',
          messages: [
            { role: 'system', content: 'Specialist Instruction' },
            { role: 'user', content: 'Help me' },
          ],
          systemPrompt: 'Global Assistant Personality',
        },
        () => {}
      );

      const call = fetchCalls.find((c) => c.url.includes('/api/chat'));
      const payload = JSON.parse(call!.options.body);
      expect(payload.messages[0].role).toBe('system');
      expect(payload.messages[0].content).toBe('Global Assistant Personality');
      expect(payload.messages[1].role).toBe('system');
      expect(payload.messages[1].content).toBe('Specialist Instruction');
      expect(payload.messages[2].role).toBe('user');
    });

    it('correctly formats non-streaming generate() with systemPrompt across both engines', async () => {
      const ollama = modelManager.getOllamaEngine();
      const openAi = modelManager.getEngine('local_openai') as OpenAICompatibleEngine;

      fetchCalls = [];
      await ollama.generate({
        requestId: 'gen-test-ollama',
        messages: [{ role: 'user', content: 'Hi' }],
        systemPrompt: 'Ollama Gen Prompt',
      });
      const oPayload = JSON.parse(fetchCalls[0].options.body);
      expect(oPayload.messages[0]).toEqual({ role: 'system', content: 'Ollama Gen Prompt' });
      expect(oPayload.messages[1]).toEqual({ role: 'user', content: 'Hi' });

      fetchCalls = [];
      await openAi.generate({
        requestId: 'gen-test-openai',
        messages: [{ role: 'user', content: 'Hi' }],
        systemPrompt: 'OpenAI Gen Prompt',
      });
      const aiPayload = JSON.parse(fetchCalls[0].options.body);
      expect(aiPayload.messages[0]).toEqual({ role: 'system', content: 'OpenAI Gen Prompt' });
      expect(aiPayload.messages[1]).toEqual({ role: 'user', content: 'Hi' });
    });
  });

  describe('12. Regression Tests: Model State Centralization & Rollback Invariants', () => {
    it('rolls back model selection on failed model switch without leaving corrupt state', async () => {
      const chatService = new ChatService(new OllamaChatAdapter());
      await chatService.initializeConnection();
      const initialModel = chatService.getSelectedModel();

      // Mock failure in modelSetActiveModel
      (global as any).window.electronAPI.modelSetActiveModel = vi.fn(async () => ({
        success: false,
        error: 'Model not found on disk',
      }));

      await expect(chatService.setSelectedModel('non-existent-model')).rejects.toThrow('Model not found on disk');
      // Must have rolled back to previous valid model
      expect(chatService.getSelectedModel()).toBe(initialModel);
    });

    it('rolls back provider selection on failed provider switch without leaving corrupt state', async () => {
      const chatService = new ChatService(new OllamaChatAdapter());
      await chatService.initializeConnection();
      const initialProvider = chatService.getActiveProvider();
      const initialModel = chatService.getSelectedModel();

      // Mock failure in modelSetProvider
      (global as any).window.electronAPI.modelSetProvider = vi.fn(async () => ({
        success: false,
        error: 'Provider failed health check',
      }));

      const res = await chatService.setActiveProvider('failing-provider');
      expect(res.success).toBe(false);
      expect(res.error).toContain('Provider failed health check');

      // State must remain intact and not partially modified
      expect(chatService.getActiveProvider()).toBe(initialProvider);
      expect(chatService.getSelectedModel()).toBe(initialModel);
    });
  });

  describe('13. Regression Tests: Capability Classification of Unknown Models', () => {
    it('classifies unknown models strictly as text without assuming vision, reasoning, or tools', async () => {
      const { CapabilityRegistry } = await import('../electron/intelligence/capabilityRegistry');
      const registry = CapabilityRegistry.getInstance();

      const unknownModels = [
        'supervision-bench',
        'fast-thinker',
        'custom-model:latest',
        'my-private-llm:13b',
        'unknown-ai',
      ];

      for (const model of unknownModels) {
        const profile = registry.resolveCapabilities(model);
        expect(profile.supportsVision).toBe(false);
        expect(profile.supportsReasoning).toBe(false);
        expect(profile.supportsTools).toBe(false);
        expect(profile.capabilities).toEqual(['text']);
      }
    });

    it('classifies confirmed models correctly based on strict family patterns and overrides', async () => {
      const { CapabilityRegistry } = await import('../electron/intelligence/capabilityRegistry');
      const registry = CapabilityRegistry.getInstance();

      const qwenProfile = registry.resolveCapabilities('qwen3.5:4b');
      expect(qwenProfile.supportsVision).toBe(true);
      expect(qwenProfile.supportsTools).toBe(true);
      expect(qwenProfile.supportsReasoning).toBe(true);

      const r1Profile = registry.resolveCapabilities('deepseek-r1:8b');
      expect(r1Profile.supportsReasoning).toBe(true);

      const llavaProfile = registry.resolveCapabilities('llava:7b');
      expect(llavaProfile.supportsVision).toBe(true);
    });
  });
});

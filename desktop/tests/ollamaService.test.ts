import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { OllamaChatAdapter, AURA_SYSTEM_PROMPT } from '../src/services/chat/ollamaAdapter';
import { ChatService } from '../src/services/chat/chatService';
import { Message } from '../src/services/chat/types';
import type { OllamaChunk } from '../src/services/ollama/types';

describe('OllamaChatAdapter & ChatService Integration', () => {
  let mockChunkListener: ((chunk: OllamaChunk) => void) | null = null;
  let mockStreamCalls: any[] = [];
  let mockAbortCalls: string[] = [];

  beforeEach(() => {
    mockChunkListener = null;
    mockStreamCalls = [];
    mockAbortCalls = [];

    // Mock window.electronAPI
    (global as any).window = (global as any).window || {};
    (global as any).window.electronAPI = {
      ollamaGetConfig: vi.fn().mockResolvedValue({
        endpoint: 'http://127.0.0.1:11434',
        selectedModel: 'qwen3.5:4b',
        systemPrompt: AURA_SYSTEM_PROMPT,
      }),
      ollamaSaveConfig: vi.fn().mockResolvedValue({
        endpoint: 'http://127.0.0.1:11434',
        selectedModel: 'qwen3.5:4b',
      }),
      ollamaCheckConnection: vi.fn().mockResolvedValue({
        ok: true,
        version: '0.40.13',
      }),
      ollamaGetModels: vi.fn().mockResolvedValue({
        models: [
          {
            name: 'qwen3.5:4b',
            model: 'qwen3.5:4b',
            size: 3300000000,
            details: { parameter_size: '4.2B', quantization_level: 'Q4_K_M' },
          },
        ],
      }),
      ollamaChatStream: vi.fn().mockImplementation((params) => {
        mockStreamCalls.push(params);
        return Promise.resolve({ started: true });
      }),
      ollamaChatAbort: vi.fn().mockImplementation((requestId: string) => {
        mockAbortCalls.push(requestId);
      }),
      onOllamaChunk: vi.fn().mockImplementation((callback) => {
        mockChunkListener = callback;
        return () => {
          mockChunkListener = null;
        };
      }),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('formats multi-turn conversation with system prompt and user/assistant messages', async () => {
    const adapter = new OllamaChatAdapter();
    const messages: Message[] = [
      { id: '1', role: 'user', content: 'What is AURA?', timestamp: Date.now(), status: 'complete' },
      { id: '2', role: 'assistant', content: 'I am AURA.', timestamp: Date.now(), status: 'complete' },
      { id: '3', role: 'user', content: 'What model do you use?', timestamp: Date.now(), status: 'complete' },
    ];

    const promise = adapter.sendMessage(messages);

    expect(mockStreamCalls.length).toBe(1);
    const sentMessages = mockStreamCalls[0].messages;

    expect(sentMessages[0].role).toBe('system');
    expect(sentMessages[0].content).toContain('You are NOVA (Neural Orchestration and Virtual Assistant)');
    expect(sentMessages[1].role).toBe('user');
    expect(sentMessages[1].content).toBe('What is AURA?');
    expect(sentMessages[2].role).toBe('assistant');
    expect(sentMessages[2].content).toBe('I am AURA.');
    expect(sentMessages[3].role).toBe('user');
    expect(sentMessages[3].content).toBe('What model do you use?');

    // Simulate completion chunk
    const reqId = mockStreamCalls[0].requestId;
    mockChunkListener!({
      requestId: reqId,
      content: 'I use qwen3.5:4b.',
      done: true,
    });

    const result = await promise;
    expect(result).toBe('I use qwen3.5:4b.');
  });

  it('accumulates streamed chunks progressively', async () => {
    const adapter = new OllamaChatAdapter();
    const chunksReceived: string[] = [];

    const promise = adapter.sendMessage(
      [{ id: '1', role: 'user', content: 'Hello', timestamp: Date.now(), status: 'complete' }],
      (chunk) => chunksReceived.push(chunk)
    );

    const reqId = mockStreamCalls[0].requestId;

    mockChunkListener!({ requestId: reqId, content: 'Hello', done: false });
    mockChunkListener!({ requestId: reqId, content: ' world', done: false });
    mockChunkListener!({ requestId: reqId, content: '!', done: true });

    const finalResult = await promise;
    expect(finalResult).toBe('Hello world!');
    expect(chunksReceived).toEqual(['Hello', 'Hello world', 'Hello world!']);
  });

  it('aborts active request when requested', async () => {
    const adapter = new OllamaChatAdapter();
    const abortController = new AbortController();

    const promise = adapter.sendMessage(
      [{ id: '1', role: 'user', content: 'Cancel me', timestamp: Date.now(), status: 'complete' }],
      undefined,
      { abortSignal: abortController.signal }
    );

    const reqId = mockStreamCalls[0].requestId;
    expect(adapter.getActiveRequestId()).toBe(reqId);

    // Trigger abort
    abortController.abort();

    expect(mockAbortCalls).toContain(reqId);
    await promise;
    expect(adapter.getActiveRequestId()).toBeNull();
  });

  it('handles stream errors gracefully', async () => {
    const adapter = new OllamaChatAdapter();

    const promise = adapter.sendMessage([
      { id: '1', role: 'user', content: 'Fail', timestamp: Date.now(), status: 'complete' },
    ]);

    const reqId = mockStreamCalls[0].requestId;
    mockChunkListener!({
      requestId: reqId,
      content: '',
      done: true,
      error: 'Ollama service offline',
    });

    await expect(promise).rejects.toThrow('Ollama service offline');
    expect(adapter.getActiveRequestId()).toBeNull();
  });

  it('ChatService manages lifecycle and switches backend status to CONNECTED', async () => {
    const service = new ChatService();
    await service.initializeConnection();

    expect(service.getBackendStatus()).toBe('CONNECTED');
    expect(service.getSelectedModel()).toBe('qwen3.5:4b');
    expect(service.getOllamaVersion()).toBe('0.40.13');

    const models = service.getAvailableModels();
    expect(models.length).toBe(1);
    expect(models[0].name).toBe('qwen3.5:4b');
  });
});

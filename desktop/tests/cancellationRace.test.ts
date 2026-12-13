import { describe, it, expect, vi } from 'vitest';
import { ChatService } from '../src/services/chat/chatService';
import { ChatAdapter, Message } from '../src/services/chat/types';

describe('Cancellation Race Conditions', () => {
  it('aborts immediately after sending and does not overwrite message when promise resolves', async () => {
    let resolveAdapterPromise: (val: string) => void;
    const adapterPromise = new Promise<string>((resolve) => {
      resolveAdapterPromise = resolve;
    });

    const testAdapter: ChatAdapter = {
      name: 'Controllable Adapter',
      isMock: true,
      description: 'Test adapter with manual resolution',
      sendMessage: vi.fn().mockImplementation(() => adapterPromise),
      abort: vi.fn(),
    };

    const service = new ChatService(testAdapter);

    // Send message (starts thinking)
    const sendPromise = service.sendMessage('Immediate cancel test');
    expect(service.getState()).toBe('thinking');

    // Abort immediately before any chunk arrives
    service.abortCurrentGeneration();

    expect(service.getState()).toBe('idle');
    expect(testAdapter.abort).toHaveBeenCalled();

    // Verify assistant message is finalized with operator stopped text
    let msgs = service.getMessages();
    const asstMsg = msgs[msgs.length - 1];
    expect(asstMsg.role).toBe('assistant');
    expect(asstMsg.status).toBe('complete');
    expect(asstMsg.content).toBe('[Response generation stopped by operator]');

    // Now resolve the underlying adapter promise with delayed response
    resolveAdapterPromise!('Late arriving full response that should NOT overwrite');
    await sendPromise;

    // Verify the message was NOT overwritten
    msgs = service.getMessages();
    const finalizedMsg = msgs[msgs.length - 1];
    expect(finalizedMsg.content).toBe('[Response generation stopped by operator]');
    expect(finalizedMsg.content).not.toContain('Late arriving');
    expect(finalizedMsg.content).not.toContain('[No content returned from model]');
  });

  it('preserves partially streamed content when cancelled mid-stream without overwriting', async () => {
    let chunkCallback: ((chunk: string) => void) | undefined;
    let resolveAdapterPromise: (val: string) => void;
    const adapterPromise = new Promise<string>((resolve) => {
      resolveAdapterPromise = resolve;
    });

    const testAdapter: ChatAdapter = {
      name: 'Streaming Adapter',
      isMock: true,
      description: 'Test streaming adapter',
      sendMessage: vi.fn().mockImplementation((_msgs, onChunk) => {
        chunkCallback = onChunk;
        return adapterPromise;
      }),
      abort: vi.fn(),
    };

    const service = new ChatService(testAdapter);
    const sendPromise = service.sendMessage('Stream test');

    // Deliver partial chunks
    chunkCallback?.('Partial answer part 1. ');
    expect(service.getState()).toBe('responding');

    chunkCallback?.('Partial answer part 1. Part 2.');

    // User clicks Stop
    service.abortCurrentGeneration();

    expect(service.getState()).toBe('idle');
    expect(testAdapter.abort).toHaveBeenCalled();

    // Verify message has partial content preserved
    let msgs = service.getMessages();
    expect(msgs[msgs.length - 1].content).toBe('Partial answer part 1. Part 2.');
    expect(msgs[msgs.length - 1].status).toBe('complete');

    // Simulate late chunk arriving after abort
    chunkCallback?.('Stale chunk 3');

    // Simulate promise resolving with full answer
    resolveAdapterPromise!('Full answer that was completely generated in background');
    await sendPromise;

    // Message must remain the exact partial content at time of cancellation
    msgs = service.getMessages();
    expect(msgs[msgs.length - 1].content).toBe('Partial answer part 1. Part 2.');
    expect(msgs[msgs.length - 1].content).not.toContain('Stale chunk 3');
    expect(msgs[msgs.length - 1].content).not.toContain('Full answer');
  });

  it('allows user to send a new message immediately after cancellation', async () => {
    let adapter1Resolve: (val: string) => void;
    let adapter2Chunk: ((chunk: string) => void) | undefined;

    const testAdapter: ChatAdapter = {
      name: 'Sequential Adapter',
      isMock: true,
      description: 'Adapter supporting sequential messages',
      sendMessage: vi.fn()
        .mockImplementationOnce(() => new Promise((resolve) => { adapter1Resolve = resolve; }))
        .mockImplementationOnce((_msgs, onChunk) => {
          adapter2Chunk = onChunk;
          return Promise.resolve('Response to second message');
        }),
      abort: vi.fn(),
    };

    const service = new ChatService(testAdapter);

    // 1. Send first message and cancel
    service.sendMessage('First message');
    service.abortCurrentGeneration();
    expect(service.getState()).toBe('idle');

    // 2. Immediately send second message
    const secondSendPromise = service.sendMessage('Second message');
    expect(service.getState()).toBe('thinking');

    // Deliver chunk for second message
    adapter2Chunk?.('Hello from message 2');
    expect(service.getState()).toBe('responding');

    // Resolve first message in background
    adapter1Resolve!('Delayed response 1');

    await secondSendPromise;
    expect(service.getState()).toBe('idle');

    const msgs = service.getMessages();
    expect(msgs.length).toBe(5); // welcome, user1, asst1 (aborted), user2, asst2 (complete)
    expect(msgs[1].content).toBe('First message');
    expect(msgs[2].content).toBe('[Response generation stopped by operator]');
    expect(msgs[3].content).toBe('Second message');
    expect(msgs[4].content).toBe('Response to second message');
  });
});

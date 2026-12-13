import { describe, it, expect, vi } from 'vitest';
import { ChatService } from '../src/services/chat/chatService';
import { ChatAdapter, Message, AssistantState } from '../src/services/chat/types';

describe('ChatService', () => {
  it('should initialize with welcome message and idle state', () => {
    const service = new ChatService();
    const messages = service.getMessages();
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0].role).toBe('assistant');
    expect(service.getState()).toBe('idle');
  });

  it('should handle message flow and state transitions (idle -> thinking -> responding -> idle)', async () => {
    const observedStates: AssistantState[] = [];

    // Custom test adapter to observe streaming state transitions
    const testAdapter: ChatAdapter = {
      name: 'Test Adapter',
      isMock: true,
      description: 'Test streaming adapter',
      async sendMessage(messages: Message[], onChunk?: (chunk: string) => void): Promise<string> {
        // Thinking phase before first chunk
        await new Promise((r) => setTimeout(r, 10));
        if (onChunk) {
          onChunk('Chunk 1 ');
          onChunk('Chunk 2');
        }
        return 'Chunk 1 Chunk 2';
      },
    };

    const service = new ChatService(testAdapter);
    service.subscribeState((state) => observedStates.push(state));

    await service.sendMessage('Hello assistant');

    // Messages should include user message and completed assistant message
    const messages = service.getMessages();
    expect(messages.length).toBe(3); // welcome, user, assistant
    expect(messages[1].role).toBe('user');
    expect(messages[1].content).toBe('Hello assistant');
    expect(messages[2].role).toBe('assistant');
    expect(messages[2].content).toBe('Chunk 1 Chunk 2');
    expect(messages[2].status).toBe('complete');

    // Verify expected sequence of state transitions
    expect(observedStates).toEqual(['thinking', 'responding', 'idle']);
    expect(service.getState()).toBe('idle');
  });

  it('should handle adapter errors gracefully and reset state to idle', async () => {
    const failingAdapter: ChatAdapter = {
      name: 'Failing Adapter',
      isMock: true,
      description: 'Adapter that throws',
      async sendMessage(): Promise<string> {
        throw new Error('Connection refused');
      },
    };

    const service = new ChatService(failingAdapter);
    await service.sendMessage('Trigger error');

    const messages = service.getMessages();
    const lastMessage = messages[messages.length - 1];

    expect(lastMessage.role).toBe('assistant');
    expect(lastMessage.status).toBe('error');
    expect(lastMessage.content).toContain('Connection refused');
    expect(service.getState()).toBe('idle');
  });
});

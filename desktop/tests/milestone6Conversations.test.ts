import { describe, it, expect, beforeEach } from 'vitest';
import { ConversationManager } from '../src/services/chat/conversationManager';
import type { Message } from '../src/services/chat/types';

describe('Milestone 6: Conversation Archive & Session Management', () => {
  let mgr: ConversationManager;

  beforeEach(() => {
    mgr = ConversationManager.getInstance();
  });

  it('creates and switches conversations cleanly', () => {
    const conv1 = mgr.createNewConversation('First Test Session');
    expect(conv1.id).toBeDefined();
    expect(conv1.title).toBe('First Test Session');
    expect(mgr.getCurrentConversationId()).toBe(conv1.id);

    const conv2 = mgr.createNewConversation('Second Test Session');
    expect(mgr.getCurrentConversationId()).toBe(conv2.id);

    mgr.switchConversation(conv1.id);
    expect(mgr.getCurrentConversationId()).toBe(conv1.id);
  });

  it('updates conversation messages and auto-titles from first prompt', () => {
    const conv = mgr.createNewConversation('New Conversation');
    const dummyMessages: Message[] = [
      {
        id: 'msg-1',
        role: 'user',
        content: 'Design an autonomous agent system for Windows',
        timestamp: Date.now(),
        status: 'complete',
      },
    ];

    mgr.updateConversationMessages(
      dummyMessages,
      'qwen3.5:4b',
      'Design an autonomous agent system for Windows'
    );

    const updated = mgr.getCurrentConversation();
    expect(updated?.messages.length).toBe(1);
    expect(updated?.title).toBe('Design an autonomous agent system');
  });

  it('renames and deletes conversations safely', () => {
    const conv = mgr.createNewConversation('Session to Delete');
    expect(mgr.renameConversation(conv.id, 'Renamed Session')).toBe(true);
    expect(mgr.getCurrentConversation()?.title).toBe('Renamed Session');

    expect(mgr.deleteConversation(conv.id)).toBe(true);
    expect(mgr.getConversations().some((c) => c.id === conv.id)).toBe(false);
  });
});

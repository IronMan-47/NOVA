import { Message } from './types';

export interface ConversationRecord {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
  selectedModel: string;
}

const STORAGE_KEY = 'aura_conversations_v1';
const CURRENT_ID_KEY = 'aura_current_conv_id_v1';

export class ConversationManager {
  private static instance: ConversationManager;
  private conversations: ConversationRecord[] = [];
  private currentId: string = '';
  private listeners: Set<() => void> = new Set();

  private constructor() {
    this.loadFromStorage();
  }

  public static getInstance(): ConversationManager {
    if (!ConversationManager.instance) {
      ConversationManager.instance = new ConversationManager();
    }
    return ConversationManager.instance;
  }

  private loadFromStorage(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          this.conversations = JSON.parse(raw);
        }
        const activeId = window.localStorage.getItem(CURRENT_ID_KEY);
        if (activeId && this.conversations.some((c) => c.id === activeId)) {
          this.currentId = activeId;
        }
      }
    } catch (err) {
      console.warn('Failed to load conversations from storage:', err);
      this.conversations = [];
    }

    if (this.conversations.length === 0) {
      this.createNewConversation('Initial Session');
    } else if (!this.currentId && this.conversations.length > 0) {
      this.currentId = this.conversations[0].id;
    }
  }

  private saveToStorage(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.conversations));
        window.localStorage.setItem(CURRENT_ID_KEY, this.currentId);
      }
    } catch (err) {
      console.warn('Failed to persist conversations to storage:', err);
    }
    this.notify();
  }

  public getConversations(): ConversationRecord[] {
    return [...this.conversations].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  public getCurrentConversation(): ConversationRecord | null {
    return this.conversations.find((c) => c.id === this.currentId) || null;
  }

  public getCurrentConversationId(): string {
    return this.currentId;
  }

  public createNewConversation(title?: string): ConversationRecord {
    const id = `conv-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const newRecord: ConversationRecord = {
      id,
      title: title || 'New Conversation',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
      selectedModel: 'qwen3.5:4b',
    };
    this.conversations.unshift(newRecord);
    this.currentId = id;
    this.saveToStorage();
    return newRecord;
  }

  public switchConversation(id: string): ConversationRecord | null {
    const found = this.conversations.find((c) => c.id === id);
    if (found) {
      this.currentId = id;
      this.saveToStorage();
      return found;
    }
    return null;
  }

  public updateConversationMessages(
    messages: Message[],
    model?: string,
    autoTitlePrompt?: string
  ): void {
    this.updateConversationMessagesFor(this.currentId, messages, model, autoTitlePrompt);
  }

  /**
   * Updates messages for a specific conversationId even if the user has switched away
   * to another conversation while an orchestration or generation request was in flight.
   */
  public updateConversationMessagesFor(
    conversationId: string,
    messages: Message[],
    model?: string,
    autoTitlePrompt?: string
  ): void {
    const conv = this.conversations.find((c) => c.id === conversationId);
    if (!conv) return;

    conv.messages = [...messages];
    conv.updatedAt = Date.now();
    if (model) conv.selectedModel = model;

    // Auto title if still using generic default
    if (autoTitlePrompt && (conv.title === 'New Conversation' || conv.title === 'Initial Session')) {
      const clean = autoTitlePrompt.replace(/[^\w\s]/gi, '').trim();
      const words = clean.split(/\s+/).slice(0, 5).join(' ');
      conv.title = words.length > 36 ? words.slice(0, 36) + '...' : words || 'Conversation';
    }

    this.saveToStorage();
  }

  /**
   * Atomically updates a single message inside a target conversation by ID.
   */
  public replaceMessageInConversation(
    conversationId: string,
    messageId: string,
    updater: (existing: Message) => Message,
    model?: string
  ): boolean {
    const conv = this.conversations.find((c) => c.id === conversationId);
    if (!conv) return false;

    const idx = conv.messages.findIndex((m) => m.id === messageId);
    if (idx === -1) return false;

    const nextMessages = [...conv.messages];
    nextMessages[idx] = updater(nextMessages[idx]);
    conv.messages = nextMessages;
    conv.updatedAt = Date.now();
    if (model) conv.selectedModel = model;

    this.saveToStorage();
    return true;
  }

  public renameConversation(id: string, newTitle: string): boolean {
    const conv = this.conversations.find((c) => c.id === id);
    if (!conv || !newTitle.trim()) return false;
    conv.title = newTitle.trim().slice(0, 60);
    conv.updatedAt = Date.now();
    this.saveToStorage();
    return true;
  }

  public deleteConversation(id: string): boolean {
    const index = this.conversations.findIndex((c) => c.id === id);
    if (index === -1) return false;

    this.conversations.splice(index, 1);

    if (this.currentId === id) {
      if (this.conversations.length > 0) {
        this.currentId = this.conversations[0].id;
      } else {
        this.createNewConversation();
      }
    }

    this.saveToStorage();
    return true;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn());
  }
}

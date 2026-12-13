import { ChatAdapter, Message } from './types';
import type { OllamaChatMessage, OllamaChunk } from '../ollama/types';
import {
  DEFAULT_AURA_PERSONALITY_PROMPT,
  AURA_OUTPUT_FORMAT_SECTION,
} from './novaPersonality';

export const AURA_SYSTEM_PROMPT = DEFAULT_AURA_PERSONALITY_PROMPT;

export class OllamaChatAdapter implements ChatAdapter {
  public readonly name = 'Ollama Local LLM';
  public readonly isMock = false;
  public readonly description = 'Local private streaming inference via native Ollama API';

  private activeRequestId: string | null = null;

  public getActiveRequestId(): string | null {
    return this.activeRequestId;
  }

  public abort(requestId?: string): void {
    const idToAbort = requestId || this.activeRequestId;
    if (idToAbort && typeof window !== 'undefined') {
      if (window.electronAPI?.modelChatAbort) {
        window.electronAPI.modelChatAbort(idToAbort);
      } else if (window.electronAPI?.ollamaChatAbort) {
        window.electronAPI.ollamaChatAbort(idToAbort);
      }
    }
    this.activeRequestId = null;
  }

  public async sendMessage(
    messages: Message[],
    onChunk?: (chunk: string) => void,
    options?: {
      requestId?: string;
      model?: string;
      abortSignal?: AbortSignal;
      systemPrompt?: string;
      captureId?: string;
    }
  ): Promise<string> {
    const requestId = options?.requestId || `req-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    this.activeRequestId = requestId;

    // Format conversation history for InferenceEngine
    const systemPrompt = options?.systemPrompt !== undefined ? options.systemPrompt : AURA_SYSTEM_PROMPT;

    // Filter and append conversation messages in strict role ordering with system context
    const formattedMessages: OllamaChatMessage[] = [
      { role: 'system', content: systemPrompt },
    ];
    messages.forEach((msg) => {
      // Exclude messages that were errored or empty
      if (msg.content.trim() && (msg.status === 'complete' || msg.role === 'user')) {
        formattedMessages.push({
          role: msg.role,
          content: msg.content.trim(),
        });
      }
    });

    // Check if running inside Electron with native IPC
    if (typeof window !== 'undefined' && window.electronAPI?.ollamaChatStream) {
      return new Promise<string>((resolve, reject) => {
        let accumulatedContent = '';
        let isDone = false;

        const cleanup = window.electronAPI!.onOllamaChunk((chunk: OllamaChunk) => {
          if (chunk.requestId !== requestId) return;

          if (chunk.error) {
            isDone = true;
            cleanup();
            this.activeRequestId = null;
            reject(new Error(chunk.error));
            return;
          }

          if (chunk.content) {
            accumulatedContent += chunk.content;
            if (onChunk) {
              onChunk(accumulatedContent);
            }
          }

          if (chunk.done) {
            isDone = true;
            cleanup();
            this.activeRequestId = null;
            resolve(accumulatedContent);
          }
        });

        // Setup external abort signal if provided
        if (options?.abortSignal) {
          options.abortSignal.addEventListener('abort', () => {
            if (!isDone) {
              this.abort(requestId);
              cleanup();
              resolve(accumulatedContent);
            }
          });
        }

        // Start stream in main process (with optional screen capture attachment and authoritative systemPrompt)
        window.electronAPI!.ollamaChatStream({
          requestId,
          messages: formattedMessages,
          model: options?.model,
          captureId: options?.captureId,
          systemPrompt,
        }).then((res) => {
          if (!res.started && res.error) {
            cleanup();
            this.activeRequestId = null;
            reject(new Error(res.error));
          }
        }).catch((err) => {
          cleanup();
          this.activeRequestId = null;
          reject(err);
        });
      });
    } else {
      // Browser fallback (if tested outside Electron)
      const endpoint = 'http://127.0.0.1:11434';
      const controller = new AbortController();

      if (options?.abortSignal) {
        options.abortSignal.addEventListener('abort', () => controller.abort());
      }

      const outbound = systemPrompt
        ? [{ role: 'system' as const, content: systemPrompt }, ...formattedMessages]
        : formattedMessages;

      const res = await fetch(`${endpoint}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: options?.model || 'qwen3.5:4b',
          messages: outbound,
          stream: true,
          think: false,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`Ollama connection error (HTTP ${res.status}: ${res.statusText})`);
      }

      if (!res.body) {
        throw new Error('Response body is empty.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let accumulated = '';
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const parsed = JSON.parse(line.trim());
            const text = parsed.message?.content || '';
            if (text) {
              accumulated += text;
              if (onChunk) onChunk(accumulated);
            }
          } catch {}
        }
      }

      this.activeRequestId = null;
      return accumulated;
    }
  }
}

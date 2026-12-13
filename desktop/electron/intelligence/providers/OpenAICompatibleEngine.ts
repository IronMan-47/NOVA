import type {
  InferenceEngine,
  ModelDescriptor,
  InferenceParams,
  InferenceChunk,
  InferenceResult,
  EngineHealth,
} from '../types';
import { validateLocalLoopbackEndpoint } from '../../validation';
import type { ScreenCaptureService } from '../../screenCaptureService';
import { CapabilityRegistry } from '../capabilityRegistry';
import {
  validateInferenceRequestCapabilitiesAndImages,
  validateCaptureBuffer,
  detectImageFormat,
  MAX_IMAGES_PER_MESSAGE,
} from '../imageValidation';

export const INACTIVITY_TIMEOUT_MS = 45000;

export interface OpenAICompatibleConfig {
  endpoint: string;
  selectedModel: string;
  apiKey?: string;
}

/**
 * Formats OpenAI conversation messages and prepends the system prompt if provided.
 * Preserves message ordering, avoids duplicate system messages, and handles
 * absent or empty systemPrompt cleanly.
 */
export function buildFormattedOpenAIMessages(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string; images?: string[] }>,
  systemPrompt?: string
): Array<{ role: string; content: any }> {
  const result: Array<{ role: string; content: any }> = [];
  const cleanSystem = typeof systemPrompt === 'string' ? systemPrompt.trim() : '';

  if (cleanSystem) {
    const hasExactSystem = messages.some(
      (m) => m.role === 'system' && typeof m.content === 'string' && m.content.trim() === cleanSystem
    );
    if (!hasExactSystem) {
      result.push({ role: 'system', content: cleanSystem });
    }
  }

  for (const m of messages) {
    if (m.role === 'system' && cleanSystem && typeof m.content === 'string' && m.content.trim() === cleanSystem) {
      if (!result.some((r) => r.role === 'system' && r.content === cleanSystem)) {
        result.push({ role: 'system', content: cleanSystem });
      }
      continue;
    }
    if (Array.isArray(m.images) && m.images.length > 0 && m.role === 'user') {
      const parts: any[] = [];
      if (m.content && m.content.trim()) {
        parts.push({ type: 'text', text: m.content });
      }
      for (const img of m.images) {
        let url = img;
        if (!img.startsWith('data:image/')) {
          const fmt = detectImageFormat(Buffer.from(img.trim(), 'base64')) || 'jpeg';
          url = `data:image/${fmt};base64,${img.trim()}`;
        }
        parts.push({ type: 'image_url', image_url: { url } });
      }
      result.push({ role: m.role, content: parts });
    } else {
      result.push({ role: m.role, content: m.content });
    }
  }

  return result;
}

export class OpenAICompatibleEngine implements InferenceEngine {
  public readonly providerId = 'local_openai';
  public readonly name = 'Local OpenAI-Compatible Server';
  public readonly defaultEndpoint = 'http://127.0.0.1:8000/v1';

  private endpoint = 'http://127.0.0.1:8000/v1';
  private selectedModel = 'default';
  private apiKey = 'not-needed';
  private activeControllers: Map<string, AbortController> = new Map();
  private screenCaptureService: ScreenCaptureService | null = null;

  constructor(screenCaptureService?: ScreenCaptureService, initialEndpoint?: string) {
    if (screenCaptureService) {
      this.screenCaptureService = screenCaptureService;
    }
    if (initialEndpoint) {
      this.setEndpoint(initialEndpoint);
    }
  }

  public setScreenCaptureService(service: ScreenCaptureService): void {
    this.screenCaptureService = service;
  }

  public getEndpoint(): string {
    return this.endpoint;
  }

  public setEndpoint(endpoint: string): { ok: boolean; error?: string } {
    const valRes = validateLocalLoopbackEndpoint(endpoint, this.name);
    if (!valRes.valid || !valRes.value) {
      return { ok: false, error: valRes.error || 'Invalid local loopback endpoint.' };
    }
    this.endpoint = valRes.value;
    return { ok: true };
  }

  public setSelectedModel(model: string): void {
    if (model && model.trim()) {
      this.selectedModel = model.trim();
    }
  }

  public getSelectedModel(): string {
    return this.selectedModel;
  }

  private normalizeUrl(pathSuffix: string, baseEndpoint?: string): string {
    const base = (baseEndpoint || this.endpoint).replace(/\/+$/, '');
    const cleanSuffix = pathSuffix.replace(/^\/+/, '');
    if (base.endsWith('/v1') && cleanSuffix.startsWith('v1/')) {
      return `${base}/${cleanSuffix.slice(3)}`;
    }
    return `${base}/${cleanSuffix}`;
  }

  public async checkHealth(customEndpoint?: string): Promise<EngineHealth> {
    const startMs = Date.now();
    const targetEndpoint = customEndpoint || this.endpoint;
    const valRes = validateLocalLoopbackEndpoint(targetEndpoint, this.name);
    if (!valRes.valid || !valRes.value) {
      return { ok: false, error: valRes.error || 'Invalid local loopback endpoint.' };
    }

    const endpoint = valRes.value;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);

    try {
      // First attempt: /models
      const modelsUrl = this.normalizeUrl('models', endpoint);
      const res = await fetch(modelsUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
        },
        signal: controller.signal,
        redirect: 'error',
      });
      clearTimeout(timer);

      if (res.ok) {
        return {
          ok: true,
          version: 'OpenAI-Compatible v1',
          latencyMs: Date.now() - startMs,
        };
      }

      return {
        ok: false,
        error: `HTTP ${res.status}: ${res.statusText}`,
        latencyMs: Date.now() - startMs,
      };
    } catch (err: any) {
      clearTimeout(timer);
      const isAbort = err?.name === 'AbortError';
      return {
        ok: false,
        error: isAbort
          ? 'Connection timed out. Is the local OpenAI-compatible server running?'
          : `Failed to connect: ${err?.message || err}`,
        latencyMs: Date.now() - startMs,
      };
    }
  }

  public async listModels(customEndpoint?: string): Promise<ModelDescriptor[]> {
    const targetEndpoint = customEndpoint || this.endpoint;
    const valRes = validateLocalLoopbackEndpoint(targetEndpoint, this.name);
    if (!valRes.valid || !valRes.value) {
      return [];
    }

    const endpoint = valRes.value;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);

    try {
      const modelsUrl = this.normalizeUrl('models', endpoint);
      const res = await fetch(modelsUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
        },
        signal: controller.signal,
        redirect: 'error',
      });
      clearTimeout(timer);

      if (!res.ok) {
        return [];
      }

      const data: any = await res.json();
      const rawList = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
      const registry = CapabilityRegistry.getInstance();

      return rawList.map((m: any) => {
        const id = m.id || m.name || 'unknown-model';
        const profile = registry.resolveCapabilities(id);

        return {
          id,
          name: id,
          providerId: this.providerId,
          capabilities: profile.capabilities,
          details: m,
        };
      });
    } catch {
      clearTimeout(timer);
      return [];
    }
  }

  public async streamChat(
    params: InferenceParams,
    onChunk: (chunk: InferenceChunk) => void
  ): Promise<{ started: boolean; error?: string }> {
    const { requestId, messages, captureId } = params;
    const model = params.model || this.selectedModel;

    const valRes = validateLocalLoopbackEndpoint(this.endpoint, this.name);
    if (!valRes.valid || !valRes.value) {
      return { started: false, error: valRes.error || 'Configured endpoint is invalid.' };
    }

    if (this.activeControllers.has(requestId)) {
      this.abort(requestId);
    }

    const chatUrl = this.normalizeUrl('chat/completions', valRes.value);

    const preflight = validateInferenceRequestCapabilitiesAndImages(
      { messages, captureId, model },
      model
    );
    if (!preflight.valid) {
      return { started: false, error: preflight.error };
    }

    // Format OpenAI messages preserving ordering and prepending systemPrompt cleanly
    const formattedMessages: any[] = buildFormattedOpenAIMessages(messages, params.systemPrompt);

    // Handle single-use screen capture attachment if present
    if (captureId) {
      const lastUserIdx = formattedMessages.map((m) => m.role).lastIndexOf('user');
      if (lastUserIdx !== -1 && Array.isArray(formattedMessages[lastUserIdx].content)) {
        const existingImgCount = formattedMessages[lastUserIdx].content.filter(
          (p: any) => p?.type === 'image_url'
        ).length;
        if (existingImgCount + 1 > MAX_IMAGES_PER_MESSAGE) {
          return {
            started: false,
            error: `Too many images in single message (max ${MAX_IMAGES_PER_MESSAGE} including capture attachment).`,
          };
        }
      }

      const previewCap = this.screenCaptureService?.getCapture(captureId);
      if (!previewCap) {
        return {
          started: false,
          error: 'Screen capture has expired, is invalid, or was already consumed.',
        };
      }
      const capCheck = validateCaptureBuffer(previewCap.buffer, preflight.totalImageBytes || 0);
      if (!capCheck.valid) {
        return { started: false, error: capCheck.error };
      }

      const capture = this.screenCaptureService?.consumeCapture(captureId);
      if (!capture) {
        return {
          started: false,
          error: 'Screen capture has expired, is invalid, or was already consumed.',
        };
      }

      if (lastUserIdx !== -1) {
        const existingContent = formattedMessages[lastUserIdx].content;
        formattedMessages[lastUserIdx] = {
          role: 'user',
          content: [
            { type: 'text', text: existingContent },
            {
              type: 'image_url',
              image_url: {
                url: `data:image/jpeg;base64,${capture.base64}`,
              },
            },
          ],
        };
      }
    }

    const controller = new AbortController();
    this.activeControllers.set(requestId, controller);

    try {
      const payload: any = {
        model,
        messages: formattedMessages,
        stream: true,
        temperature: params.temperature ?? 0.7,
      };

      if (params.maxTokens) {
        payload.max_tokens = params.maxTokens;
      }

      const res = await fetch(chatUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
        redirect: 'error',
      });

      if (!res.ok) {
        let errDetails = '';
        try {
          const errJson: any = await res.json();
          errDetails = errJson?.error?.message || errJson?.error || '';
        } catch {}
        throw new Error(errDetails || `OpenAI API error (HTTP ${res.status}: ${res.statusText})`);
      }

      if (!res.body) {
        throw new Error('Response body is empty.');
      }

      (async () => {
        let buffer = '';
        let inactivityTimer: NodeJS.Timeout | null = null;

        const resetInactivityTimer = () => {
          if (inactivityTimer) clearTimeout(inactivityTimer);
          inactivityTimer = setTimeout(() => {
            console.warn(`[OpenAICompatibleEngine] Request ${requestId} timed out due to stream inactivity.`);
            controller.abort('inactivity_timeout');
          }, INACTIVITY_TIMEOUT_MS);
        };

        resetInactivityTimer();

        const reader = res.body!.getReader();
        const decoder = new TextDecoder('utf-8');

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            resetInactivityTimer();

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || !trimmed.startsWith('data:')) continue;

              const dataStr = trimmed.slice(5).trim();
              if (dataStr === '[DONE]') {
                onChunk({
                  requestId,
                  model,
                  content: '',
                  done: true,
                });
                return;
              }

              try {
                const parsed = JSON.parse(dataStr);
                const choice = parsed.choices?.[0];
                let content = choice?.delta?.content || '';

                if (content.includes('<think>')) {
                  content = content.replace(/<think>[\s\S]*?<\/think>/g, '');
                  content = content.replace(/<think>[\s\S]*/g, '');
                }

                const finishReason = choice?.finish_reason;
                const isFinished = finishReason !== null && finishReason !== undefined;

                if (content || isFinished) {
                  onChunk({
                    requestId,
                    model: parsed.model || model,
                    content,
                    done: isFinished,
                    done_reason: finishReason,
                  });
                }
              } catch (parseErr) {
                console.warn('[OpenAICompatibleEngine] Skipping invalid SSE JSON line:', dataStr, parseErr);
              }
            }
          }

          onChunk({
            requestId,
            model,
            content: '',
            done: true,
          });
        } catch (streamErr: any) {
          if (inactivityTimer) clearTimeout(inactivityTimer);

          if (controller.signal.aborted) {
            const isTimeout = (controller.signal as any).reason === 'inactivity_timeout';
            onChunk({
              requestId,
              content: '',
              done: true,
              done_reason: isTimeout ? 'timeout' : 'aborted',
              error: isTimeout ? 'Stream connection timed out due to inactivity.' : undefined,
            });
          } else {
            onChunk({
              requestId,
              content: '',
              done: true,
              error: streamErr?.message || String(streamErr),
            });
          }
        } finally {
          if (inactivityTimer) clearTimeout(inactivityTimer);
          this.activeControllers.delete(requestId);
        }
      })();

      return { started: true };
    } catch (err: any) {
      this.activeControllers.delete(requestId);
      return { started: false, error: err?.message || String(err) };
    }
  }

  public async generate(params: InferenceParams): Promise<InferenceResult> {
    const valRes = validateLocalLoopbackEndpoint(this.endpoint, this.name);
    if (!valRes.valid || !valRes.value) {
      return { text: '', error: valRes.error || 'Invalid endpoint' };
    }

    const chatUrl = this.normalizeUrl('chat/completions', valRes.value);
    const model = params.model || this.selectedModel;
    const controller = new AbortController();
    this.activeControllers.set(params.requestId, controller);

    try {
      const preflight = validateInferenceRequestCapabilitiesAndImages(
        { messages: params.messages, captureId: params.captureId, model },
        model
      );
      if (!preflight.valid) {
        return { text: '', error: preflight.error };
      }

      const formatted = buildFormattedOpenAIMessages(params.messages, params.systemPrompt);
      const payload: any = {
        model,
        messages: formatted,
        stream: false,
        temperature: params.temperature ?? 0.7,
      };

      const res = await fetch(chatUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
        redirect: 'error',
      });

      if (!res.ok) {
        let errDetails = '';
        try {
          const errJson: any = await res.json();
          errDetails = errJson?.error?.message || errJson?.error || '';
        } catch {}
        throw new Error(errDetails || `OpenAI API error (HTTP ${res.status}: ${res.statusText})`);
      }

      const data: any = await res.json();
      let content = data?.choices?.[0]?.message?.content || '';
      content = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

      return {
        text: content,
        model: data?.model || model,
        evalCount: data?.usage?.completion_tokens,
      };
    } catch (err: any) {
      return {
        text: '',
        error: err.message || String(err),
      };
    } finally {
      this.activeControllers.delete(params.requestId);
    }
  }

  public abort(requestId: string): void {
    const controller = this.activeControllers.get(requestId);
    if (controller) {
      controller.abort();
      this.activeControllers.delete(requestId);
    }
  }

  public abortAll(): void {
    for (const [_, controller] of this.activeControllers.entries()) {
      controller.abort();
    }
    this.activeControllers.clear();
  }

  public getActiveRequestCount(): number {
    return this.activeControllers.size;
  }
}

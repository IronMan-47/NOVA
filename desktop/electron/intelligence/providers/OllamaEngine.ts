import { app, BrowserWindow } from 'electron';
import path from 'path';
import fs from 'fs';
import { execFile } from 'child_process';
import type { ModelPullProgressEvent } from '../../../src/types/onboarding';
import type {
  InferenceEngine,
  ModelDescriptor,
  InferenceParams,
  InferenceChunk,
  InferenceResult,
  EngineHealth,
} from '../types';
import type { OllamaConfig, OllamaModel, OllamaChatMessage } from '../../../src/services/ollama/types';
import { validateEndpoint, validateSaveConfig } from '../../validation';
import type { ScreenCaptureService } from '../../screenCaptureService';
import { CapabilityRegistry } from '../capabilityRegistry';
import { DEFAULT_AURA_PERSONALITY_PROMPT } from '../../../src/services/chat/novaPersonality';
import {
  validateInferenceMessagesAndImages,
  validateInferenceRequestCapabilitiesAndImages,
  validateCaptureBuffer,
  stripDataUriPrefix,
  MAX_IMAGES_PER_MESSAGE,
} from '../imageValidation';

function normalizeOllamaOutboundImages(messages: OllamaChatMessage[]): OllamaChatMessage[] {
  return messages.map((m) =>
    Array.isArray(m.images) && m.images.length > 0
      ? { ...m, images: m.images.map(stripDataUriPrefix) }
      : m
  );
}

export const DEFAULT_AURA_SYSTEM_PROMPT = DEFAULT_AURA_PERSONALITY_PROMPT;

export function validateInferenceImages(messages: OllamaChatMessage[]): { valid: boolean; error?: string } {
  return validateInferenceMessagesAndImages(messages);
}

/**
 * Formats conversation messages and prepends the system prompt if provided.
 * Preserves message ordering, avoids duplicate system messages, and handles
 * absent or empty systemPrompt cleanly.
 */
export function buildFormattedMessages(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string; images?: string[] }>,
  systemPrompt?: string
): OllamaChatMessage[] {
  const result: OllamaChatMessage[] = [];
  const cleanSystem = typeof systemPrompt === 'string' ? systemPrompt.trim() : '';

  if (cleanSystem) {
    const hasExactSystem = messages.some(
      (m) => m.role === 'system' && m.content.trim() === cleanSystem
    );
    if (!hasExactSystem) {
      result.push({ role: 'system', content: cleanSystem });
    }
  }

  for (const m of messages) {
    if (m.role === 'system' && cleanSystem && m.content.trim() === cleanSystem) {
      if (!result.some((r) => r.role === 'system' && r.content === cleanSystem)) {
        result.push({ role: 'system', content: cleanSystem });
      }
      continue;
    }
    result.push({
      role: m.role,
      content: m.content,
      images: m.images,
    });
  }

  return result;
}

export const VISION_SYSTEM_INSTRUCTION =
  'The user has explicitly shared a screenshot of their desktop. ' +
  'Analyse the visible interface carefully. Identify applications and readable information where possible. ' +
  'Answer only from visible evidence. If text or details are unclear, state that uncertainty. ' +
  'Do not invent track names, application identities or information that is not visible.';

export const VOICE_SUMMARY_SYSTEM_PROMPT =
  "You are preparing a short spoken version of an assistant's completed written answer.\n\n" +
  "Produce a natural, conversational summary for speech synthesis.\n\n" +
  "Requirements:\n\n" +
  "1. Aim for 40–50 words for substantive responses.\n" +
  "2. Preserve the most important information from the written answer.\n" +
  "3. Prefer simple spoken language.\n" +
  "4. Avoid unnecessary technical jargon.\n" +
  "5. Never invent facts or add claims that are absent from the original answer.\n" +
  "6. Do not reproduce the entire written response.\n" +
  "7. Do not include Markdown, headings, bullet symbols, code blocks, URLs or decorative formatting.\n" +
  "8. Write numbers and abbreviations naturally for speech.\n" +
  "9. Do not begin with unnecessary phrases such as 'Certainly' or 'Here is the summary'.\n" +
  "10. Do not mention that you are an AI summarizer.\n\n" +
  "When the written response contains a detailed explanation, conclude naturally with a short indication that the complete explanation is visible on the screen, such as:\n\n" +
  "'You can read the full explanation on your screen.'\n\n" +
  "The screen-reference sentence must be included within the 50-word limit.\n\n" +
  "For very short answers, do not add meaningless filler merely to reach 40 words. Accuracy and natural speech take priority.\n\n" +
  "Return only the spoken text. No explanation, word-count label or quotation marks.";

export const INACTIVITY_TIMEOUT_MS = 45000; // 45 seconds inactivity timeout

export class OllamaEngine implements InferenceEngine {
  public readonly providerId = 'ollama';
  public readonly name = 'Ollama Local LLM';
  public readonly defaultEndpoint = 'http://127.0.0.1:11434';

  private configPath: string;
  private config: OllamaConfig = {
    endpoint: 'http://127.0.0.1:11434',
    selectedModel: 'qwen3.5:4b',
    systemPrompt: DEFAULT_AURA_SYSTEM_PROMPT,
  };
  private activeControllers: Map<string, AbortController> = new Map();
  private activePullControllers: Map<string, AbortController> = new Map();
  private screenCaptureService: ScreenCaptureService | null = null;
  private activeSummaryController: AbortController | null = null;

  constructor(screenCaptureService?: ScreenCaptureService) {
    if (screenCaptureService) {
      this.screenCaptureService = screenCaptureService;
    }
    try {
      this.configPath = path.join(app.getPath('userData'), 'aura-ollama-config.json');
      this.loadConfig();
    } catch {
      this.configPath = '';
    }
  }

  public setScreenCaptureService(service: ScreenCaptureService): void {
    this.screenCaptureService = service;
  }

  public getEndpoint(): string {
    return this.config.endpoint;
  }

  public setEndpoint(endpoint: string): { ok: boolean; error?: string } {
    const valRes = validateEndpoint(endpoint);
    if (!valRes.valid || !valRes.value) {
      return { ok: false, error: valRes.error || 'Invalid loopback endpoint.' };
    }
    this.config.endpoint = valRes.value;
    this.persistConfig();
    return { ok: true };
  }

  private loadConfig(): void {
    if (!this.configPath || !fs.existsSync(this.configPath)) return;
    try {
      const data = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
      let validEndpoint = this.config.endpoint;
      if (data?.endpoint) {
        const epRes = validateEndpoint(data.endpoint);
        if (epRes.valid && epRes.value) {
          validEndpoint = epRes.value;
        }
      }

      this.config = {
        ...this.config,
        ...data,
        endpoint: validEndpoint,
      };
    } catch (err) {
      console.warn('[OllamaEngine] Could not read saved config:', err);
    }
  }

  private persistConfig(): void {
    if (this.configPath) {
      try {
        const dir = path.dirname(this.configPath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(this.configPath, JSON.stringify(this.config, null, 2), 'utf8');
      } catch (err) {
        console.warn('[OllamaEngine] Could not save config to disk:', err);
      }
    }
  }

  public saveConfig(updates: Partial<OllamaConfig>): { config: OllamaConfig; error?: string } {
    const valRes = validateSaveConfig(updates);
    if (!valRes.valid) {
      return { config: { ...this.config }, error: valRes.error };
    }

    this.config = {
      ...this.config,
      ...valRes.value,
    };
    this.persistConfig();
    return { config: { ...this.config } };
  }

  public getConfig(): OllamaConfig {
    return { ...this.config };
  }

  public async checkHealth(customEndpoint?: string): Promise<EngineHealth> {
    const startMs = Date.now();
    const targetEndpoint = customEndpoint || this.config.endpoint;
    const epVal = validateEndpoint(targetEndpoint);
    if (!epVal.valid || !epVal.value) {
      return { ok: false, error: epVal.error || 'Invalid loopback endpoint.' };
    }

    const endpoint = epVal.value;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);

    try {
      const res = await fetch(`${endpoint}/api/version`, {
        method: 'GET',
        signal: controller.signal,
        redirect: 'error',
      });
      clearTimeout(timer);

      if (!res.ok) {
        return { ok: false, error: `HTTP ${res.status}: ${res.statusText}`, latencyMs: Date.now() - startMs };
      }

      const data: any = await res.json();
      return { ok: true, version: data?.version || 'Unknown', latencyMs: Date.now() - startMs };
    } catch (err: any) {
      clearTimeout(timer);
      const isAbort = err?.name === 'AbortError';
      return {
        ok: false,
        error: isAbort
          ? 'Connection timed out. Is Ollama running on this port?'
          : `Failed to connect: ${err?.message || err}`,
        latencyMs: Date.now() - startMs,
      };
    }
  }

  public async checkConnection(customEndpoint?: string): Promise<{
    ok: boolean;
    version?: string;
    error?: string;
  }> {
    return await this.checkHealth(customEndpoint);
  }

  public async listModels(customEndpoint?: string): Promise<ModelDescriptor[]> {
    const targetEndpoint = customEndpoint || this.config.endpoint;
    const epVal = validateEndpoint(targetEndpoint);
    if (!epVal.valid || !epVal.value) {
      return [];
    }

    const endpoint = epVal.value;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);

    try {
      const res = await fetch(`${endpoint}/api/tags`, {
        method: 'GET',
        signal: controller.signal,
        redirect: 'error',
      });
      clearTimeout(timer);

      if (!res.ok) {
        return [];
      }

      const data: any = await res.json();
      const registry = CapabilityRegistry.getInstance();
      const rawModels = data?.models || [];

      return rawModels.map((m: any) => {
        const name = m.name || m.model;
        const profile = registry.resolveCapabilities(name, m.details);

        return {
          id: name,
          name,
          providerId: this.providerId,
          size: m.size,
          modifiedAt: m.modified_at,
          digest: m.digest,
          capabilities: profile.capabilities,
          parameterSize: m.details?.parameter_size,
          quantizationLevel: m.details?.quantization_level,
          family: m.details?.family,
          details: m.details,
        };
      });
    } catch (err: any) {
      clearTimeout(timer);
      return [];
    }
  }

  public async getModels(customEndpoint?: string): Promise<{
    models: OllamaModel[];
    error?: string;
  }> {
    const targetEndpoint = customEndpoint || this.config.endpoint;
    const epVal = validateEndpoint(targetEndpoint);
    if (!epVal.valid || !epVal.value) {
      return { models: [], error: epVal.error || 'Invalid loopback endpoint.' };
    }

    const endpoint = epVal.value;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);

    try {
      const res = await fetch(`${endpoint}/api/tags`, {
        method: 'GET',
        signal: controller.signal,
        redirect: 'error',
      });
      clearTimeout(timer);

      if (!res.ok) {
        return { models: [], error: `HTTP ${res.status}: ${res.statusText}` };
      }

      const data: any = await res.json();
      const models: OllamaModel[] = (data?.models || []).map((m: any) => ({
        name: m.name,
        model: m.model || m.name,
        modified_at: m.modified_at,
        size: m.size,
        digest: m.digest,
        details: m.details,
      }));

      return { models };
    } catch (err: any) {
      clearTimeout(timer);
      return { models: [], error: err?.message || String(err) };
    }
  }

  /**
   * Validates model capability, explicit images, and single-use captureId tokens,
   * returning ready-to-serialize Ollama messages without consuming capture tokens on rejection.
   */
  private prepareOutboundMessages(
    params: InferenceParams,
    model: string
  ): { ok: true; messages: OllamaChatMessage[] } | { ok: false; error: string } {
    const outboundMessages: OllamaChatMessage[] = buildFormattedMessages(
      params.messages,
      params.systemPrompt
    );

    const preflight = validateInferenceRequestCapabilitiesAndImages(
      { messages: outboundMessages, captureId: params.captureId, model },
      model
    );
    if (!preflight.valid) {
      return { ok: false, error: preflight.error || 'Image or capability validation failed.' };
    }

    const validatedMessages: OllamaChatMessage[] = preflight.normalizedMessages || outboundMessages;

    if (params.captureId) {
      const lastUserIdx = validatedMessages.map((m) => m.role).lastIndexOf('user');
      if (lastUserIdx === -1) {
        return {
          ok: false,
          error: 'At least one user message is required to attach a screen capture.',
        };
      }

      const existingImgCount = validatedMessages[lastUserIdx].images?.length ?? 0;
      if (existingImgCount + 1 > MAX_IMAGES_PER_MESSAGE) {
        return {
          ok: false,
          error: `Too many images in single message (max ${MAX_IMAGES_PER_MESSAGE} including capture attachment).`,
        };
      }

      // Validate capture buffer before irreversible single-use consumption
      const previewCap = this.screenCaptureService?.getCapture(params.captureId);
      if (!previewCap) {
        return {
          ok: false,
          error: 'Screen capture has expired, is invalid, or was already consumed.',
        };
      }
      const capCheck = validateCaptureBuffer(previewCap.buffer, preflight.totalImageBytes || 0);
      if (!capCheck.valid) {
        return { ok: false, error: capCheck.error || 'Captured image buffer validation failed.' };
      }

      const capture = this.screenCaptureService?.consumeCapture(params.captureId);
      if (!capture) {
        return {
          ok: false,
          error: 'Screen capture has expired, is invalid, or was already consumed.',
        };
      }

      const existingImages = validatedMessages[lastUserIdx].images || [];
      validatedMessages[lastUserIdx] = {
        ...validatedMessages[lastUserIdx],
        images: [...existingImages, stripDataUriPrefix(capture.base64)],
      };

      const sysIdx = validatedMessages.findIndex((m) => m.role === 'system');
      if (sysIdx !== -1) {
        validatedMessages[sysIdx] = {
          ...validatedMessages[sysIdx],
          content: `${validatedMessages[sysIdx].content}\n\n[SCREEN VISION DIRECTIVE]: ${VISION_SYSTEM_INSTRUCTION}`,
        };
      } else {
        validatedMessages.unshift({
          role: 'system',
          content: `${params.systemPrompt || this.config.systemPrompt}\n\n[SCREEN VISION DIRECTIVE]: ${VISION_SYSTEM_INSTRUCTION}`,
        });
      }
    }

    return { ok: true, messages: normalizeOllamaOutboundImages(validatedMessages) };
  }

  public async streamChat(
    params: InferenceParams,
    onChunk: (chunk: InferenceChunk) => void
  ): Promise<{ started: boolean; error?: string }> {
    const { requestId } = params;
    const model = params.model || this.config.selectedModel;

    const epVal = validateEndpoint(this.config.endpoint);
    if (!epVal.valid || !epVal.value) {
      return { started: false, error: epVal.error || 'Configured endpoint is invalid.' };
    }
    const endpoint = epVal.value;

    if (this.activeControllers.has(requestId)) {
      this.abort(requestId);
    }

    const prepared = this.prepareOutboundMessages(params, model);
    if (!prepared.ok) {
      return { started: false, error: prepared.error };
    }
    const validatedMessages = prepared.messages;

    const controller = new AbortController();
    this.activeControllers.set(requestId, controller);

    try {
      const extraOptions = params.options || {};
      const requestPayload: any = {
        model,
        messages: validatedMessages,
        stream: true,
        think: false,
        options: {
          temperature: params.temperature ?? this.config.temperature ?? 0.7,
          ...(typeof extraOptions.num_ctx === 'number' ? { num_ctx: extraOptions.num_ctx } : {}),
          ...(typeof extraOptions.num_predict === 'number' ? { num_predict: extraOptions.num_predict } : {}),
        },
      };
      if (extraOptions.keep_alive !== undefined) {
        requestPayload.keep_alive = extraOptions.keep_alive;
      }

      const res = await fetch(`${endpoint}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestPayload),
        signal: controller.signal,
        redirect: 'error',
      });

      if (!res.ok) {
        let errDetails = '';
        try {
          const errJson: any = await res.json();
          errDetails = errJson?.error || '';
        } catch {}
        throw new Error(errDetails || `Ollama API error (HTTP ${res.status}: ${res.statusText})`);
      }

      if (!res.body) {
        throw new Error('Response body is empty.');
      }

      (async () => {
        let buffer = '';
        let receivedTerminalDone = false;
        let inThinkBlock = false;
        let inactivityTimer: NodeJS.Timeout | null = null;
        const streamInactivityMs =
          typeof extraOptions.inactivityTimeoutMs === 'number' && extraOptions.inactivityTimeoutMs > 0
            ? extraOptions.inactivityTimeoutMs
            : INACTIVITY_TIMEOUT_MS;

        const stripStreamingThinkTags = (raw: string): string => {
          if (!raw && !inThinkBlock) return '';
          let out = raw;
          while (out.length > 0) {
            if (inThinkBlock) {
              const endIdx = out.indexOf('</think>');
              if (endIdx === -1) {
                return '';
              }
              out = out.slice(endIdx + '</think>'.length);
              inThinkBlock = false;
            } else {
              const startIdx = out.indexOf('<think>');
              if (startIdx === -1) {
                break;
              }
              const before = out.slice(0, startIdx);
              const afterStart = out.slice(startIdx + '<think>'.length);
              const endIdx = afterStart.indexOf('</think>');
              if (endIdx === -1) {
                inThinkBlock = true;
                return before;
              }
              out = before + afterStart.slice(endIdx + '</think>'.length);
            }
          }
          return out;
        };

        const resetInactivityTimer = () => {
          if (inactivityTimer) clearTimeout(inactivityTimer);
          inactivityTimer = setTimeout(() => {
            console.warn(`[OllamaEngine] Request ${requestId} timed out due to stream inactivity.`);
            controller.abort('inactivity_timeout');
          }, streamInactivityMs);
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
              if (!trimmed) continue;

              try {
                const parsed = JSON.parse(trimmed);

                if (parsed.error) {
                  receivedTerminalDone = true;
                  onChunk({
                    requestId,
                    model: parsed.model,
                    content: '',
                    done: true,
                    error: String(parsed.error),
                  });
                  continue;
                }

                const rawContent = typeof parsed.message?.content === 'string' ? parsed.message.content : '';
                const content = stripStreamingThinkTags(rawContent);

                if (parsed.done === true) {
                  receivedTerminalDone = true;
                }

                onChunk({
                  requestId,
                  model: parsed.model,
                  content,
                  done: Boolean(parsed.done),
                  done_reason: parsed.done_reason,
                  total_duration: parsed.total_duration,
                  eval_count: parsed.eval_count,
                });
              } catch (parseErr) {
                console.warn('[OllamaEngine] Skipping invalid JSON line:', trimmed, parseErr);
              }
            }
          }

          if (inactivityTimer) clearTimeout(inactivityTimer);

          if (buffer.trim()) {
            try {
              const parsed = JSON.parse(buffer.trim());
              if (parsed.error) {
                receivedTerminalDone = true;
                onChunk({
                  requestId,
                  model: parsed.model,
                  content: '',
                  done: true,
                  error: String(parsed.error),
                });
              } else {
                const rawContent = typeof parsed.message?.content === 'string' ? parsed.message.content : '';
                const content = stripStreamingThinkTags(rawContent);
                if (parsed.done === true) {
                  receivedTerminalDone = true;
                }
                onChunk({
                  requestId,
                  model: parsed.model,
                  content,
                  done: Boolean(parsed.done),
                  done_reason: parsed.done_reason,
                  total_duration: parsed.total_duration,
                  eval_count: parsed.eval_count,
                });
              }
            } catch {}
          }

          if (!receivedTerminalDone && !controller.signal.aborted) {
            console.error(`[OllamaEngine] Stream for ${requestId} ended without terminal done message.`);
            onChunk({
              requestId,
              content: '',
              done: true,
              error: 'Stream ended prematurely without completion flag.',
            });
          } else if (!receivedTerminalDone && controller.signal.aborted) {
            const isTimeout = (controller.signal as any).reason === 'inactivity_timeout';
            onChunk({
              requestId,
              content: '',
              done: true,
              error: isTimeout
                ? 'Stream timed out due to inactivity.'
                : 'Request aborted.',
            });
          }
        } catch (streamErr: any) {
          if (inactivityTimer) clearTimeout(inactivityTimer);

          if (controller.signal.aborted) {
            const isTimeout = (controller.signal as any).reason === 'inactivity_timeout';
            console.log(`[OllamaEngine] Request ${requestId} aborted. Timeout: ${isTimeout}`);
            onChunk({
              requestId,
              content: '',
              done: true,
              done_reason: isTimeout ? 'timeout' : 'aborted',
              error: isTimeout ? 'Stream connection timed out due to inactivity.' : undefined,
            });
          } else {
            console.error(`[OllamaEngine] Stream error on ${requestId}:`, streamErr);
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
    const epVal = validateEndpoint(this.config.endpoint);
    if (!epVal.valid || !epVal.value) {
      return { text: '', error: epVal.error || 'Configured endpoint is invalid.' };
    }
    const endpoint = epVal.value;
    const model = params.model || this.config.selectedModel;

    if (this.activeControllers.has(params.requestId)) {
      this.abort(params.requestId);
    }

    const prepared = this.prepareOutboundMessages(params, model);
    if (!prepared.ok) {
      return { text: '', error: prepared.error };
    }

    const controller = new AbortController();
    this.activeControllers.set(params.requestId, controller);
    let timeoutTimer: NodeJS.Timeout | null = null;

    try {
      const extraOptions = params.options || {};
      if (typeof extraOptions.inactivityTimeoutMs === 'number' && extraOptions.inactivityTimeoutMs > 0) {
        timeoutTimer = setTimeout(() => {
          controller.abort('timeout');
        }, extraOptions.inactivityTimeoutMs);
      }

      const payload: any = {
        model,
        messages: prepared.messages,
        stream: false,
        think: false,
        options: {
          temperature: params.temperature ?? this.config.temperature ?? 0.7,
          ...(typeof extraOptions.num_ctx === 'number' ? { num_ctx: extraOptions.num_ctx } : {}),
          ...(typeof extraOptions.num_predict === 'number' ? { num_predict: extraOptions.num_predict } : {}),
        },
      };

      if (extraOptions.keep_alive !== undefined) {
        payload.keep_alive = extraOptions.keep_alive;
      }

      const res = await fetch(`${endpoint}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
        redirect: 'error',
      });

      if (!res.ok) {
        let errDetails = '';
        try {
          const errJson: any = await res.json();
          errDetails = errJson?.error || '';
        } catch {}
        throw new Error(errDetails || `Ollama API error (HTTP ${res.status}: ${res.statusText})`);
      }

      const data: any = await res.json();
      let content = data?.message?.content || '';
      content = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

      return {
        text: content,
        model: data?.model,
        totalDuration: data?.total_duration,
        evalCount: data?.eval_count,
      };
    } catch (err: any) {
      return {
        text: '',
        error: err?.message || String(err),
      };
    } finally {
      if (timeoutTimer) clearTimeout(timeoutTimer);
      this.activeControllers.delete(params.requestId);
    }
  }

  public abortSummary(): void {
    if (this.activeSummaryController) {
      console.log('[OllamaEngine] Aborting active voice summary generation.');
      this.activeSummaryController.abort('summary_aborted');
      this.activeSummaryController = null;
    }
  }

  public async generateVoiceSummary(params: {
    userQuery?: string;
    writtenResponse: string;
    model?: string;
    retryInstruction?: string;
  }): Promise<{ summary: string; error?: string }> {
    this.abortSummary();
    const controller = new AbortController();
    this.activeSummaryController = controller;

    const endpoint = this.config.endpoint;
    const model = params.model || this.config.selectedModel;

    let userContent = `User Question: ${params.userQuery || 'None'}\n\nCompleted Written Response:\n${params.writtenResponse}`;
    if (params.retryInstruction) {
      userContent += `\n\n[RETRY CORRECTION]: ${params.retryInstruction}`;
    }

    const messages = [
      { role: 'system', content: VOICE_SUMMARY_SYSTEM_PROMPT },
      { role: 'user', content: userContent },
    ];

    try {
      const payload: any = {
        model,
        messages,
        stream: false,
        think: false,
        options: {
          temperature: 0.4,
        },
      };

      const res = await fetch(`${endpoint}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
        redirect: 'error',
      });

      if (!res.ok) {
        let errDetails = '';
        try {
          const errJson: any = await res.json();
          errDetails = errJson?.error || '';
        } catch {}
        throw new Error(errDetails || `Ollama API error (HTTP ${res.status}: ${res.statusText})`);
      }

      const data: any = await res.json();
      let summary = data?.message?.content || '';
      summary = summary.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

      return { summary };
    } catch (err: any) {
      if (controller.signal.aborted) {
        return { summary: '', error: 'Summary generation was cancelled' };
      }
      return { summary: '', error: err.message || String(err) };
    } finally {
      if (this.activeSummaryController === controller) {
        this.activeSummaryController = null;
      }
    }
  }

  /**
   * Adapts chatStream for BrowserWindow IPC compatibility.
   */
  public async chatStream(
    window: BrowserWindow,
    params: {
      requestId: string;
      messages: OllamaChatMessage[];
      model?: string;
      captureId?: string;
      systemPrompt?: string;
    }
  ): Promise<{ started: boolean; error?: string }> {
    return await this.streamChat(
      {
        requestId: params.requestId,
        messages: params.messages,
        model: params.model,
        captureId: params.captureId,
        systemPrompt: params.systemPrompt,
      },
      (chunk: InferenceChunk) => {
        if (window && !window.isDestroyed()) {
          window.webContents.send('ollama:chunk', chunk);
        }
      }
    );
  }

  public abort(requestId: string): void {
    const controller = this.activeControllers.get(requestId);
    if (controller) {
      controller.abort();
      this.activeControllers.delete(requestId);
      console.log(`[OllamaEngine] Aborted request ${requestId}`);
    }
  }

  public abortChat(requestId: string): void {
    this.abort(requestId);
  }

  public abortAll(): void {
    this.abortSummary();
    for (const controller of this.activePullControllers.values()) {
      controller.abort();
    }
    this.activePullControllers.clear();
    if (this.activeControllers.size === 0) return;
    console.log(`[OllamaEngine] Aborting all ${this.activeControllers.size} active chat requests.`);
    for (const [_, controller] of this.activeControllers.entries()) {
      controller.abort();
    }
    this.activeControllers.clear();
  }

  public getActiveRequestCount(): number {
    return this.activeControllers.size;
  }

  /**
   * Non-invasively detects whether the Ollama binary is present on Windows
   * so NOVA can differentiate "service not running" from "installation not detected".
   */
  public async detectWindowsExecutable(): Promise<{ found: boolean; path?: string }> {
    const candidates = [
      process.env.LOCALAPPDATA
        ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe')
        : '',
      'C:\\Program Files\\Ollama\\ollama.exe',
      'C:\\Program Files (x86)\\Ollama\\ollama.exe',
    ].filter(Boolean);

    for (const candidate of candidates) {
      try {
        if (fs.existsSync(candidate)) {
          return { found: true, path: candidate };
        }
      } catch {}
    }

    if (process.platform === 'win32') {
      try {
        const located = await new Promise<string>((resolve) => {
          execFile(
            'where.exe',
            ['ollama'],
            { timeout: 1500, windowsHide: true },
            (err, stdout) => {
              if (!err && stdout) {
                const firstLine = stdout.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
                if (firstLine && fs.existsSync(firstLine)) {
                  resolve(firstLine);
                  return;
                }
              }
              resolve('');
            }
          );
        });
        if (located) {
          return { found: true, path: located };
        }
      } catch {}
    }

    return { found: false };
  }

  /**
   * Pulls a model via local loopback Ollama `/api/pull` with NDJSON progress streaming.
   * Must only be called with allowlisted required model names and explicit user confirmation.
   */
  public async pullModel(
    modelName: string,
    onProgress?: (evt: ModelPullProgressEvent) => void
  ): Promise<{ ok: boolean; error?: string; cancelled?: boolean }> {
    const epVal = validateEndpoint(this.config.endpoint);
    if (!epVal.valid || !epVal.value) {
      return { ok: false, error: epVal.error || 'Invalid loopback Ollama endpoint.' };
    }
    const endpoint = epVal.value;
    const cleanModel = (modelName || '').trim();
    if (!cleanModel) {
      return { ok: false, error: 'Model name is required.' };
    }

    const existing = this.activePullControllers.get(cleanModel);
    if (existing) {
      return { ok: false, error: `Download for "${cleanModel}" is already in progress.` };
    }

    const controller = new AbortController();
    this.activePullControllers.set(cleanModel, controller);

    try {
      onProgress?.({ modelName: cleanModel, status: 'starting', percent: 0 });
      const res = await fetch(`${endpoint}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: cleanModel, stream: true }),
        signal: controller.signal,
        redirect: 'error',
      });

      if (!res.ok) {
        let detail = `Ollama /api/pull returned HTTP ${res.status}: ${res.statusText}`;
        try {
          const errJson: any = await res.json();
          if (errJson?.error) detail = errJson.error;
        } catch {}
        onProgress?.({ modelName: cleanModel, status: 'error', error: detail });
        return { ok: false, error: detail };
      }

      if (!res.body) {
        onProgress?.({ modelName: cleanModel, status: 'completed', percent: 100, done: true });
        return { ok: true };
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const parsed: any = JSON.parse(trimmed);
            if (parsed.error) {
              onProgress?.({ modelName: cleanModel, status: 'error', error: String(parsed.error) });
              return { ok: false, error: String(parsed.error) };
            }
            const completed = typeof parsed.completed === 'number' ? parsed.completed : undefined;
            const total = typeof parsed.total === 'number' && parsed.total > 0 ? parsed.total : undefined;
            const percent =
              completed !== undefined && total !== undefined
                ? Math.min(100, Math.round((completed / total) * 100))
                : undefined;
            onProgress?.({
              modelName: cleanModel,
              status: parsed.status || 'downloading',
              completed,
              total,
              percent,
            });
          } catch {}
        }
      }

      onProgress?.({ modelName: cleanModel, status: 'success', percent: 100, done: true });
      return { ok: true };
    } catch (err: any) {
      if (controller.signal.aborted) {
        onProgress?.({ modelName: cleanModel, status: 'cancelled', cancelled: true });
        return { ok: false, cancelled: true, error: 'Model download cancelled.' };
      }
      const msg = err?.message || String(err);
      onProgress?.({ modelName: cleanModel, status: 'error', error: msg });
      return { ok: false, error: msg };
    } finally {
      this.activePullControllers.delete(cleanModel);
    }
  }

  public abortModelPull(modelName: string): boolean {
    const clean = (modelName || '').trim();
    const controller = this.activePullControllers.get(clean);
    if (controller) {
      controller.abort();
      this.activePullControllers.delete(clean);
      return true;
    }
    return false;
  }
}

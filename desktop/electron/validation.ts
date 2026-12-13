import type { WindowMode } from '../src/types/window';
import type { OllamaConfig, OllamaChatMessage } from '../src/services/ollama/types';

export const VALID_WINDOW_MODES: WindowMode[] = ['widget', 'compact', 'fullscreen'];

export const ALLOWED_LOOPBACK_HOSTS = new Set([
  '127.0.0.1',
  'localhost',
  '::1',
  '[::1]',
]);

export const DEFAULT_OLLAMA_PORT = '11434';

export interface ValidationResult<T> {
  valid: boolean;
  value?: T;
  error?: string;
}

/**
 * Validates window modes against supported enum values.
 */
export function validateWindowMode(mode: unknown): ValidationResult<WindowMode> {
  if (typeof mode !== 'string' || !VALID_WINDOW_MODES.includes(mode as WindowMode)) {
    return {
      valid: false,
      error: `Invalid window mode "${String(mode)}". Allowed values: ${VALID_WINDOW_MODES.join(', ')}`,
    };
  }
  return { valid: true, value: mode as WindowMode };
}

/**
 * Validates request IDs for tracing and cancellation.
 */
export function validateRequestId(requestId: unknown): ValidationResult<string> {
  if (typeof requestId !== 'string' || !requestId.trim()) {
    return { valid: false, error: 'Request ID must be a non-empty string.' };
  }
  const trimmed = requestId.trim();
  if (trimmed.length > 128) {
    return { valid: false, error: 'Request ID exceeds maximum allowed length of 128 characters.' };
  }
  if (!/^[a-zA-Z0-9_\-\.:]+$/.test(trimmed)) {
    return { valid: false, error: 'Request ID contains invalid characters. Only alphanumeric, _, -, ., and : are allowed.' };
  }
  return { valid: true, value: trimmed };
}

/**
 * Validates loopback endpoint to prevent SSRF vulnerabilities.
 * Strictly permits only http://127.0.0.1:11434, http://localhost:11434, and http://[::1]:11434.
 */
export function validateEndpoint(endpoint: unknown): ValidationResult<string> {
  if (typeof endpoint !== 'string' || !endpoint.trim()) {
    return { valid: false, error: 'Endpoint must be a non-empty string.' };
  }

  const trimmed = endpoint.trim();

  // Reject path traversal, backslashes, control characters, or encoded traversals
  if (trimmed.includes('..') || trimmed.includes('\\') || /%2e%2e/i.test(trimmed) || /[\x00-\x1f\x7f]/.test(trimmed)) {
    return { valid: false, error: 'Path traversal and control characters are not permitted in Ollama endpoint.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Malformed endpoint URL.' };
  }

  // Strictly enforce http
  if (parsed.protocol !== 'http:') {
    return { valid: false, error: `Invalid protocol "${parsed.protocol}". Only unencrypted local "http:" is permitted for local Ollama.` };
  }

  // Reject embedded credentials
  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Embedded credentials are not permitted in Ollama endpoint.' };
  }

  // Strictly check loopback host
  const hostName = parsed.hostname.toLowerCase();
  if (!ALLOWED_LOOPBACK_HOSTS.has(hostName)) {
    return {
      valid: false,
      error: `Host "${hostName}" is not permitted. Only loopback hosts (127.0.0.1, localhost, [::1]) are permitted for local Ollama.`,
    };
  }

  // Validate port: Ollama runs on port 11434
  const port = parsed.port || (parsed.origin.endsWith(':11434') ? '11434' : '');
  if (port !== DEFAULT_OLLAMA_PORT) {
    return {
      valid: false,
      error: `Invalid port "${port}". Only Ollama port ${DEFAULT_OLLAMA_PORT} is permitted.`,
    };
  }

  // Reject arbitrary paths (only '/' or empty allowed)
  if (parsed.pathname !== '/' && parsed.pathname !== '') {
    return { valid: false, error: `Custom endpoint path "${parsed.pathname}" is not permitted. Endpoint must point to root.` };
  }

  // Reject query parameters and fragments
  if (parsed.search || parsed.hash) {
    return { valid: false, error: 'Query parameters and fragments are not permitted in Ollama endpoint.' };
  }

  // Format normalized: http://<host>:11434 (without trailing slash)
  const normalized = `http://${hostName}:${DEFAULT_OLLAMA_PORT}`;
  return { valid: true, value: normalized };
}

/**
 * Validates a local loopback endpoint for generic local inference engines
 * (e.g. OpenAI-compatible local endpoints like llama.cpp, vLLM, LM Studio).
 * Strictly requires loopback host (127.0.0.1, localhost, [::1]), http protocol,
 * no embedded credentials, and a valid port between 1 and 65535.
 */
export function validateLocalLoopbackEndpoint(
  endpoint: unknown,
  providerName = 'Local Inference'
): ValidationResult<string> {
  if (typeof endpoint !== 'string' || !endpoint.trim()) {
    return { valid: false, error: `${providerName} endpoint must be a non-empty string.` };
  }

  const trimmed = endpoint.trim();

  // Reject path traversal, backslashes, control characters, or encoded traversals
  if (trimmed.includes('..') || trimmed.includes('\\') || /%2e%2e/i.test(trimmed) || /[\x00-\x1f\x7f]/.test(trimmed)) {
    return { valid: false, error: `Path traversal and control characters are not permitted in ${providerName} endpoint.` };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: `Malformed ${providerName} endpoint URL.` };
  }

  if (parsed.protocol !== 'http:') {
    return {
      valid: false,
      error: `Invalid protocol "${parsed.protocol}". Only local "http:" is permitted for ${providerName}.`,
    };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: `Embedded credentials are not permitted in ${providerName} endpoint.` };
  }

  const hostName = parsed.hostname.toLowerCase();
  if (!ALLOWED_LOOPBACK_HOSTS.has(hostName)) {
    return {
      valid: false,
      error: `Host "${hostName}" is not permitted. Only loopback hosts (127.0.0.1, localhost, [::1]) are permitted for ${providerName}.`,
    };
  }

  // Parse port (defaulting to 80 if not specified, but usually specified)
  const portNum = parsed.port ? parseInt(parsed.port, 10) : 80;
  if (isNaN(portNum) || portNum < 1 || portNum > 65535) {
    return { valid: false, error: `Invalid port "${parsed.port}" in ${providerName} endpoint.` };
  }

  if (parsed.search || parsed.hash) {
    return { valid: false, error: `Query parameters and fragments are not permitted in ${providerName} endpoint.` };
  }

  // Reject path traversal, backslashes, control characters, or non-alphanumeric paths
  if (parsed.pathname.includes('\\') || parsed.pathname.includes('..') || /[\x00-\x1f\x7f]/.test(parsed.pathname)) {
    return { valid: false, error: `Path traversal and control characters are not permitted in ${providerName} endpoint.` };
  }

  // Allow optional base path like /v1 if provided, normalizing out trailing slashes
  let cleanPath = parsed.pathname.replace(/\/+$/, '');
  if (cleanPath && !/^\/[a-zA-Z0-9_\-\./]*$/.test(cleanPath)) {
    return { valid: false, error: `Invalid path characters in ${providerName} endpoint.` };
  }

  const portStr = parsed.port ? `:${parsed.port}` : '';
  const normalized = `http://${hostName}${portStr}${cleanPath}`;
  return { valid: true, value: normalized };
}

/**
 * Validates configuration updates payload.
 */
export function validateSaveConfig(updates: unknown): ValidationResult<Partial<OllamaConfig>> {
  if (typeof updates !== 'object' || updates === null || Array.isArray(updates)) {
    return { valid: false, error: 'Config updates must be a non-null object.' };
  }

  const record = updates as Record<string, unknown>;
  const allowedKeys = new Set(['endpoint', 'selectedModel', 'systemPrompt', 'temperature']);
  for (const key of Object.keys(record)) {
    if (!allowedKeys.has(key)) {
      return { valid: false, error: `Unexpected config property "${key}".` };
    }
  }

  const validated: Partial<OllamaConfig> = {};

  if ('endpoint' in record && record.endpoint !== undefined) {
    const epRes = validateEndpoint(record.endpoint);
    if (!epRes.valid) return { valid: false, error: epRes.error };
    validated.endpoint = epRes.value;
  }

  if ('selectedModel' in record && record.selectedModel !== undefined) {
    if (typeof record.selectedModel !== 'string' || !record.selectedModel.trim()) {
      return { valid: false, error: 'selectedModel must be a non-empty string.' };
    }
    const model = record.selectedModel.trim();
    if (model.length > 128) {
      return { valid: false, error: 'selectedModel exceeds maximum length of 128 characters.' };
    }
    if (!/^[a-zA-Z0-9_\-\.:\/]+$/.test(model)) {
      return { valid: false, error: 'selectedModel contains invalid characters.' };
    }
    validated.selectedModel = model;
  }

  if ('systemPrompt' in record && record.systemPrompt !== undefined) {
    if (typeof record.systemPrompt !== 'string') {
      return { valid: false, error: 'systemPrompt must be a string.' };
    }
    if (record.systemPrompt.length > 8192) {
      return { valid: false, error: 'systemPrompt exceeds maximum length of 8192 characters.' };
    }
    validated.systemPrompt = record.systemPrompt;
  }

  if ('temperature' in record && record.temperature !== undefined) {
    if (typeof record.temperature !== 'number' || !Number.isFinite(record.temperature) || record.temperature < 0 || record.temperature > 2) {
      return { valid: false, error: 'temperature must be a finite number between 0.0 and 2.0.' };
    }
    validated.temperature = record.temperature;
  }

  return { valid: true, value: validated };
}

/**
 * Validates chat messages payload.
 */
export function validateChatMessages(messages: unknown): ValidationResult<OllamaChatMessage[]> {
  if (!Array.isArray(messages)) {
    return { valid: false, error: 'Messages payload must be an array.' };
  }
  if (messages.length === 0) {
    return { valid: false, error: 'Messages array cannot be empty.' };
  }
  if (messages.length > 200) {
    return { valid: false, error: 'Messages array exceeds maximum allowed limit of 200 messages.' };
  }

  const validRoles = new Set(['system', 'user', 'assistant']);
  const validated: OllamaChatMessage[] = [];

  for (let i = 0; i < messages.length; i++) {
    const item = messages[i];
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return { valid: false, error: `Message at index ${i} must be an object.` };
    }
    const role = (item as any).role as 'system' | 'user' | 'assistant';
    const content = (item as any).content;

    if (typeof role !== 'string' || !validRoles.has(role)) {
      return {
        valid: false,
        error: `Invalid role "${String(role)}" at index ${i}. Allowed roles: system, user, assistant.`,
      };
    }
    if (typeof content !== 'string') {
      return { valid: false, error: `Content at index ${i} must be a string.` };
    }
    if (content.length > 200000) {
      return { valid: false, error: `Message content at index ${i} exceeds maximum length of 200,000 characters.` };
    }

    validated.push({ role, content });
  }

  return { valid: true, value: validated };
}

/**
 * Validates screen capture IDs (Milestone 3).
 */
export function validateCaptureId(captureId: unknown): ValidationResult<string> {
  if (typeof captureId !== 'string' || !captureId.trim()) {
    return { valid: false, error: 'Capture ID must be a non-empty string.' };
  }
  const trimmed = captureId.trim();
  if (trimmed.length > 128) {
    return { valid: false, error: 'Capture ID exceeds maximum length of 128 characters.' };
  }
  if (!/^cap-[a-zA-Z0-9_\-]+$/.test(trimmed)) {
    return { valid: false, error: 'Capture ID format is invalid.' };
  }
  return { valid: true, value: trimmed };
}

/**
 * Validates chat stream parameters.
 */
export function validateChatStreamParams(params: unknown): ValidationResult<{
  requestId: string;
  messages: OllamaChatMessage[];
  model?: string;
  captureId?: string;
  systemPrompt?: string;
}> {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return { valid: false, error: 'Chat stream parameters must be a non-null object.' };
  }

  const record = params as Record<string, unknown>;

  const reqRes = validateRequestId(record.requestId);
  if (!reqRes.valid) return { valid: false, error: reqRes.error };

  const msgRes = validateChatMessages(record.messages);
  if (!msgRes.valid) return { valid: false, error: msgRes.error };

  let model: string | undefined = undefined;
  if ('model' in record && record.model !== undefined) {
    if (typeof record.model !== 'string' || !record.model.trim()) {
      return { valid: false, error: 'Model must be a non-empty string when provided.' };
    }
    const trimmed = record.model.trim();
    if (trimmed.length > 128) {
      return { valid: false, error: 'Model name exceeds maximum length of 128 characters.' };
    }
    if (!/^[a-zA-Z0-9_\-\.:\/]+$/.test(trimmed)) {
      return { valid: false, error: 'Model name contains invalid characters.' };
    }
    model = trimmed;
  }

  let captureId: string | undefined = undefined;
  if ('captureId' in record && record.captureId !== undefined && record.captureId !== null) {
    const capRes = validateCaptureId(record.captureId);
    if (!capRes.valid) return { valid: false, error: capRes.error };
    captureId = capRes.value;
  }

  let systemPrompt: string | undefined = undefined;
  if ('systemPrompt' in record && record.systemPrompt !== undefined && record.systemPrompt !== null) {
    if (typeof record.systemPrompt !== 'string') {
      return { valid: false, error: 'systemPrompt must be a string when provided.' };
    }
    if (record.systemPrompt.length > 32768) {
      return { valid: false, error: 'systemPrompt exceeds maximum length of 32768 characters.' };
    }
    systemPrompt = record.systemPrompt;
  }

  return {
    valid: true,
    value: {
      requestId: reqRes.value!,
      messages: msgRes.value!,
      model,
      captureId,
      systemPrompt,
    },
  };
}

/**
 * Validates TTS text input.
 */
export function validateTtsText(text: unknown): ValidationResult<string> {
  if (typeof text !== 'string' || !text.trim()) {
    return { valid: false, error: 'TTS text must be a non-empty string.' };
  }
  const trimmed = text.trim();
  if (trimmed.length > 4000) {
    return { valid: false, error: 'TTS text exceeds maximum length of 4000 characters.' };
  }
  return { valid: true, value: trimmed };
}

/**
 * Validates audio transcription payloads.
 */
export interface ValidatedAudioPayload {
  audioBase64: string;
  mimeType?: string;
  language?: string;
}

export function validateAudioPayload(payload: unknown): ValidationResult<ValidatedAudioPayload> {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, error: 'Audio payload must be a non-null object.' };
  }

  const record = payload as Record<string, unknown>;
  let b64: string;

  if (typeof record.audioBase64 === 'string') {
    b64 = record.audioBase64;
  } else if (record.audioBuffer instanceof ArrayBuffer || ArrayBuffer.isView(record.audioBuffer)) {
    const buffer = Buffer.from(record.audioBuffer as ArrayBuffer);
    b64 = buffer.toString('base64');
  } else if (typeof record.audioBuffer === 'string') {
    b64 = record.audioBuffer;
  } else {
    return { valid: false, error: 'Audio payload must contain audioBase64 string or audioBuffer.' };
  }

  if (!b64 || !b64.trim()) {
    return { valid: false, error: 'Audio data is empty.' };
  }

  // Rough base64 size check (20MB raw = ~27MB base64)
  if (b64.length > 28 * 1024 * 1024) {
    return { valid: false, error: 'Audio payload exceeds maximum allowed size of 20MB.' };
  }

  let mimeType: string | undefined = undefined;
  if ('mimeType' in record && record.mimeType !== undefined) {
    if (typeof record.mimeType !== 'string' || record.mimeType.length > 64) {
      return { valid: false, error: 'Invalid MIME type specification.' };
    }
    mimeType = record.mimeType;
  }

  let language: string | undefined = undefined;
  if ('language' in record && record.language !== undefined && record.language !== null) {
    if (typeof record.language !== 'string' || !/^[a-zA-Z\-]{2,10}$/.test(record.language)) {
      return { valid: false, error: 'Invalid language code format.' };
    }
    language = record.language;
  }

  return {
    valid: true,
    value: {
      audioBase64: b64,
      mimeType,
      language,
    },
  };
}

/**
 * Validates voice configuration.
 */
export function validateVoiceConfig(config: unknown): ValidationResult<{ autoSpokenResponses: boolean }> {
  if (!config || typeof config !== 'object') {
    return { valid: false, error: 'Voice config must be a non-null object.' };
  }
  const record = config as Record<string, unknown>;
  if (typeof record.autoSpokenResponses !== 'boolean') {
    return { valid: false, error: 'autoSpokenResponses must be a boolean.' };
  }
  return {
    valid: true,
    value: {
      autoSpokenResponses: record.autoSpokenResponses,
    },
  };
}

/**
 * Validates parameters for voice summary generation (Milestone 4.2).
 */
export interface ValidatedVoiceSummaryParams {
  writtenResponse: string;
  userQuery?: string;
  model?: string;
  retryInstruction?: string;
}

export function validateVoiceSummaryParams(params: unknown): ValidationResult<ValidatedVoiceSummaryParams> {
  if (!params || typeof params !== 'object') {
    return { valid: false, error: 'Voice summary parameters must be a non-null object.' };
  }
  const record = params as Record<string, unknown>;
  if (typeof record.writtenResponse !== 'string' || !record.writtenResponse.trim()) {
    return { valid: false, error: 'writtenResponse must be a non-empty string.' };
  }
  if (record.writtenResponse.length > 200000) {
    return { valid: false, error: 'writtenResponse exceeds maximum length of 200,000 characters.' };
  }

  let userQuery: string | undefined = undefined;
  if ('userQuery' in record && record.userQuery !== undefined && record.userQuery !== null) {
    if (typeof record.userQuery !== 'string') {
      return { valid: false, error: 'userQuery must be a string.' };
    }
    userQuery = record.userQuery.trim().slice(0, 10000);
  }

  let model: string | undefined = undefined;
  if ('model' in record && record.model !== undefined && record.model !== null) {
    if (typeof record.model !== 'string' || !record.model.trim()) {
      return { valid: false, error: 'model must be a non-empty string when provided.' };
    }
    model = record.model.trim().slice(0, 128);
  }

  let retryInstruction: string | undefined = undefined;
  if ('retryInstruction' in record && record.retryInstruction !== undefined && record.retryInstruction !== null) {
    if (typeof record.retryInstruction !== 'string') {
      return { valid: false, error: 'retryInstruction must be a string.' };
    }
    retryInstruction = record.retryInstruction.trim().slice(0, 1000);
  }

  return {
    valid: true,
    value: {
      writtenResponse: record.writtenResponse.trim(),
      userQuery,
      model,
      retryInstruction,
    },
  };
}

/**
 * Validates canonical application IDs (e.g. "app_google_chrome", "app_visual_studio_code").
 * Strictly prohibits slashes, backslashes, path traversal, and shell metacharacters.
 */
export function validateAppId(appId: unknown): ValidationResult<string> {
  if (typeof appId !== 'string' || !appId.trim()) {
    return { valid: false, error: 'Application ID must be a non-empty string.' };
  }
  const trimmed = appId.trim();
  if (trimmed.length > 128) {
    return { valid: false, error: 'Application ID exceeds maximum allowed length of 128 characters.' };
  }
  // Must only contain alphanumeric, underscore, and hyphens (no slashes, dots, path traversal)
  if (!/^[a-zA-Z0-9_\-]+$/.test(trimmed)) {
    return {
      valid: false,
      error: 'Application ID contains invalid characters. Only alphanumeric, underscores, and hyphens are permitted.',
    };
  }
  return { valid: true, value: trimmed };
}

/**
 * Validates application launch payload from renderer.
 */
export function validateLaunchPayload(
  payload: unknown
): ValidationResult<{ appId?: string; query?: string }> {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, error: 'Launch payload must be an object.' };
  }
  const record = payload as Record<string, unknown>;

  let validAppId: string | undefined = undefined;
  if ('appId' in record && record.appId !== undefined && record.appId !== null) {
    const valRes = validateAppId(record.appId);
    if (!valRes.valid || !valRes.value) {
      return { valid: false, error: valRes.error };
    }
    validAppId = valRes.value;
  }

  let validQuery: string | undefined = undefined;
  if ('query' in record && record.query !== undefined && record.query !== null) {
    if (typeof record.query !== 'string' || !record.query.trim()) {
      return { valid: false, error: 'Query must be a non-empty string when provided.' };
    }
    const cleanQuery = record.query.trim();
    if (cleanQuery.length > 256) {
      return { valid: false, error: 'Query exceeds maximum allowed length of 256 characters.' };
    }
    // Reject dangerous control characters or command injection syntax
    if (/[\r\n\0;|&><`]/.test(cleanQuery)) {
      return { valid: false, error: 'Query contains prohibited control or shell metacharacters.' };
    }
    validQuery = cleanQuery;
  }

  if (!validAppId && !validQuery) {
    return { valid: false, error: 'Either appId or query must be provided in launch payload.' };
  }

  return {
    valid: true,
    value: {
      appId: validAppId,
      query: validQuery,
    },
  };
}

/**
 * Validates application close payload from renderer.
 */
export function validateClosePayload(
  payload: unknown
): ValidationResult<{ appId?: string; query?: string }> {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, error: 'Close payload must be an object.' };
  }
  const record = payload as Record<string, unknown>;

  let validAppId: string | undefined = undefined;
  if ('appId' in record && record.appId !== undefined && record.appId !== null) {
    const valRes = validateAppId(record.appId);
    if (!valRes.valid || !valRes.value) {
      return { valid: false, error: valRes.error };
    }
    validAppId = valRes.value;
  }

  let validQuery: string | undefined = undefined;
  if ('query' in record && record.query !== undefined && record.query !== null) {
    if (typeof record.query !== 'string' || !record.query.trim()) {
      return { valid: false, error: 'Query must be a non-empty string when provided.' };
    }
    const cleanQuery = record.query.trim();
    if (cleanQuery.length > 256) {
      return { valid: false, error: 'Query exceeds maximum allowed length of 256 characters.' };
    }
    // Reject dangerous control characters or command injection syntax
    if (/[\r\n\0;|&><`]/.test(cleanQuery)) {
      return { valid: false, error: 'Query contains prohibited control or shell metacharacters.' };
    }
    validQuery = cleanQuery;
  }

  if (!validAppId && !validQuery) {
    return { valid: false, error: 'Either appId or query must be provided in close payload.' };
  }

  return {
    valid: true,
    value: {
      appId: validAppId,
      query: validQuery,
    },
  };
}

/**
 * Validates weather query parameters.
 */
export function validateWeatherParams(
  payload: unknown
): ValidationResult<{ location?: string }> {
  if (payload === undefined || payload === null) {
    return { valid: true, value: {} };
  }

  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (trimmed.length > 100) {
      return { valid: false, error: 'Location exceeds maximum allowed length of 100 characters.' };
    }
    if (/[\r\n\0;|&><\x00-\x1f]/.test(trimmed)) {
      return { valid: false, error: 'Location contains prohibited characters.' };
    }
    return { valid: true, value: { location: trimmed } };
  }

  if (typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    let location: string | undefined = undefined;
    if ('location' in record && record.location !== undefined && record.location !== null) {
      if (typeof record.location !== 'string') {
        return { valid: false, error: 'Location must be a string.' };
      }
      const trimmed = record.location.trim();
      if (trimmed.length > 100) {
        return { valid: false, error: 'Location exceeds maximum length of 100 characters.' };
      }
      if (/[\r\n\0;|&><\x00-\x1f]/.test(trimmed)) {
        return { valid: false, error: 'Location contains prohibited characters.' };
      }
      location = trimmed;
    }
    return { valid: true, value: { location } };
  }

  return { valid: false, error: 'Weather payload must be a string or object.' };
}

/**
 * Validates search query parameters.
 */
export function validateSearchQueryParams(
  payload: unknown
): ValidationResult<{ query: string; maxResults?: number; freshness?: string }> {
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed) {
      return { valid: false, error: 'Search query cannot be empty.' };
    }
    if (trimmed.length > 300) {
      return { valid: false, error: 'Search query exceeds maximum allowed length of 300 characters.' };
    }
    if (/[\r\n\0\x00-\x1f]/.test(trimmed)) {
      return { valid: false, error: 'Search query contains prohibited control characters.' };
    }
    return { valid: true, value: { query: trimmed } };
  }

  if (typeof payload === 'object' && payload !== null) {
    const record = payload as Record<string, unknown>;
    if (typeof record.query !== 'string' || !record.query.trim()) {
      return { valid: false, error: 'Query must be a non-empty string.' };
    }
    const query = record.query.trim();
    if (query.length > 300) {
      return { valid: false, error: 'Search query exceeds maximum length of 300 characters.' };
    }
    if (/[\r\n\0\x00-\x1f]/.test(query)) {
      return { valid: false, error: 'Search query contains prohibited control characters.' };
    }

    let maxResults: number | undefined = undefined;
    if ('maxResults' in record && record.maxResults !== undefined) {
      if (typeof record.maxResults !== 'number' || !Number.isInteger(record.maxResults) || record.maxResults < 1 || record.maxResults > 20) {
        return { valid: false, error: 'maxResults must be an integer between 1 and 20.' };
      }
      maxResults = record.maxResults;
    }

    let freshness: string | undefined = undefined;
    if ('freshness' in record && record.freshness !== undefined) {
      if (typeof record.freshness !== 'string' || record.freshness.length > 20) {
        return { valid: false, error: 'Invalid freshness parameter.' };
      }
      freshness = record.freshness.trim();
    }

    return { valid: true, value: { query, maxResults, freshness } };
  }

  return { valid: false, error: 'Search payload must be a string query or an object.' };
}

/**
 * Validates Gmail OAuth configuration payload.
 */
export function validateGmailConfig(
  payload: unknown
): ValidationResult<{ clientId: string; clientSecret: string }> {
  if (typeof payload !== 'object' || payload === null) {
    return { valid: false, error: 'Gmail config payload must be a non-null object.' };
  }

  const record = payload as Record<string, unknown>;
  if (typeof record.clientId !== 'string' || !record.clientId.trim()) {
    return { valid: false, error: 'Client ID is required and must be a non-empty string.' };
  }
  if (typeof record.clientSecret !== 'string' || !record.clientSecret.trim()) {
    return { valid: false, error: 'Client Secret is required and must be a non-empty string.' };
  }

  const clientId = record.clientId.trim();
  const clientSecret = record.clientSecret.trim();

  if (clientId.length > 256 || clientSecret.length > 256) {
    return { valid: false, error: 'Client credentials exceed maximum length of 256 characters.' };
  }
  if (/[\r\n\0\x00-\x1f]/.test(clientId) || /[\r\n\0\x00-\x1f]/.test(clientSecret)) {
    return { valid: false, error: 'Credentials contain prohibited control characters.' };
  }

  return { valid: true, value: { clientId, clientSecret } };
}

/**
 * Validates generic API key payload.
 */
export function validateApiKey(
  apiKey: unknown,
  providerName = 'API Key'
): ValidationResult<string> {
  if (typeof apiKey !== 'string' || !apiKey.trim()) {
    return { valid: false, error: `${providerName} must be a non-empty string.` };
  }
  const trimmed = apiKey.trim();
  if (trimmed.length > 256) {
    return { valid: false, error: `${providerName} exceeds maximum length of 256 characters.` };
  }
  if (/[\r\n\0\x00-\x1f]/.test(trimmed)) {
    return { valid: false, error: `${providerName} contains prohibited control characters.` };
  }
  return { valid: true, value: trimmed };
}

/**
 * Validates MCP tool execution request payload.
 */
export function validateMcpExecution(
  payload: unknown
): ValidationResult<{
  serverId: string;
  toolName: string;
  parameters: Record<string, any>;
  confirmedByUser?: boolean;
  approvalToken?: string;
}> {
  if (typeof payload !== 'object' || payload === null) {
    return { valid: false, error: 'MCP execution payload must be an object.' };
  }

  const record = payload as Record<string, unknown>;
  if (typeof record.serverId !== 'string' || !record.serverId.trim()) {
    return { valid: false, error: 'serverId must be a non-empty string.' };
  }
  if (typeof record.toolName !== 'string' || !record.toolName.trim()) {
    return { valid: false, error: 'toolName must be a non-empty string.' };
  }

  const serverId = record.serverId.trim();
  const toolName = record.toolName.trim();

  if (!/^[a-zA-Z0-9_\-]+$/.test(serverId)) {
    return { valid: false, error: 'serverId contains invalid characters.' };
  }
  if (!/^[a-zA-Z0-9_]+$/.test(toolName)) {
    return { valid: false, error: 'toolName contains invalid characters.' };
  }

  if (record.parameters !== undefined && (typeof record.parameters !== 'object' || record.parameters === null)) {
    return { valid: false, error: 'parameters must be an object if provided.' };
  }
  const parameters = (record.parameters as Record<string, any>) || {};

  let confirmedByUser: boolean | undefined = undefined;
  if ('confirmedByUser' in record && record.confirmedByUser !== undefined) {
    if (typeof record.confirmedByUser !== 'boolean') {
      return { valid: false, error: 'confirmedByUser must be a boolean.' };
    }
    confirmedByUser = record.confirmedByUser;
  }

  let approvalToken: string | undefined = undefined;
  if ('approvalToken' in record && record.approvalToken !== undefined && record.approvalToken !== null) {
    if (typeof record.approvalToken !== 'string') {
      return { valid: false, error: 'approvalToken must be a string.' };
    }
    const tokenTrim = record.approvalToken.trim();
    if (tokenTrim.length > 128) {
      return { valid: false, error: 'approvalToken exceeds maximum length of 128 characters.' };
    }
    approvalToken = tokenTrim;
  }

  return {
    valid: true,
    value: {
      serverId,
      toolName,
      parameters,
      confirmedByUser,
      approvalToken,
    },
  };
}

/**
 * Validates provider IDs for ModelManager.
 */
export function validateProviderId(providerId: unknown): ValidationResult<string> {
  if (typeof providerId !== 'string' || !providerId.trim()) {
    return { valid: false, error: 'Provider ID must be a non-empty string.' };
  }
  const clean = providerId.trim();
  if (clean.length > 64) {
    return { valid: false, error: 'Provider ID exceeds maximum length of 64 characters.' };
  }
  if (!/^[a-zA-Z0-9_\-]+$/.test(clean)) {
    return { valid: false, error: 'Provider ID contains invalid characters. Only alphanumeric, _, and - are permitted.' };
  }
  return { valid: true, value: clean };
}

/**
 * Validates model names for ModelManager.
 */
export function validateModelName(modelName: unknown): ValidationResult<string> {
  if (typeof modelName !== 'string' || !modelName.trim()) {
    return { valid: false, error: 'Model name must be a non-empty string.' };
  }
  const clean = modelName.trim();
  if (clean.length > 128) {
    return { valid: false, error: 'Model name exceeds maximum length of 128 characters.' };
  }
  if (!/^[a-zA-Z0-9_\-\.:/]+$/.test(clean)) {
    return { valid: false, error: 'Model name contains invalid characters.' };
  }
  return { valid: true, value: clean };
}

export const VALID_CAPABILITIES = ['text', 'vision', 'reasoning', 'tool_calling'] as const;
export type ValidCapability = typeof VALID_CAPABILITIES[number];

/**
 * Validates capability identifier.
 */
export function validateCapability(capability: unknown): ValidationResult<ValidCapability> {
  if (typeof capability !== 'string' || !VALID_CAPABILITIES.includes(capability as ValidCapability)) {
    return {
      valid: false,
      error: `Invalid capability "${String(capability)}". Allowed values: ${VALID_CAPABILITIES.join(', ')}`,
    };
  }
  return { valid: true, value: capability as ValidCapability };
}

/**
 * Validates live screen viewing start parameters (M2.1).
 */
export function validateLiveStartParams(
  params: unknown
): ValidationResult<{ sourceId: string; fps?: number }> {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return { valid: false, error: 'Live viewing parameters must be a non-null object.' };
  }
  const record = params as Record<string, unknown>;
  if (typeof record.sourceId !== 'string' || !record.sourceId.trim()) {
    return { valid: false, error: 'sourceId must be a non-empty string.' };
  }
  const sourceId = record.sourceId.trim();
  if (sourceId.length > 256 || !/^(screen|window):[a-zA-Z0-9_\-:.]+$/.test(sourceId)) {
    return { valid: false, error: 'Invalid desktop capture sourceId format.' };
  }

  let fps: number | undefined = undefined;
  if ('fps' in record && record.fps !== undefined && record.fps !== null) {
    if (typeof record.fps !== 'number' || !Number.isFinite(record.fps)) {
      return { valid: false, error: 'fps must be a finite number between 1 and 5.' };
    }
    if (record.fps < 1 || record.fps > 5) {
      return { valid: false, error: 'fps must be between 1 and 5.' };
    }
    fps = Math.round(record.fps);
  }

  return { valid: true, value: { sourceId, fps } };
}

const VALID_VISION_PRESETS = new Set([
  'general_summary',
  'explain_app',
  'extract_text',
  'find_errors',
  'explain_code',
  'explain_diagram',
  'ui_analysis',
  'custom',
]);

/**
 * Validates vision analysis request parameters (M2.2).
 */
export function validateVisionAnalyzeParams(params: unknown): ValidationResult<{
  requestId?: string;
  presetId?: any;
  prompt?: string;
  sourceId?: string;
  useLatestLiveFrame?: boolean;
  timeoutMs?: number;
}> {
  if (params === undefined || params === null) {
    return { valid: true, value: {} };
  }
  if (typeof params !== 'object' || Array.isArray(params)) {
    return { valid: false, error: 'Vision analysis parameters must be an object.' };
  }
  const record = params as Record<string, unknown>;

  let requestId: string | undefined = undefined;
  if ('requestId' in record && record.requestId !== undefined && record.requestId !== null) {
    const reqRes = validateRequestId(record.requestId);
    if (!reqRes.valid) return { valid: false, error: reqRes.error };
    requestId = reqRes.value;
  }

  let presetId: any = undefined;
  if ('presetId' in record && record.presetId !== undefined && record.presetId !== null) {
    if (typeof record.presetId !== 'string' || !VALID_VISION_PRESETS.has(record.presetId)) {
      return { valid: false, error: 'Invalid vision presetId.' };
    }
    presetId = record.presetId;
  }

  let prompt: string | undefined = undefined;
  if ('prompt' in record && record.prompt !== undefined && record.prompt !== null) {
    if (typeof record.prompt !== 'string') {
      return { valid: false, error: 'prompt must be a string.' };
    }
    if (record.prompt.length > 4000) {
      return { valid: false, error: 'prompt exceeds maximum length of 4000 characters.' };
    }
    prompt = record.prompt.trim();
  }

  let sourceId: string | undefined = undefined;
  if ('sourceId' in record && record.sourceId !== undefined && record.sourceId !== null && record.sourceId !== '') {
    if (typeof record.sourceId !== 'string') {
      return { valid: false, error: 'sourceId must be a string.' };
    }
    const clean = record.sourceId.trim();
    if (clean.length > 256 || !/^(screen|window):[a-zA-Z0-9_\-:.]+$/.test(clean)) {
      return { valid: false, error: 'Invalid capture sourceId format.' };
    }
    sourceId = clean;
  }

  let useLatestLiveFrame: boolean | undefined = undefined;
  if ('useLatestLiveFrame' in record && record.useLatestLiveFrame !== undefined) {
    if (typeof record.useLatestLiveFrame !== 'boolean') {
      return { valid: false, error: 'useLatestLiveFrame must be a boolean.' };
    }
    useLatestLiveFrame = record.useLatestLiveFrame;
  }

  let timeoutMs: number | undefined = undefined;
  if ('timeoutMs' in record && record.timeoutMs !== undefined && record.timeoutMs !== null) {
    if (typeof record.timeoutMs !== 'number' || !Number.isFinite(record.timeoutMs) || record.timeoutMs < 1000 || record.timeoutMs > 600000) {
      return { valid: false, error: 'timeoutMs must be a number between 1000 and 600000.' };
    }
    timeoutMs = Math.round(record.timeoutMs);
  }

  return { valid: true, value: { requestId, presetId, prompt, sourceId, useLatestLiveFrame, timeoutMs } };
}

/**
 * Validates incoming MasterOrchestrator execution requests (M3.1).
 * Strips/rejects oversized histories and image data to keep renderer -> main IPC strictly bounded.
 */
export function validateOrchestratorRunParams(params: unknown): ValidationResult<{
  requestId: string;
  conversationId?: string;
  userText: string;
  conversationSnapshot?: {
    conversationId: string;
    title?: string;
    selectedModel?: string;
    messages: Array<{
      id: string;
      role: 'user' | 'assistant' | 'system';
      content: string;
      timestamp: number;
      hasScreenshot?: boolean;
    }>;
    totalMessageCount?: number;
    capturedAt: number;
  };
  captureId?: string;
  sourceId?: string;
  presetId?: any;
  timeoutMs?: number;
}> {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return { valid: false, error: 'Orchestrator parameters must be a non-null object.' };
  }

  const record = params as Record<string, unknown>;
  const reqRes = validateRequestId(record.requestId);
  if (!reqRes.valid || !reqRes.value) {
    return { valid: false, error: reqRes.error };
  }

  if (typeof record.userText !== 'string' || !record.userText.trim()) {
    return { valid: false, error: 'userText must be a non-empty string.' };
  }
  if (record.userText.length > 16000) {
    return { valid: false, error: 'userText exceeds maximum length of 16000 characters.' };
  }
  const userText = record.userText.trim();

  let conversationId: string | undefined;
  if ('conversationId' in record && record.conversationId !== undefined && record.conversationId !== null) {
    if (typeof record.conversationId !== 'string' || record.conversationId.length > 128) {
      return { valid: false, error: 'conversationId must be a string up to 128 characters.' };
    }
    conversationId = record.conversationId.trim() || undefined;
  }

  let captureId: string | undefined;
  if ('captureId' in record && record.captureId !== undefined && record.captureId !== null) {
    const capRes = validateRequestId(record.captureId);
    if (!capRes.valid) return { valid: false, error: `Invalid captureId: ${capRes.error}` };
    captureId = capRes.value;
  }

  let sourceId: string | undefined;
  if ('sourceId' in record && record.sourceId !== undefined && record.sourceId !== null && record.sourceId !== '') {
    if (typeof record.sourceId !== 'string') {
      return { valid: false, error: 'sourceId must be a string.' };
    }
    const clean = record.sourceId.trim();
    if (clean.length > 256 || !/^(screen|window):[a-zA-Z0-9_\-:.]+$/.test(clean)) {
      return { valid: false, error: 'Invalid capture sourceId format.' };
    }
    sourceId = clean;
  }

  let presetId: any;
  if ('presetId' in record && record.presetId !== undefined && record.presetId !== null) {
    if (typeof record.presetId !== 'string' || !VALID_VISION_PRESETS.has(record.presetId)) {
      return { valid: false, error: 'Invalid presetId.' };
    }
    presetId = record.presetId;
  }

  let timeoutMs: number | undefined;
  if ('timeoutMs' in record && record.timeoutMs !== undefined && record.timeoutMs !== null) {
    if (
      typeof record.timeoutMs !== 'number' ||
      !Number.isFinite(record.timeoutMs) ||
      record.timeoutMs < 1000 ||
      record.timeoutMs > 600000
    ) {
      return { valid: false, error: 'timeoutMs must be a finite number between 1000 and 600000.' };
    }
    timeoutMs = Math.round(record.timeoutMs);
  }

  let conversationSnapshot:
    | {
        conversationId: string;
        title?: string;
        selectedModel?: string;
        messages: Array<{
          id: string;
          role: 'user' | 'assistant' | 'system';
          content: string;
          timestamp: number;
          hasScreenshot?: boolean;
        }>;
        totalMessageCount?: number;
        capturedAt: number;
      }
    | undefined;

  if ('conversationSnapshot' in record && record.conversationSnapshot !== undefined && record.conversationSnapshot !== null) {
    const snap = record.conversationSnapshot as Record<string, unknown>;
    if (typeof snap !== 'object' || Array.isArray(snap)) {
      return { valid: false, error: 'conversationSnapshot must be an object.' };
    }
    if (typeof snap.conversationId !== 'string' || !snap.conversationId.trim() || snap.conversationId.length > 128) {
      return { valid: false, error: 'conversationSnapshot.conversationId must be a non-empty string <= 128 chars.' };
    }
    if (!Array.isArray(snap.messages) || snap.messages.length > 100) {
      return { valid: false, error: 'conversationSnapshot.messages must be an array of at most 100 items.' };
    }

    const sanitizedMessages: Array<{
      id: string;
      role: 'user' | 'assistant' | 'system';
      content: string;
      timestamp: number;
      hasScreenshot?: boolean;
    }> = [];

    for (const item of snap.messages) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return { valid: false, error: 'Invalid message item inside conversationSnapshot.' };
      }
      const m = item as Record<string, unknown>;
      if (m.role !== 'user' && m.role !== 'assistant' && m.role !== 'system') {
        return { valid: false, error: 'Invalid message role inside conversationSnapshot.' };
      }
      if (typeof m.content !== 'string' || m.content.length > 16000) {
        return { valid: false, error: 'conversationSnapshot message content must be a string <= 16000 chars.' };
      }
      if ('images' in m || 'screenshotPreview' in m) {
        return { valid: false, error: 'Image payloads are not permitted inside conversationSnapshot messages.' };
      }
      sanitizedMessages.push({
        id: typeof m.id === 'string' && m.id.trim() ? m.id.trim().slice(0, 128) : `msg-${sanitizedMessages.length}`,
        role: m.role,
        content: m.content,
        timestamp: typeof m.timestamp === 'number' && Number.isFinite(m.timestamp) ? m.timestamp : 0,
        hasScreenshot: typeof m.hasScreenshot === 'boolean' ? m.hasScreenshot : false,
      });
    }

    conversationSnapshot = {
      conversationId: snap.conversationId.trim(),
      title: typeof snap.title === 'string' ? snap.title.slice(0, 120) : undefined,
      selectedModel: typeof snap.selectedModel === 'string' ? snap.selectedModel.slice(0, 128) : undefined,
      messages: sanitizedMessages,
      totalMessageCount:
        typeof snap.totalMessageCount === 'number' && Number.isFinite(snap.totalMessageCount)
          ? Math.max(0, Math.round(snap.totalMessageCount))
          : undefined,
      capturedAt:
        typeof snap.capturedAt === 'number' && Number.isFinite(snap.capturedAt)
          ? snap.capturedAt
          : Date.now(),
    };
  }

  return {
    valid: true,
    value: {
      requestId: reqRes.value,
      conversationId,
      userText,
      conversationSnapshot,
      captureId,
      sourceId,
      presetId,
      timeoutMs,
    },
  };
}

/**
 * Validates MasterOrchestrator cancellation payloads (M3.1).
 */
export function validateOrchestratorCancelParams(
  params: unknown
): ValidationResult<{ requestId: string; reason?: string }> {
  if (typeof params === 'string') {
    const reqRes = validateRequestId(params);
    if (!reqRes.valid || !reqRes.value) {
      return { valid: false, error: reqRes.error };
    }
    return { valid: true, value: { requestId: reqRes.value } };
  }

  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return { valid: false, error: 'Cancellation payload must be a requestId string or object.' };
  }

  const record = params as Record<string, unknown>;
  const reqRes = validateRequestId(record.requestId);
  if (!reqRes.valid || !reqRes.value) {
    return { valid: false, error: reqRes.error };
  }

  let reason: string | undefined;
  if ('reason' in record && record.reason !== undefined && record.reason !== null) {
    if (typeof record.reason !== 'string' || record.reason.length > 256) {
      return { valid: false, error: 'Cancellation reason must be a string <= 256 characters.' };
    }
    reason = record.reason.trim() || undefined;
  }

  return { valid: true, value: { requestId: reqRes.value, reason } };
}

/**
 * Validates MasterOrchestrator feature-flag toggle payloads (M3.5).
 */
export function validateOrchestratorSetEnabledParams(
  params: unknown
): ValidationResult<{ enabled: boolean }> {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return { valid: false, error: 'Orchestrator toggle parameters must be an object.' };
  }

  const record = params as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.some((k) => k !== 'enabled')) {
    return { valid: false, error: 'Unexpected property in orchestrator toggle payload.' };
  }

  if (typeof record.enabled !== 'boolean') {
    return { valid: false, error: 'Orchestrator enabled flag must be a boolean.' };
  }

  return { valid: true, value: { enabled: record.enabled } };
}


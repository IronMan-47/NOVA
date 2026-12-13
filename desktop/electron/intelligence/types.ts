import type { OllamaChatMessage, OllamaChunk } from '../../src/services/ollama/types';

export type ModelCapability = 'text' | 'vision' | 'reasoning' | 'tool_calling';

export interface ModelCapabilityProfile {
  supportsVision: boolean;
  supportsTools: boolean;
  supportsReasoning: boolean;
  supportsStreaming: boolean;
  contextWindow?: number;
  capabilities: ModelCapability[];
}

export interface ModelDescriptor {
  id: string;
  name: string;
  providerId: string;
  size?: number;
  modifiedAt?: string;
  digest?: string;
  capabilities: ModelCapability[];
  contextWindow?: number;
  parameterSize?: string;
  quantizationLevel?: string;
  family?: string;
  details?: Record<string, any>;
}

export interface InferenceMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  images?: string[]; // base64 encoded images
}

export interface InferenceParams {
  requestId: string;
  messages: InferenceMessage[];
  model?: string;
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  captureId?: string;
  options?: Record<string, any>;
}

export interface InferenceChunk {
  requestId: string;
  model?: string;
  content: string;
  done: boolean;
  done_reason?: string;
  total_duration?: number;
  eval_count?: number;
  error?: string;
}

export interface InferenceResult {
  text: string;
  model?: string;
  totalDuration?: number;
  evalCount?: number;
  error?: string;
}

export interface EngineHealth {
  ok: boolean;
  version?: string;
  error?: string;
  latencyMs?: number;
}

export interface ProviderDescriptor {
  id: string;
  name: string;
  description: string;
  isLocal: boolean;
  defaultEndpoint: string;
  configuredEndpoint: string;
  isAvailable: boolean;
  status: 'CONNECTED' | 'DISCONNECTED' | 'CONNECTING' | 'ERROR';
  version?: string;
  supportedProtocols: ('ollama' | 'openai')[];
}

/**
 * Provider-independent InferenceEngine contract.
 * Standardizes generate, stream, health, model listing, and cancellation
 * across all local inference engines.
 */
export interface InferenceEngine {
  readonly providerId: string;
  readonly name: string;
  readonly defaultEndpoint: string;

  getEndpoint(): string;
  setEndpoint(endpoint: string): { ok: boolean; error?: string };
  checkHealth(customEndpoint?: string): Promise<EngineHealth>;
  listModels(customEndpoint?: string): Promise<ModelDescriptor[]>;
  /**
   * Initiates streaming chat generation.
   * SEMANTICS:
   * Returns a Promise resolving to `{ started: true }` immediately after the HTTP connection
   * and stream reader are successfully established. The actual stream lifecycle (token chunks,
   * terminal done flag, metrics, or stream errors) is delivered asynchronously through the
   * provided `onChunk` callback.
   * If connection initialization fails (e.g. invalid endpoint, network unreachable, HTTP error),
   * returns `{ started: false, error: '...' }` without invoking `onChunk`.
   */
  streamChat(
    params: InferenceParams,
    onChunk: (chunk: InferenceChunk) => void
  ): Promise<{ started: boolean; error?: string }>;
  generate(params: InferenceParams): Promise<InferenceResult>;
  abort(requestId: string): void;
  abortAll(): void;
  getActiveRequestCount(): number;
}

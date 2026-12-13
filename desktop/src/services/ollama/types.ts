export type OllamaStatus =
  | 'CONNECTING'
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'GENERATING'
  | 'ERROR'
  | 'MODEL NOT AVAILABLE';

export interface OllamaModelDetails {
  parent_model?: string;
  format?: string;
  family?: string;
  families?: string[];
  parameter_size?: string;
  quantization_level?: string;
}

export interface OllamaModel {
  name: string;
  model: string;
  modified_at?: string;
  size?: number;
  digest?: string;
  details?: OllamaModelDetails;
}

export interface OllamaConfig {
  endpoint: string;
  selectedModel: string;
  systemPrompt: string;
  temperature?: number;
}

export interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  images?: string[];
}

export interface OllamaChunk {
  requestId: string;
  model?: string;
  content: string;
  done: boolean;
  done_reason?: string;
  error?: string;
  total_duration?: number;
  eval_count?: number;
}

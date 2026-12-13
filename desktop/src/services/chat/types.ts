import type {
  AgentName,
  ExecutionStatus,
  OrchestratorIntentType,
  TaskPlanExecutionMode,
  TaskStepAvailability,
} from '../../types/orchestrator';

export type AssistantState =
  | 'idle'
  | 'thinking'
  | 'responding'
  | 'listening'
  | 'transcribing'
  | 'summarizing'
  | 'speaking';

export interface ResponseMetrics {
  requestStartMs?: number;
  firstTokenMs?: number;
  spokenReadyMs?: number;
  piperDurationMs?: number;
  playbackStartMs?: number;
  totalDurationMs?: number;
  ollamaRequestCount?: number;
}

export type OrchestrationPhase =
  | 'planning'
  | 'executing'
  | 'synthesizing'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'timed_out';

export interface OrchestrationStepView {
  stepId: string;
  sequence: number;
  agent: AgentName;
  description: string;
  status: ExecutionStatus;
  executionAvailability: TaskStepAvailability;
  statusMessage?: string;
  durationMs?: number;
  warning?: string;
  error?: string;
}

export interface OrchestrationEventView {
  stage: string;
  message: string;
  elapsedMs: number;
}

export interface OrchestrationMessageMeta {
  requestId: string;
  phase: OrchestrationPhase;
  stageLabel: string;
  status: ExecutionStatus;
  intent?: OrchestratorIntentType;
  executionMode?: TaskPlanExecutionMode;
  requiresVisionCapture?: boolean;
  retryUserText?: string;
  steps: OrchestrationStepView[];
  events: OrchestrationEventView[];
  warnings: string[];
  sources: Array<{ title: string; url: string }>;
  modelsUsed: string[];
  durationMs?: number;
  usedModel?: boolean;
  usedFallback?: boolean;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  status?: 'sending' | 'streaming' | 'complete' | 'error';
  hasScreenshot?: boolean;
  screenshotPreview?: string;
  spokenSummary?: string;
  metrics?: ResponseMetrics;
  orchestration?: OrchestrationMessageMeta;
}

export interface ChatAdapter {
  name: string;
  isMock: boolean;
  description: string;
  sendMessage(
    messages: Message[],
    onChunk?: (chunk: string) => void,
    options?: {
      requestId?: string;
      model?: string;
      abortSignal?: AbortSignal;
      systemPrompt?: string;
      captureId?: string;
    }
  ): Promise<string>;
  abort?(requestId?: string): void;
}

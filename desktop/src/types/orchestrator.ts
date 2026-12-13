import type { ModelCapability, ModelCapabilityProfile } from '../../electron/intelligence/types';
import type { VisionPresetId } from './perception';

export type AgentName =
  | 'research'
  | 'coding'
  | 'vision'
  | 'desktop_context'
  | 'synthesizer';

export type OrchestratorIntentType =
  | 'conversation'
  | 'research'
  | 'coding'
  | 'vision'
  | 'desktop_context'
  | 'multi_step'
  | 'action_proposal'
  | 'unsupported_or_ambiguous';

export type ExecutionStatus =
  | 'received'
  | 'pending'
  | 'queued'
  | 'running'
  | 'completed'
  | 'partially_completed'
  | 'deferred'
  | 'requires_confirmation'
  | 'failed'
  | 'cancelled'
  | 'timed_out'
  | 'skipped';

export interface IntentDecision {
  intent: OrchestratorIntentType;
  confidence: number;
  rationale: string;
  suggestedAgents: AgentName[];
  requiresVision: boolean;
  isMultiStep: boolean;
  classifiedBy: 'deterministic' | 'hybrid';
  preservedUserText?: string;
  matchedRouter?: 'desktop' | 'mcp' | 'info' | 'vision' | 'desktop_context' | 'coding' | 'none';
  clarificationPrompt?: string;
}

export interface OrchestratorConversationMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  hasScreenshot?: boolean;
}

export interface ConversationContextSnapshot {
  conversationId: string;
  title?: string;
  selectedModel?: string;
  messages: OrchestratorConversationMessage[];
  totalMessageCount?: number;
  capturedAt: number;
}

export type OrchestratorMetadataValue = string | number | boolean;

export interface OrchestratorRequest {
  requestId: string;
  conversationId?: string;
  userText: string;
  conversationSnapshot?: ConversationContextSnapshot;
  captureId?: string;
  sourceId?: string;
  presetId?: VisionPresetId;
  timeoutMs?: number;
  metadata?: Record<string, OrchestratorMetadataValue>;
}

export type TaskPlanStatus =
  | 'ready'
  | 'requires_clarification'
  | 'plan_only'
  | 'partial_execution'
  | 'rejected';

export type TaskPlanExecutionMode =
  | 'existing_handler'
  | 'specialist_sequential'
  | 'plan_only';

export type TaskStepAvailability =
  | 'available'
  | 'deferred_agent'
  | 'requires_confirmation'
  | 'unsupported';

export type TaskStepSafetyLevel =
  | 'read_only'
  | 'propose_only'
  | 'requires_confirmation'
  | 'restricted_destructive';

export type TaskStepAction =
  | 'respond_conversational'
  | 'analyze_screen'
  | 'inspect_desktop_context'
  | 'research_query'
  | 'coding_assist'
  | 'propose_desktop_action'
  | 'restricted_destructive_action'
  | 'clarify_request';

export interface TaskPlanStep {
  stepId: string;
  sequence: number;
  agent: AgentName;
  action: TaskStepAction;
  description: string;
  dependsOn: string[];
  inputReferences: string[];
  requiredCapabilities: ModelCapability[];
  safetyLevel: TaskStepSafetyLevel;
  executionAvailability: TaskStepAvailability;
  status: ExecutionStatus;
  timeoutMs: number;
}

export interface TaskPlan {
  planId: string;
  requestId: string;
  status: TaskPlanStatus;
  executionMode: TaskPlanExecutionMode;
  summary: string;
  steps: TaskPlanStep[];
  warnings: string[];
  clarificationPrompt?: string;
  createdAt: number;
  totalEstimatedTimeoutMs: number;
}

export interface TaskPlanValidationResult {
  valid: boolean;
  errors: string[];
}

export interface TaskStep {
  stepId: string;
  agent: AgentName;
  objective: string;
  dependsOn: string[];
  requiredCapability: ModelCapability;
  status: ExecutionStatus;
  timeoutMs?: number;
}

export type ProposedAction =
  | {
      actionId: string;
      type: 'open_app';
      title: string;
      description: string;
      appName: string;
      requiresConfirmation: true;
      approved: false;
      safetyNote: string;
    }
  | {
      actionId: string;
      type: 'close_app';
      title: string;
      description: string;
      appName: string;
      requiresConfirmation: true;
      approved: false;
      safetyNote: string;
    }
  | {
      actionId: string;
      type: 'draft_email';
      title: string;
      description: string;
      recipientHint?: string;
      subjectHint?: string;
      requiresConfirmation: true;
      approved: false;
      safetyNote: string;
    }
  | {
      actionId: string;
      type: 'run_search';
      title: string;
      description: string;
      query: string;
      requiresConfirmation: true;
      approved: false;
      safetyNote: string;
    }
  | {
      actionId: string;
      type: 'code_patch';
      title: string;
      description: string;
      targetFileHint?: string;
      patchPreview: string;
      requiresConfirmation: true;
      approved: false;
      safetyNote: string;
    }
  | {
      actionId: string;
      type: 'inspect_window';
      title: string;
      description: string;
      sourceName?: string;
      requiresConfirmation: true;
      approved: false;
      safetyNote: string;
    };

export type UntrustedDataSource = 'ocr' | 'ui_label' | 'mcp_email' | 'web_search' | 'external_tool';

export interface UntrustedTextEnvelope {
  source: UntrustedDataSource;
  label: string;
  sanitizedText: string;
  rawLength: number;
  truncated: boolean;
  redactedCount: number;
  injectionFlagged: boolean;
}

export interface SanitizedToolSummary {
  toolName: string;
  serverId?: string;
  status: 'ok' | 'error' | 'skipped';
  summary: UntrustedTextEnvelope;
  recordedAt: number;
}

export interface BoundedPerceptionSummary {
  captureId: string | null;
  sessionId?: string | null;
  capturedAt: number;
  sourceType: 'screen' | 'window';
  sourceName: string | null;
  applicationName: string | null;
  windowTitle: string | null;
  screenDimensions?: { width: number; height: number };
  screenDiffSummary?: string;
  uiaElementLabels: UntrustedTextEnvelope[];
  ocrExcerpt?: UntrustedTextEnvelope;
  visionAnalysisExcerpt?: string;
  visionModel?: string;
}

export interface AgentResult {
  agent: AgentName;
  action?: TaskStepAction;
  status: ExecutionStatus;
  summary: string;
  facts: string[];
  warnings: string[];
  error?: string;
  proposedActions: ProposedAction[];
  sources?: Array<{ title: string; url: string }>;
  modelUsed?: string;
  providerId?: string;
  startedAt: number;
  completedAt: number;
  durationMs: number;
}

export interface TaskStepResult {
  stepId: string;
  agent: AgentName;
  status: ExecutionStatus;
  agentResult?: AgentResult;
  error?: string;
  durationMs: number;
}

export interface SharedExecutionContext {
  requestId: string;
  conversationId: string;
  userText: string;
  createdAt: number;
  charBudget: number;
  usedChars: number;
  truncatedSections: string[];
  recentMessages: OrchestratorConversationMessage[];
  personalProfileSummary?: string;
  perception?: BoundedPerceptionSummary;
  toolSummaries: SanitizedToolSummary[];
  agentResults: Record<string, AgentResult>;
  errors: string[];
  warnings: string[];
}

export interface AgentContext {
  requestId: string;
  stepId: string;
  objective: string;
  userText: string;
  captureId?: string;
  sourceId?: string;
  presetId?: VisionPresetId;
  timeoutMs?: number;
  conversationTail: ReadonlyArray<OrchestratorConversationMessage>;
  personalProfileSummary?: string;
  perception?: Readonly<BoundedPerceptionSummary>;
  priorAgentResults: Readonly<Record<string, AgentResult>>;
  toolSummaries: ReadonlyArray<SanitizedToolSummary>;
  abortSignal?: AbortSignal;
}

export interface SpecialistAgent {
  readonly name: AgentName;
  readonly supportedActions: ReadonlyArray<TaskStepAction>;
  canExecute(step: TaskPlanStep): boolean;
  execute(
    step: TaskPlanStep,
    context: AgentContext,
    signal: AbortSignal
  ): Promise<AgentResult>;
}

export type OrchestratorProgressEvent =
  | {
      stage:
        | 'idle'
        | 'received'
        | 'classifying'
        | 'context_assembly'
        | 'building_context'
        | 'routing'
        | 'planning'
        | 'running'
        | 'synthesizing';
      requestId: string;
      message: string;
      elapsedMs: number;
      partialText?: string;
      taskPlan?: TaskPlan;
      intentSummary?: {
        intent: OrchestratorIntentType;
        requiresVision: boolean;
        isMultiStep: boolean;
      };
    }
  | {
      stage: 'queued';
      requestId: string;
      message: string;
      elapsedMs: number;
      queuePosition: number;
    }
  | {
      stage: 'running_step';
      requestId: string;
      stepId: string;
      agent: AgentName;
      message: string;
      elapsedMs: number;
      partialText?: string;
      stepStatus?: ExecutionStatus;
      durationMs?: number;
      error?: string;
      warning?: string;
    }
  | {
      stage: 'completed' | 'failed' | 'cancelled' | 'timed_out';
      requestId: string;
      message: string;
      elapsedMs: number;
      error?: string;
      durationMs?: number;
    };

export interface OrchestratorStatusSnapshot {
  enabled: boolean;
  activeRequestId: string | null;
  activeRequestIds: string[];
  scheduler: SchedulerStatusSnapshot;
}

export interface CancellationInfo {
  cancelled: boolean;
  reason?: string;
  cancelledAt?: number;
}

export interface IncompleteStepInfo {
  stepId: string;
  agent: AgentName;
  status: ExecutionStatus;
  reason?: string;
}

export interface SynthesisResult {
  status: ExecutionStatus;
  finalResponse: string;
  spokenSummary?: string;
  usedModel: boolean;
  usedFallback: boolean;
  model?: string;
  warnings: string[];
  sources: Array<{ title: string; url: string }>;
  incompleteSteps: IncompleteStepInfo[];
}

export interface OrchestratorResult {
  ok: boolean;
  requestId: string;
  conversationId?: string;
  status: ExecutionStatus;
  intent?: IntentDecision;
  taskPlan?: TaskPlan;
  steps: TaskStepResult[];
  finalResponse: string;
  spokenSummary?: string;
  synthesis?: SynthesisResult;
  proposedActions: ProposedAction[];
  errors: string[];
  warnings: string[];
  cancellation: CancellationInfo;
  startedAt: number;
  completedAt: number;
  durationMs: number;
  modelsUsed: string[];
}

export interface ModelRoutingDecision {
  ok: boolean;
  requestedCapability: ModelCapability;
  model?: string;
  providerId?: string;
  capabilities?: ModelCapabilityProfile;
  reason?: string;
}

export type SchedulerTaskKind = 'planning' | 'text' | 'vision' | 'synthesis';

export interface SchedulerStatusSnapshot {
  activeTask: {
    taskId: string;
    requestId: string;
    kind: SchedulerTaskKind;
    startedAt: number;
  } | null;
  queuedCount: number;
  queuedTaskIds: string[];
  completedCount: number;
  cancelledCount: number;
  failedCount: number;
  timedOutCount: number;
}

import type { ModelCapability } from '../intelligence/types';
import { DesktopCommandRouter } from '../../src/services/desktop/desktopCommandRouter';
import type {
  AgentName,
  IntentDecision,
  OrchestratorRequest,
  SharedExecutionContext,
  TaskPlan,
  TaskPlanStep,
  TaskPlanValidationResult,
  TaskStepAction,
  TaskStepAvailability,
  TaskStepSafetyLevel,
} from '../../src/types/orchestrator';

export const MAX_TASK_PLAN_STEPS = 4;
export const MIN_STEP_TIMEOUT_MS = 1_000;
export const MAX_STEP_TIMEOUT_MS = 600_000;

export const DEFAULT_PLAN_TEXT_TIMEOUT_MS = 120_000;
export const DEFAULT_PLAN_VISION_TIMEOUT_MS = 300_000;
export const DEFAULT_PLAN_DEFERRED_STEP_TIMEOUT_MS = 45_000;

const UNTRUSTED_ENVELOPE_REGEX =
  /<UNTRUSTED_EXTERNAL_CONTENT[^>]*>[\s\S]*?<\/UNTRUSTED_EXTERNAL_CONTENT>|<USER_CONTEXT[^>]*>[\s\S]*?<\/USER_CONTEXT>/gi;

const DESTRUCTIVE_TEXT_PATTERN =
  /\b(?:delete|remove|wipe|erase|format|uninstall|destroy|purge|rm\s+-rf)\b/i;

const VALID_CAPABILITIES = new Set<ModelCapability>([
  'text',
  'vision',
  'reasoning',
  'tool_calling',
]);

const VALID_SAFETY_LEVELS = new Set<TaskStepSafetyLevel>([
  'read_only',
  'propose_only',
  'requires_confirmation',
  'restricted_destructive',
]);

const ALLOWED_AGENT_ACTIONS: Record<AgentName, Set<TaskStepAction>> = {
  synthesizer: new Set(['respond_conversational', 'clarify_request']),
  vision: new Set(['analyze_screen']),
  desktop_context: new Set([
    'inspect_desktop_context',
    'propose_desktop_action',
    'restricted_destructive_action',
  ]),
  research: new Set(['research_query', 'propose_desktop_action']),
  coding: new Set(['coding_assist']),
};

// In M3.3, vision, desktop_context, and research specialist agents are implemented.
// Coding remains deferred until its specialist milestone.
const DEFERRED_SPECIALIST_AGENTS = new Set<AgentName>(['coding']);

/**
 * Strictly validates a structured TaskPlan for safety, schema compliance,
 * dependency acyclicity, sequential ordering, capability alignment, and bounded timeouts.
 */
export function validateTaskPlan(plan: TaskPlan): TaskPlanValidationResult {
  const errors: string[] = [];

  if (!plan || typeof plan !== 'object') {
    return { valid: false, errors: ['TaskPlan must be a non-null object.'] };
  }
  if (!plan.planId || typeof plan.planId !== 'string' || !plan.planId.trim()) {
    errors.push('TaskPlan requires a non-empty planId.');
  }
  if (!plan.requestId || typeof plan.requestId !== 'string' || !plan.requestId.trim()) {
    errors.push('TaskPlan requires a non-empty requestId.');
  }
  if (!Array.isArray(plan.steps)) {
    errors.push('TaskPlan.steps must be an array.');
    return { valid: false, errors };
  }

  if (plan.steps.length > MAX_TASK_PLAN_STEPS) {
    errors.push(`TaskPlan exceeds maximum step limit (${MAX_TASK_PLAN_STEPS}).`);
  }

  if (plan.steps.length === 0 && plan.status === 'ready') {
    errors.push('Empty TaskPlan cannot claim status "ready".');
  }

  const seenStepIds = new Set<string>();
  const stepIndexMap = new Map<string, number>();

  for (let i = 0; i < plan.steps.length; i++) {
    const step = plan.steps[i];
    if (!step || typeof step !== 'object') {
      errors.push(`Step at index ${i} must be an object.`);
      continue;
    }

    if (!step.stepId || typeof step.stepId !== 'string' || !step.stepId.trim()) {
      errors.push(`Step at index ${i} is missing a non-empty stepId.`);
    } else if (seenStepIds.has(step.stepId)) {
      errors.push(`Duplicate stepId "${step.stepId}" detected.`);
    } else {
      seenStepIds.add(step.stepId);
      stepIndexMap.set(step.stepId, i);
    }

    if (step.sequence !== i + 1) {
      errors.push(`Step "${step.stepId || i}" has invalid sequence ${step.sequence}; expected ${i + 1}.`);
    }

    const allowedActions = ALLOWED_AGENT_ACTIONS[step.agent];
    if (!allowedActions) {
      errors.push(`Unsupported agent "${String(step.agent)}" in step "${step.stepId}".`);
    } else if (!allowedActions.has(step.action)) {
      errors.push(`Invalid agent/action combination "${step.agent}:${step.action}" in step "${step.stepId}".`);
    }

    if (!Array.isArray(step.requiredCapabilities) || step.requiredCapabilities.length === 0) {
      errors.push(`Step "${step.stepId}" must declare at least one requiredCapability.`);
    } else {
      for (const cap of step.requiredCapabilities) {
        if (!VALID_CAPABILITIES.has(cap)) {
          errors.push(`Invalid capability "${String(cap)}" in step "${step.stepId}".`);
        }
      }
      if (step.action === 'analyze_screen' && !step.requiredCapabilities.includes('vision')) {
        errors.push(`Vision step "${step.stepId}" must require "vision" capability.`);
      }
    }

    if (!VALID_SAFETY_LEVELS.has(step.safetyLevel)) {
      errors.push(`Invalid safetyLevel "${String(step.safetyLevel)}" in step "${step.stepId}".`);
    }

    const looksDestructive =
      step.action === 'restricted_destructive_action' ||
      step.safetyLevel === 'restricted_destructive' ||
      DESTRUCTIVE_TEXT_PATTERN.test(step.description || '');
    if (looksDestructive && step.safetyLevel === 'read_only') {
      errors.push(`Destructive step "${step.stepId}" cannot be classified as "read_only".`);
    }
    if (step.safetyLevel === 'restricted_destructive' && step.executionAvailability === 'available') {
      errors.push(`Restricted destructive step "${step.stepId}" cannot be marked "available".`);
    }

    if (
      typeof step.timeoutMs !== 'number' ||
      !Number.isFinite(step.timeoutMs) ||
      step.timeoutMs < MIN_STEP_TIMEOUT_MS ||
      step.timeoutMs > MAX_STEP_TIMEOUT_MS
    ) {
      errors.push(
        `Step "${step.stepId}" timeoutMs (${String(step.timeoutMs)}) must be between ${MIN_STEP_TIMEOUT_MS} and ${MAX_STEP_TIMEOUT_MS}.`
      );
    }

    // M3.2 invariant: unimplemented specialist agents cannot be marked executable/available
    if (DEFERRED_SPECIALIST_AGENTS.has(step.agent) && step.executionAvailability === 'available') {
      errors.push(
        `Unimplemented specialist agent "${step.agent}" in step "${step.stepId}" cannot be marked "available".`
      );
    }

    if (step.status === 'completed' && step.executionAvailability !== 'available') {
      errors.push(`Non-available step "${step.stepId}" cannot be marked "completed".`);
    }

    if (plan.executionMode === 'existing_handler' && step.executionAvailability !== 'available') {
      errors.push(
        `Plan in "existing_handler" mode cannot contain non-available step "${step.stepId}" (${step.executionAvailability}).`
      );
    }
  }

  // Dependency validation (missing refs, backward/topological order, explicit DFS cycle detection)
  const adjacency = new Map<string, string[]>();
  for (let i = 0; i < plan.steps.length; i++) {
    const step = plan.steps[i];
    if (!step?.stepId) continue;
    const deps = Array.isArray(step.dependsOn) ? step.dependsOn : [];
    adjacency.set(step.stepId, deps);

    for (const depId of deps) {
      if (depId === step.stepId) {
        errors.push(`Step "${step.stepId}" cannot depend on itself.`);
        continue;
      }
      const depIndex = stepIndexMap.get(depId);
      if (depIndex === undefined) {
        errors.push(`Step "${step.stepId}" depends on missing step "${depId}".`);
      } else if (depIndex > i) {
        errors.push(`Step "${step.stepId}" (index ${i}) cannot depend on later step "${depId}" (index ${depIndex}).`);
      }
    }
  }

  // Cycle detection via 3-color DFS
  const color = new Map<string, 'white' | 'gray' | 'black'>();
  for (const id of stepIndexMap.keys()) color.set(id, 'white');

  const dfs = (nodeId: string): boolean => {
    color.set(nodeId, 'gray');
    for (const dep of adjacency.get(nodeId) || []) {
      const c = color.get(dep);
      if (c === 'gray') return true;
      if (c === 'white' && dfs(dep)) return true;
    }
    color.set(nodeId, 'black');
    return false;
  };

  for (const id of stepIndexMap.keys()) {
    if (color.get(id) === 'white' && dfs(id)) {
      errors.push(`Circular dependency detected involving step "${id}".`);
      break;
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export interface CreatePlanParams {
  request: OrchestratorRequest;
  intent: IntentDecision;
  context?: SharedExecutionContext;
}

/**
 * M3.2 Deterministic TaskPlanner.
 *
 * Converts an OrchestratorRequest and IntentDecision into a validated,
 * bounded (1-4 steps), inspectable TaskPlan without calling any LLM.
 * Treats OCR, UIA labels, emails, and external envelopes strictly as untrusted data.
 */
export class TaskPlanner {
  public createPlan(params: CreatePlanParams): {
    plan: TaskPlan;
    validation: TaskPlanValidationResult;
  } {
    const { request, intent } = params;
    const createdAt = Date.now();
    const planId = `plan-${request.requestId}`;
    const cleanUserText = (request.userText || '').replace(UNTRUSTED_ENVELOPE_REGEX, '').trim();

    let plan: TaskPlan;

    if (intent.intent === 'unsupported_or_ambiguous') {
      plan = {
        planId,
        requestId: request.requestId,
        status: 'requires_clarification',
        executionMode: 'plan_only',
        summary: 'Request requires user clarification before planning or execution.',
        steps: [],
        warnings: [intent.rationale],
        clarificationPrompt:
          intent.clarificationPrompt || 'Could you clarify what action or question you mean?',
        createdAt,
        totalEstimatedTimeoutMs: 0,
      };
    } else if (intent.intent === 'conversation') {
      const step = this.makeStep({
        stepId: 'step-1',
        sequence: 1,
        agent: 'synthesizer',
        action: 'respond_conversational',
        description: 'Generate a conversational response using the configured text model.',
        dependsOn: [],
        inputReferences: ['user_request', 'conversation_tail'],
        requiredCapabilities: ['text'],
        safetyLevel: 'read_only',
        executionAvailability: 'available',
        timeoutMs: this.clampStepTimeout(request.timeoutMs, DEFAULT_PLAN_TEXT_TIMEOUT_MS),
      });

      plan = {
        planId,
        requestId: request.requestId,
        status: 'ready',
        executionMode: 'existing_handler',
        summary: 'Single-step conversational response via existing orchestrator handler.',
        steps: [step],
        warnings: [],
        createdAt,
        totalEstimatedTimeoutMs: step.timeoutMs,
      };
    } else if (intent.intent === 'vision') {
      const hasExplicitInput = Boolean(request.captureId || request.sourceId);
      const step = this.makeStep({
        stepId: 'step-1',
        sequence: 1,
        agent: 'vision',
        action: 'analyze_screen',
        description: hasExplicitInput
          ? 'Analyze the attached captured screen image or selected source using Qwen3-VL 8B.'
          : 'Analyze the screen once a captured screen or window frame is provided.',
        dependsOn: [],
        inputReferences: hasExplicitInput ? ['user_request', 'capture_frame'] : ['user_request'],
        requiredCapabilities: ['vision'],
        safetyLevel: 'read_only',
        executionAvailability: hasExplicitInput ? 'available' : 'requires_confirmation',
        timeoutMs: this.clampStepTimeout(request.timeoutMs, DEFAULT_PLAN_VISION_TIMEOUT_MS),
      });

      plan = {
        planId,
        requestId: request.requestId,
        status: hasExplicitInput ? 'ready' : 'plan_only',
        executionMode: request.captureId
          ? 'existing_handler'
          : request.sourceId
          ? 'specialist_sequential'
          : 'plan_only',
        summary: hasExplicitInput
          ? 'Single-step vision analysis via Qwen3-VL 8B.'
          : 'Vision analysis plan requires an attached captureId or selected sourceId before execution.',
        steps: [step],
        warnings: hasExplicitInput
          ? []
          : ['No captureId or sourceId attached; screen analysis cannot execute without a fresh capture frame.'],
        createdAt,
        totalEstimatedTimeoutMs: step.timeoutMs,
      };
    } else if (intent.intent === 'multi_step') {
      plan = this.buildMultiStepPlan(planId, request, intent, cleanUserText, createdAt);
    } else if (intent.intent === 'action_proposal') {
      plan = this.buildActionProposalPlan(planId, request, cleanUserText, createdAt);
    } else if (intent.intent === 'desktop_context') {
      const step = this.makeStep({
        stepId: 'step-1',
        sequence: 1,
        agent: 'desktop_context',
        action: 'inspect_desktop_context',
        description: 'Inspect active window, running applications, and latest perception metadata.',
        dependsOn: [],
        inputReferences: ['user_request', 'perception_snapshot'],
        requiredCapabilities: ['text'],
        safetyLevel: 'read_only',
        executionAvailability: 'available',
        timeoutMs: DEFAULT_PLAN_DEFERRED_STEP_TIMEOUT_MS,
      });

      plan = {
        planId,
        requestId: request.requestId,
        status: 'ready',
        executionMode: 'specialist_sequential',
        summary: 'Desktop context inspection via DesktopContextAgent (read-only).',
        steps: [step],
        warnings: [],
        createdAt,
        totalEstimatedTimeoutMs: step.timeoutMs,
      };
    } else if (intent.intent === 'research') {
      const step = this.makeStep({
        stepId: 'step-1',
        sequence: 1,
        agent: 'research',
        action: 'research_query',
        description: 'Query external weather, web search, or read-only MCP sources and summarize findings.',
        dependsOn: [],
        inputReferences: ['user_request'],
        requiredCapabilities: ['text'],
        safetyLevel: 'read_only',
        executionAvailability: 'available',
        timeoutMs: DEFAULT_PLAN_DEFERRED_STEP_TIMEOUT_MS,
      });

      plan = {
        planId,
        requestId: request.requestId,
        status: 'ready',
        executionMode: 'specialist_sequential',
        summary: 'External research via ResearchAgent (read-only).',
        steps: [step],
        warnings: [],
        createdAt,
        totalEstimatedTimeoutMs: step.timeoutMs,
      };
    } else {
      // Coding intent
      const step = this.makeStep({
        stepId: 'step-1',
        sequence: 1,
        agent: 'coding',
        action: 'coding_assist',
        description: 'Analyze code request or error details and draft a read-only explanation or patch proposal.',
        dependsOn: [],
        inputReferences: ['user_request', 'conversation_tail'],
        requiredCapabilities: ['text'],
        safetyLevel: 'propose_only',
        executionAvailability: 'deferred_agent',
        timeoutMs: DEFAULT_PLAN_TEXT_TIMEOUT_MS,
      });

      plan = {
        planId,
        requestId: request.requestId,
        status: 'plan_only',
        executionMode: 'plan_only',
        summary: 'Coding assistance plan (code execution specialist is not enabled in this release).',
        steps: [step],
        warnings: ['Code execution specialist is not enabled in this release.'],
        createdAt,
        totalEstimatedTimeoutMs: step.timeoutMs,
      };
    }

    const validation = validateTaskPlan(plan);
    if (!validation.valid) {
      plan = {
        ...plan,
        status: 'rejected',
        executionMode: 'plan_only',
        warnings: [...plan.warnings, ...validation.errors],
      };
    }

    return { plan, validation };
  }

  private buildMultiStepPlan(
    planId: string,
    request: OrchestratorRequest,
    intent: IntentDecision,
    cleanText: string,
    createdAt: number
  ): TaskPlan {
    const steps: TaskPlanStep[] = [];
    const warnings: string[] = [];

    const needsVision =
      intent.requiresVision || intent.suggestedAgents.includes('vision') || Boolean(request.captureId);
    const needsResearch =
      intent.suggestedAgents.includes('research') ||
      /\b(?:research|search|look\s+up|find\s+why|weather|email)\b/i.test(cleanText);
    const needsCoding =
      intent.suggestedAgents.includes('coding') ||
      /\b(?:fix|patch|debug|code|refactor|script)\b/i.test(cleanText);

    if (needsVision) {
      const hasExplicitInput = Boolean(request.captureId || request.sourceId);
      steps.push(
        this.makeStep({
          stepId: `step-${steps.length + 1}`,
          sequence: steps.length + 1,
          agent: 'vision',
          action: 'analyze_screen',
          description: hasExplicitInput
            ? 'Analyze the captured screen frame to identify visible content or errors.'
            : 'Analyze screen perception using VisionAgent (requires fresh capture or snapshot).',
          dependsOn: [],
          inputReferences: hasExplicitInput ? ['user_request', 'capture_frame'] : ['user_request', 'perception_snapshot'],
          requiredCapabilities: ['vision'],
          safetyLevel: 'read_only',
          executionAvailability: 'available',
          timeoutMs: DEFAULT_PLAN_VISION_TIMEOUT_MS,
        })
      );
    }

    if (needsResearch && steps.length < MAX_TASK_PLAN_STEPS) {
      const prevStep = steps[steps.length - 1];
      steps.push(
        this.makeStep({
          stepId: `step-${steps.length + 1}`,
          sequence: steps.length + 1,
          agent: 'research',
          action: 'research_query',
          description: 'Research the identified topic or error cause via external/knowledge tools.',
          dependsOn: prevStep ? [prevStep.stepId] : [],
          inputReferences: prevStep ? ['user_request', `${prevStep.stepId}.output`] : ['user_request'],
          requiredCapabilities: ['text'],
          safetyLevel: 'read_only',
          executionAvailability: 'available',
          timeoutMs: DEFAULT_PLAN_DEFERRED_STEP_TIMEOUT_MS,
        })
      );
    }

    if (needsCoding && steps.length < MAX_TASK_PLAN_STEPS) {
      const prevStep = steps[steps.length - 1];
      const refs = ['user_request', ...steps.map((s) => `${s.stepId}.output`)];
      steps.push(
        this.makeStep({
          stepId: `step-${steps.length + 1}`,
          sequence: steps.length + 1,
          agent: 'coding',
          action: 'coding_assist',
          description: 'Prepare an explanation and proposed code fix based on prior findings.',
          dependsOn: prevStep ? [prevStep.stepId] : [],
          inputReferences: refs,
          requiredCapabilities: ['text'],
          safetyLevel: 'propose_only',
          executionAvailability: 'deferred_agent',
          timeoutMs: DEFAULT_PLAN_TEXT_TIMEOUT_MS,
        })
      );
    }

    if (steps.length === 0) {
      steps.push(
        this.makeStep({
          stepId: 'step-1',
          sequence: 1,
          agent: 'synthesizer',
          action: 'respond_conversational',
          description: 'Synthesize response for multi-part inquiry.',
          dependsOn: [],
          inputReferences: ['user_request'],
          requiredCapabilities: ['text'],
          safetyLevel: 'read_only',
          executionAvailability: 'available',
          timeoutMs: DEFAULT_PLAN_TEXT_TIMEOUT_MS,
        })
      );
    }

    const hasDeferred = steps.some((s) => s.executionAvailability === 'deferred_agent');
    const hasExecutable = steps.some((s) => s.executionAvailability === 'available');
    if (hasDeferred) {
      warnings.push(
        'Plan includes coding specialist steps that are not enabled in this release and will remain unexecuted.'
      );
    }

    const totalEstimatedTimeoutMs = steps.reduce((sum, s) => sum + s.timeoutMs, 0);

    return {
      planId,
      requestId: request.requestId,
      status: hasDeferred ? 'partial_execution' : 'ready',
      executionMode: hasExecutable ? 'specialist_sequential' : 'plan_only',
      summary: `Sequential ${steps.length}-step plan (${steps.map((s) => s.agent).join(' -> ')}).`,
      steps,
      warnings,
      createdAt,
      totalEstimatedTimeoutMs,
    };
  }

  private buildActionProposalPlan(
    planId: string,
    request: OrchestratorRequest,
    cleanText: string,
    createdAt: number
  ): TaskPlan {
    const steps: TaskPlanStep[] = [];
    const warnings: string[] = [
      'Desktop and destructive actions are never executed autonomously by the orchestrator.',
    ];

    const hasDestructive = DESTRUCTIVE_TEXT_PATTERN.test(cleanText);
    const desktopCmd = DesktopCommandRouter.parse(cleanText);
    const closeOrOpenClause = cleanText.match(/\b(?:close|quit|exit|open|launch|start)\s+([a-zA-Z0-9 .+\-_]+?)(?:\s+and\b|$)/i);

    if (desktopCmd.isCommand && desktopCmd.targetApp) {
      steps.push(
        this.makeStep({
          stepId: 'step-1',
          sequence: 1,
          agent: 'desktop_context',
          action: 'propose_desktop_action',
          description: `Propose ${desktopCmd.intent.toLowerCase()} for "${desktopCmd.targetApp}" (requires user confirmation).`,
          dependsOn: [],
          inputReferences: ['user_request'],
          requiredCapabilities: ['text'],
          safetyLevel: 'requires_confirmation',
          executionAvailability: 'requires_confirmation',
          timeoutMs: DEFAULT_PLAN_DEFERRED_STEP_TIMEOUT_MS,
        })
      );
    } else if (closeOrOpenClause?.[1] && hasDestructive) {
      steps.push(
        this.makeStep({
          stepId: 'step-1',
          sequence: 1,
          agent: 'desktop_context',
          action: 'propose_desktop_action',
          description: `Propose application control action for "${closeOrOpenClause[1].trim()}" (requires user confirmation).`,
          dependsOn: [],
          inputReferences: ['user_request'],
          requiredCapabilities: ['text'],
          safetyLevel: 'requires_confirmation',
          executionAvailability: 'requires_confirmation',
          timeoutMs: DEFAULT_PLAN_DEFERRED_STEP_TIMEOUT_MS,
        })
      );
    }

    if (hasDestructive && steps.length < MAX_TASK_PLAN_STEPS) {
      const prevStep = steps[steps.length - 1];
      steps.push(
        this.makeStep({
          stepId: `step-${steps.length + 1}`,
          sequence: steps.length + 1,
          agent: 'desktop_context',
          action: 'restricted_destructive_action',
          description:
            'Destructive operations require explicit manual confirmation and cannot run autonomously.',
          dependsOn: prevStep ? [prevStep.stepId] : [],
          inputReferences: ['user_request'],
          requiredCapabilities: ['text'],
          safetyLevel: 'restricted_destructive',
          executionAvailability: 'unsupported',
          timeoutMs: MIN_STEP_TIMEOUT_MS,
        })
      );
      warnings.push('Destructive filesystem/system deletion steps are classified as restricted_destructive and cannot execute.');
    }

    if (steps.length === 0) {
      steps.push(
        this.makeStep({
          stepId: 'step-1',
          sequence: 1,
          agent: 'research',
          action: 'propose_desktop_action',
          description: 'Prepare an external integration draft proposal requiring explicit user confirmation.',
          dependsOn: [],
          inputReferences: ['user_request'],
          requiredCapabilities: ['text'],
          safetyLevel: 'requires_confirmation',
          executionAvailability: 'requires_confirmation',
          timeoutMs: DEFAULT_PLAN_DEFERRED_STEP_TIMEOUT_MS,
        })
      );
    }

    const totalEstimatedTimeoutMs = steps.reduce((sum, s) => sum + s.timeoutMs, 0);

    return {
      planId,
      requestId: request.requestId,
      status: 'plan_only',
      executionMode: 'plan_only',
      summary: `Proposal-only action plan (${steps.length} step${steps.length === 1 ? '' : 's'}).`,
      steps,
      warnings,
      createdAt,
      totalEstimatedTimeoutMs,
    };
  }

  private clampStepTimeout(requestedMs: number | undefined, fallbackMs: number): number {
    const raw = typeof requestedMs === 'number' && Number.isFinite(requestedMs) ? Math.round(requestedMs) : fallbackMs;
    return Math.max(MIN_STEP_TIMEOUT_MS, Math.min(MAX_STEP_TIMEOUT_MS, raw));
  }

  private makeStep(params: {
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
    timeoutMs: number;
  }): TaskPlanStep {
    return {
      ...params,
      status: 'pending',
    };
  }
}

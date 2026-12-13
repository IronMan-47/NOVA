import type { BrowserWindow } from 'electron';
import type { ApplicationCloser } from '../applicationCloser';
import type { ApplicationRegistry } from '../applicationRegistry';
import type { InferenceParams } from '../intelligence/types';
import type { McpClientManager } from '../mcp/mcpClientManager';
import type { ActiveWindowService } from '../perception/ActiveWindowService';
import type { PerceptionService } from '../perception/PerceptionService';
import type { VisionAnalysisService } from '../perception/VisionAnalysisService';
import type { PersonalProfileManager } from '../personalProfileManager';
import type { LiveSearchService } from '../search/liveSearchService';
import type { SettingsStore } from '../settingsStore';
import type { WeatherService } from '../weather/weatherService';
import type {
  IntentDecision,
  ModelRoutingDecision,
  OrchestratorProgressEvent,
  OrchestratorRequest,
  OrchestratorResult,
  OrchestratorStatusSnapshot,
  ProposedAction,
  SharedExecutionContext,
  SynthesisResult,
  TaskPlan,
  TaskStepResult,
} from '../../src/types/orchestrator';
import { AgentRegistry } from './AgentRegistry';
import { DesktopContextAgent } from './agents/DesktopContextAgent';
import { ResearchAgent } from './agents/ResearchAgent';
import { VisionAgent } from './agents/VisionAgent';
import { ContextManager } from './ContextManager';
import {
  InferenceScheduler,
  SchedulerCancelledError,
  SchedulerTimeoutError,
} from './InferenceScheduler';
import { IntentClassifier } from './IntentClassifier';
import { OrchestratorModelRouter } from './OrchestratorModelRouter';
import { ResponseSynthesizer } from './ResponseSynthesizer';
import { SequentialPlanExecutor } from './SequentialPlanExecutor';
import { TaskPlanner, validateTaskPlan } from './TaskPlanner';

// CPU inference budget: Qwen3-VL 8B commonly requires 120-230s on CPU
export const DEFAULT_ORCHESTRATOR_TEXT_TIMEOUT_MS = 120_000;
export const DEFAULT_ORCHESTRATOR_VISION_TIMEOUT_MS = 300_000;

export type OrchestratorProgressListener = (event: OrchestratorProgressEvent) => void;

interface ActiveOrchestrationEntry {
  requestId: string;
  controller: AbortController;
  cancelled: boolean;
  cancelReason?: string;
  cancelledAt?: number;
  terminalEmitted: boolean;
  startedAt: number;
}

export interface MasterOrchestratorDeps {
  intentClassifier?: IntentClassifier;
  contextManager?: ContextManager;
  taskPlanner?: TaskPlanner;
  modelRouter?: OrchestratorModelRouter;
  scheduler?: InferenceScheduler;
  agentRegistry?: AgentRegistry;
  planExecutor?: SequentialPlanExecutor;
  responseSynthesizer?: ResponseSynthesizer;
  perceptionService?: Pick<PerceptionService, 'getLatestSnapshot'> | null;
  visionAnalysisService?: Pick<VisionAnalysisService, 'analyzeCurrentScreen' | 'cancelAnalysis'> | null;
  activeWindowService?: Pick<ActiveWindowService, 'getActiveWindow'> | null;
  applicationRegistry?: Pick<ApplicationRegistry, 'getApplications' | 'resolveApplication'> | null;
  applicationCloser?: Pick<ApplicationCloser, 'checkRunning'> | null;
  liveSearchService?: Pick<LiveSearchService, 'search'> | null;
  weatherService?: Pick<WeatherService, 'getWeather'> | null;
  mcpClientManager?: Pick<McpClientManager, 'executeTool' | 'getAllTools' | 'getServer'> | null;
  profileManager?: Pick<PersonalProfileManager, 'getProfile'> | null;
  settingsStore?: Pick<SettingsStore, 'get'> | null;
  getMainWindow?: () => BrowserWindow | null;
  /** Optional programmatic override primarily for main-process control and testing */
  isEnabled?: () => boolean;
}

/**
 * M3.4 MasterOrchestrator Facade.
 *
 * Coordinates incoming OrchestratorRequests through a predictable single-queue lifecycle:
 * received -> classifying -> context_assembly -> planning -> specialist_sequential/existing_handler -> synthesizing -> completed/partially_completed/failed/cancelled
 *
 * Boundaries (M3.4):
 * - Gated by main-process feature flag `orchestrator_enabled` (default false).
 * - Executes VisionAgent, DesktopContextAgent, and ResearchAgent sequentially via SequentialPlanExecutor.
 * - Synthesizes specialist findings and TaskPlan outcomes via ResponseSynthesizer while keeping CodingAgent deferred.
 * - Does not execute autonomous desktop, shell, or filesystem actions.
 */
export class MasterOrchestrator {
  private readonly intentClassifier: IntentClassifier;
  private readonly contextManager: ContextManager;
  private readonly taskPlanner: TaskPlanner;
  private readonly modelRouter: OrchestratorModelRouter;
  private readonly scheduler: InferenceScheduler;
  private readonly agentRegistry: AgentRegistry;
  private readonly planExecutor: SequentialPlanExecutor;
  private readonly responseSynthesizer: ResponseSynthesizer;
  private readonly perceptionService?: Pick<PerceptionService, 'getLatestSnapshot'> | null;
  private readonly profileManager?: Pick<PersonalProfileManager, 'getProfile'> | null;
  private readonly settingsStore?: Pick<SettingsStore, 'get'> | null;
  private readonly enabledOverride?: () => boolean;

  private readonly activeRequests: Map<string, ActiveOrchestrationEntry> = new Map();
  private readonly progressListeners: Set<OrchestratorProgressListener> = new Set();

  constructor(deps?: MasterOrchestratorDeps) {
    this.intentClassifier = deps?.intentClassifier || new IntentClassifier();
    this.contextManager = deps?.contextManager || new ContextManager();
    this.taskPlanner = deps?.taskPlanner || new TaskPlanner();
    this.modelRouter = deps?.modelRouter || new OrchestratorModelRouter();
    this.scheduler = deps?.scheduler || new InferenceScheduler();
    this.perceptionService = deps?.perceptionService ?? null;
    this.profileManager = deps?.profileManager ?? null;
    this.settingsStore = deps?.settingsStore ?? null;
    this.enabledOverride = deps?.isEnabled;

    if (deps?.agentRegistry) {
      this.agentRegistry = deps.agentRegistry;
    } else {
      this.agentRegistry = new AgentRegistry();
      this.agentRegistry.register(
        new VisionAgent({
          visionAnalysisService: deps?.visionAnalysisService ?? null,
          perceptionService: this.perceptionService,
          modelRouter: this.modelRouter,
          scheduler: this.scheduler,
          getMainWindow: deps?.getMainWindow,
        })
      );
      this.agentRegistry.register(
        new DesktopContextAgent({
          perceptionService: this.perceptionService,
          activeWindowService: deps?.activeWindowService ?? null,
          applicationRegistry: deps?.applicationRegistry ?? null,
          applicationCloser: deps?.applicationCloser ?? null,
        })
      );
      this.agentRegistry.register(
        new ResearchAgent({
          liveSearchService: deps?.liveSearchService ?? null,
          weatherService: deps?.weatherService ?? null,
          mcpClientManager: deps?.mcpClientManager ?? null,
          modelRouter: this.modelRouter,
          scheduler: this.scheduler,
        })
      );
    }

    this.planExecutor =
      deps?.planExecutor ||
      new SequentialPlanExecutor({
        agentRegistry: this.agentRegistry,
        contextManager: this.contextManager,
      });

    this.responseSynthesizer =
      deps?.responseSynthesizer ||
      new ResponseSynthesizer({
        modelRouter: this.modelRouter,
        scheduler: this.scheduler,
      });
  }

  public getAgentRegistry(): AgentRegistry {
    return this.agentRegistry;
  }

  public isEnabled(): boolean {
    if (this.enabledOverride) {
      try {
        return this.enabledOverride() === true;
      } catch {
        return false;
      }
    }
    try {
      const val = this.settingsStore?.get('orchestrator_enabled');
      return val === true;
    } catch {
      return false;
    }
  }

  public onProgress(listener: OrchestratorProgressListener): () => void {
    this.progressListeners.add(listener);
    return () => this.progressListeners.delete(listener);
  }

  public getStatus(): OrchestratorStatusSnapshot {
    const activeIds = Array.from(this.activeRequests.keys());
    return {
      enabled: this.isEnabled(),
      activeRequestId: activeIds[0] ?? null,
      activeRequestIds: activeIds,
      scheduler: this.scheduler.getStatus(),
    };
  }

  /**
   * Cancels an active or queued orchestration request immediately.
   */
  public cancel(
    requestId: string,
    reason: string = 'Cancelled by caller.'
  ): { cancelled: boolean; requestId: string } {
    const cleanId = typeof requestId === 'string' ? requestId.trim() : '';
    const entry = cleanId ? this.activeRequests.get(cleanId) : undefined;
    if (!entry) {
      const cancelledCount = cleanId ? this.scheduler.cancelRequest(cleanId, reason) : 0;
      return { cancelled: cancelledCount > 0, requestId: cleanId };
    }

    if (!entry.cancelled) {
      entry.cancelled = true;
      entry.cancelReason = reason;
      entry.cancelledAt = Date.now();
      entry.controller.abort(reason);
      this.scheduler.cancelRequest(cleanId, reason);
      this.modelRouter.abort(cleanId);
    }

    return { cancelled: true, requestId: cleanId };
  }

  public cancelAll(reason: string = 'All orchestrator requests cancelled.'): void {
    for (const id of Array.from(this.activeRequests.keys())) {
      this.cancel(id, reason);
    }
    this.scheduler.cancelAll(reason);
  }

  /**
   * Executes a single OrchestratorRequest through the sequential M3.1 lifecycle.
   */
  public async execute(request: OrchestratorRequest): Promise<OrchestratorResult> {
    const startedAt = Date.now();
    const requestId = typeof request?.requestId === 'string' ? request.requestId.trim() : '';

    if (!requestId) {
      return this.makeFailureResult('', startedAt, 'OrchestratorRequest requires a valid requestId.');
    }

    if (!this.isEnabled()) {
      return this.makeFailureResult(
        requestId,
        startedAt,
        'MasterOrchestrator is disabled by feature flag (orchestrator_enabled=false).'
      );
    }

    if (this.activeRequests.has(requestId)) {
      return this.makeFailureResult(
        requestId,
        startedAt,
        `Duplicate orchestrator requestId "${requestId}" is already in progress.`
      );
    }

    const controller = new AbortController();
    const entry: ActiveOrchestrationEntry = {
      requestId,
      controller,
      cancelled: false,
      terminalEmitted: false,
      startedAt,
    };
    this.activeRequests.set(requestId, entry);

    let intent: IntentDecision | undefined;
    let taskPlan: TaskPlan | undefined;
    let sharedContext: SharedExecutionContext | undefined;
    const steps: TaskStepResult[] = [];
    const proposedActions: ProposedAction[] = [];
    const warnings: string[] = [];
    const modelsUsed: string[] = [];

    try {
      // 1. received
      this.emitProgress({
        stage: 'received',
        requestId,
        message: 'Orchestration request received.',
        elapsedMs: Date.now() - startedAt,
      });

      if (this.isCancelled(entry)) {
        return this.finalizeCancelled(entry, startedAt, intent, taskPlan, steps, proposedActions, warnings, modelsUsed);
      }

      // 2. classifying (deterministic, zero LLM calls)
      this.emitProgress({
        stage: 'classifying',
        requestId,
        message: 'Classifying request intent...',
        elapsedMs: Date.now() - startedAt,
      });

      intent = this.intentClassifier.classify({
        userText: request.userText,
        captureId: request.captureId,
        sourceId: request.sourceId,
      });

      if (this.isCancelled(entry)) {
        return this.finalizeCancelled(entry, startedAt, intent, taskPlan, steps, proposedActions, warnings, modelsUsed);
      }

      // 3. context_assembly (bounded, redacted, zero localStorage access)
      this.emitProgress({
        stage: 'context_assembly',
        requestId,
        message: 'Assembling bounded execution context...',
        elapsedMs: Date.now() - startedAt,
      });

      try {
        const personalProfile = this.profileManager ? this.profileManager.getProfile() : null;
        const perceptionSnapshot = this.perceptionService
          ? this.perceptionService.getLatestSnapshot()
          : null;

        sharedContext = this.contextManager.buildContext({
          request,
          conversationSnapshot: request.conversationSnapshot ?? null,
          personalProfile,
          perceptionSnapshot,
        });
      } catch (ctxErr: any) {
        const errMsg = `Context assembly failed: ${ctxErr?.message || String(ctxErr)}`;
        this.emitTerminalFailure(entry, 'failed', errMsg, startedAt);
        return this.makeFailureResult(requestId, startedAt, errMsg, {
          conversationId: request.conversationId,
          intent,
          taskPlan,
          steps,
          proposedActions,
          warnings,
          modelsUsed,
        });
      }

      if (this.isCancelled(entry)) {
        return this.finalizeCancelled(entry, startedAt, intent, taskPlan, steps, proposedActions, warnings, modelsUsed, sharedContext.conversationId);
      }

      // 4. planning (deterministic TaskPlanner + strict plan validation)
      let planValidationErrors: string[] = [];
      try {
        const planned = this.taskPlanner.createPlan({
          request,
          intent,
          context: sharedContext,
        });
        const verified = validateTaskPlan(planned.plan);
        taskPlan = planned.plan;
        if (!planned.validation.valid || !verified.valid) {
          planValidationErrors = Array.from(
            new Set([...planned.validation.errors, ...verified.errors])
          );
          taskPlan = {
            ...taskPlan,
            status: 'rejected',
            executionMode: 'plan_only',
            warnings: Array.from(new Set([...taskPlan.warnings, ...planValidationErrors])),
          };
        }
      } catch (planErr: any) {
        const errMsg = `Task planning failed: ${planErr?.message || String(planErr)}`;
        this.emitTerminalFailure(entry, 'failed', errMsg, startedAt);
        return this.makeFailureResult(requestId, startedAt, errMsg, {
          conversationId: sharedContext.conversationId,
          intent,
          taskPlan,
          steps,
          proposedActions,
          warnings,
          modelsUsed,
        });
      }

      if (this.isCancelled(entry)) {
        return this.finalizeCancelled(entry, startedAt, intent, taskPlan, steps, proposedActions, warnings, modelsUsed, sharedContext.conversationId);
      }

      // Emit real validated plan snapshot so live UI reflects genuine planned steps cleanly
      this.emitProgress({
        stage: 'planning',
        requestId,
        message: taskPlan.summary,
        elapsedMs: Date.now() - startedAt,
        taskPlan,
        intentSummary: {
          intent: intent.intent,
          requiresVision: intent.requiresVision,
          isMultiStep: intent.isMultiStep,
        },
      });

      if (planValidationErrors.length > 0 || taskPlan.status === 'rejected') {
        const errMsg =
          planValidationErrors.join(' | ') || 'Structured task plan failed validation.';
        this.emitTerminalFailure(entry, 'failed', errMsg, startedAt);
        return this.makeFailureResult(requestId, startedAt, errMsg, {
          conversationId: sharedContext.conversationId,
          intent,
          taskPlan,
          steps,
          proposedActions,
          warnings,
          modelsUsed,
        });
      }

      // Desktop / integration action proposals remain strictly unexecuted
      if (intent.intent === 'action_proposal') {
        const hasRestrictedDestructive = taskPlan.steps.some(
          (s) => s.safetyLevel === 'restricted_destructive'
        );
        proposedActions.push({
          actionId: `prop-${requestId}`,
          type: 'inspect_window',
          title: hasRestrictedDestructive
            ? 'Restricted Action Proposal (Confirmation Required / Blocked)'
            : 'Action Proposal (Unexecuted)',
          description: `Identified request: "${request.userText.trim()}". Execution is not performed autonomously by MasterOrchestrator.`,
          requiresConfirmation: true,
          approved: false,
          safetyNote: hasRestrictedDestructive
            ? 'Destructive operations require explicit manual confirmation and cannot run autonomously.'
            : 'MasterOrchestrator only proposes actions and never executes desktop or external mutations autonomously.',
        });
      }

      // Unsupported / ambiguous requests return safe clarification without model inference
      if (taskPlan.status === 'requires_clarification' || intent.intent === 'unsupported_or_ambiguous') {
        const synth = await this.responseSynthesizer.synthesize({
          request,
          intent,
          taskPlan,
          context: sharedContext,
          proposedActions,
          signal: controller.signal,
          useModelSynthesis: false,
        });
        warnings.push(...synth.warnings);
        this.emitProgress({
          stage: 'completed',
          requestId,
          message: 'Clarification required.',
          elapsedMs: Date.now() - startedAt,
        });
        entry.terminalEmitted = true;
        return {
          ok: true,
          requestId,
          conversationId: sharedContext.conversationId,
          status: 'completed',
          intent,
          taskPlan,
          steps,
          finalResponse: synth.finalResponse,
          spokenSummary: synth.spokenSummary,
          synthesis: synth,
          proposedActions,
          errors: [],
          warnings,
          cancellation: { cancelled: false },
          startedAt,
          completedAt: Date.now(),
          durationMs: Date.now() - startedAt,
          modelsUsed,
        };
      }

      // Plan-only requests (multi-step, deferred specialist agents, unattached vision, or restricted actions)
      if (taskPlan.executionMode === 'plan_only') {
        const synth = await this.responseSynthesizer.synthesize({
          request,
          intent,
          taskPlan,
          context: sharedContext,
          proposedActions,
          signal: controller.signal,
          useModelSynthesis: false,
        });
        warnings.push(...synth.warnings);
        const plannedSteps: TaskStepResult[] = taskPlan.steps.map((s) => ({
          stepId: s.stepId,
          agent: s.agent,
          status: 'skipped',
          durationMs: 0,
        }));

        this.emitProgress({
          stage: 'completed',
          requestId,
          message: 'Structured task plan generated (plan_only).',
          elapsedMs: Date.now() - startedAt,
        });
        entry.terminalEmitted = true;

        return {
          ok: true,
          requestId,
          conversationId: sharedContext.conversationId,
          status: 'completed',
          intent,
          taskPlan,
          steps: plannedSteps,
          finalResponse: synth.finalResponse,
          spokenSummary: synth.spokenSummary,
          synthesis: synth,
          proposedActions,
          errors: [],
          warnings,
          cancellation: { cancelled: false },
          startedAt,
          completedAt: Date.now(),
          durationMs: Date.now() - startedAt,
          modelsUsed,
        };
      }

      // Specialist sequential execution (M3.3) + ResponseSynthesizer (M3.4)
      if (taskPlan.executionMode === 'specialist_sequential') {
        const execOutcome = await this.planExecutor.execute({
          plan: taskPlan,
          context: sharedContext,
          signal: controller.signal,
          captureId: request.captureId,
          sourceId: request.sourceId,
          presetId: request.presetId,
          onStepStart: (info) => {
            this.emitProgress({
              stage: 'running_step',
              requestId,
              stepId: info.stepId,
              agent: info.agent,
              stepStatus: 'running',
              message: info.message,
              elapsedMs: Date.now() - startedAt,
            });
          },
          onStepComplete: (stepRes) => {
            this.emitProgress({
              stage: 'running_step',
              requestId,
              stepId: stepRes.stepId,
              agent: stepRes.agent,
              stepStatus: stepRes.status,
              durationMs: stepRes.durationMs,
              error: stepRes.error,
              warning: stepRes.agentResult?.warnings?.[0],
              message:
                stepRes.status === 'completed'
                  ? stepRes.agentResult?.summary || `${stepRes.agent} completed.`
                  : stepRes.error || `${stepRes.agent} ${stepRes.status}.`,
              elapsedMs: Date.now() - startedAt,
            });
          },
        });

        steps.push(...execOutcome.steps);
        proposedActions.push(...execOutcome.proposedActions);
        warnings.push(...execOutcome.warnings);
        modelsUsed.push(...execOutcome.modelsUsed);

        this.emitProgress({
          stage: 'synthesizing',
          requestId,
          message: 'Synthesizing final response from specialist findings...',
          elapsedMs: Date.now() - startedAt,
        });

        const synthesis: SynthesisResult = await this.responseSynthesizer.synthesize({
          request,
          intent,
          taskPlan,
          executionResult: execOutcome,
          context: execOutcome.updatedContext,
          proposedActions,
          signal: controller.signal,
        });

        if (synthesis.usedModel && synthesis.model && !modelsUsed.includes(synthesis.model)) {
          modelsUsed.push(synthesis.model);
        }
        const combinedWarnings = Array.from(new Set([...warnings, ...synthesis.warnings]));

        if (this.isCancelled(entry) || execOutcome.overallStatus === 'cancelled') {
          return this.finalizeCancelled(
            entry,
            startedAt,
            intent,
            taskPlan,
            steps,
            proposedActions,
            combinedWarnings,
            modelsUsed,
            sharedContext.conversationId,
            synthesis
          );
        }

        if (execOutcome.overallStatus === 'timed_out') {
          const msg = execOutcome.errors[0] || 'Specialist execution timed out.';
          this.emitTerminalFailure(entry, 'timed_out', msg, startedAt);
          return {
            ok: false,
            requestId,
            conversationId: sharedContext.conversationId,
            status: 'timed_out',
            intent,
            taskPlan,
            steps,
            finalResponse: synthesis.finalResponse,
            spokenSummary: synthesis.spokenSummary,
            synthesis,
            proposedActions,
            errors: execOutcome.errors,
            warnings: combinedWarnings,
            cancellation: { cancelled: false },
            startedAt,
            completedAt: Date.now(),
            durationMs: Date.now() - startedAt,
            modelsUsed,
          };
        }

        if (execOutcome.overallStatus === 'failed') {
          const errMsg = execOutcome.errors.join(' | ') || 'Specialist execution failed.';
          this.emitTerminalFailure(entry, 'failed', errMsg, startedAt);
          return {
            ok: false,
            requestId,
            conversationId: sharedContext.conversationId,
            status: 'failed',
            intent,
            taskPlan,
            steps,
            finalResponse: synthesis.finalResponse,
            spokenSummary: synthesis.spokenSummary,
            synthesis,
            proposedActions,
            errors: execOutcome.errors.length > 0 ? execOutcome.errors : [errMsg],
            warnings: combinedWarnings,
            cancellation: { cancelled: false },
            startedAt,
            completedAt: Date.now(),
            durationMs: Date.now() - startedAt,
            modelsUsed,
          };
        }

        this.emitProgress({
          stage: 'completed',
          requestId,
          message:
            execOutcome.overallStatus === 'partially_completed'
              ? 'Sequential execution partially completed (some steps deferred/skipped).'
              : 'Sequential specialist execution and synthesis completed.',
          elapsedMs: Date.now() - startedAt,
        });
        entry.terminalEmitted = true;

        return {
          ok:
            execOutcome.overallStatus === 'completed' ||
            execOutcome.overallStatus === 'partially_completed',
          requestId,
          conversationId: sharedContext.conversationId,
          status: execOutcome.overallStatus,
          intent,
          taskPlan,
          steps,
          finalResponse: synthesis.finalResponse,
          spokenSummary: synthesis.spokenSummary,
          synthesis,
          proposedActions,
          errors: execOutcome.errors,
          warnings: combinedWarnings,
          cancellation: { cancelled: false },
          startedAt,
          completedAt: Date.now(),
          durationMs: Date.now() - startedAt,
          modelsUsed,
        };
      }

      // 4. routing
      this.emitProgress({
        stage: 'routing',
        requestId,
        message: 'Selecting model via OrchestratorModelRouter...',
        elapsedMs: Date.now() - startedAt,
      });

      const routingDecision: ModelRoutingDecision = await this.modelRouter.selectModel({
        requiredCapability: intent.requiresVision ? 'vision' : 'text',
        hasImages: Boolean(request.captureId),
      });

      if (this.isCancelled(entry)) {
        return this.finalizeCancelled(entry, startedAt, intent, taskPlan, steps, proposedActions, warnings, modelsUsed, sharedContext.conversationId);
      }

      if (!routingDecision.ok || !routingDecision.model) {
        const routeErr = routingDecision.reason || 'Model routing failed.';
        this.emitTerminalFailure(entry, 'failed', routeErr, startedAt);
        return this.makeFailureResult(requestId, startedAt, routeErr, {
          conversationId: sharedContext.conversationId,
          intent,
          taskPlan,
          steps,
          proposedActions,
          warnings,
          modelsUsed,
        });
      }

      modelsUsed.push(routingDecision.model);

      // 5. queued -> running (sequential CPU scheduler for existing single-step handler)
      const schedulerStatus = this.scheduler.getStatus();
      this.emitProgress({
        stage: 'queued',
        requestId,
        message: 'Queued for sequential inference execution.',
        elapsedMs: Date.now() - startedAt,
        queuePosition: schedulerStatus.queuedCount + (schedulerStatus.activeTask ? 1 : 0),
      });

      const effectiveTimeoutMs =
        typeof request.timeoutMs === 'number' && request.timeoutMs > 0
          ? request.timeoutMs
          : intent.requiresVision
          ? DEFAULT_ORCHESTRATOR_VISION_TIMEOUT_MS
          : DEFAULT_ORCHESTRATOR_TEXT_TIMEOUT_MS;

      const capturedContext = sharedContext;
      const capturedIntent = intent;
      const execStartMs = Date.now();

      const inferenceText = await this.scheduler.enqueue<string>(
        {
          taskId: requestId,
          requestId,
          kind: capturedIntent.requiresVision ? 'vision' : 'text',
          timeoutMs: effectiveTimeoutMs,
          abortSignal: controller.signal,
        },
        async ({ signal }) => {
          if (signal.aborted || entry.cancelled) {
            throw new SchedulerCancelledError(entry.cancelReason || 'Cancelled before running.');
          }

          this.emitProgress({
            stage: 'running',
            requestId,
            message: `Running ${routingDecision.model} via orchestrator facade...`,
            elapsedMs: Date.now() - startedAt,
          });

          const messages: InferenceParams['messages'] = [
            ...capturedContext.recentMessages.map((m) => ({
              role: m.role,
              content: m.content,
            })),
            {
              role: 'user' as const,
              content: capturedContext.userText,
            },
          ];

          if (capturedIntent.requiresVision && request.captureId) {
            const visRes = await this.modelRouter.routeVisionInference(
              {
                requestId,
                captureId: request.captureId,
                messages,
                options: {
                  num_ctx: 4096,
                  keep_alive: '2m',
                },
              },
              {
                targetModel: routingDecision.model,
                abortSignal: signal,
              }
            );
            if (signal.aborted || entry.cancelled) {
              throw new SchedulerCancelledError(entry.cancelReason || 'Cancelled during vision inference.');
            }
            if (visRes.error || !visRes.text.trim()) {
              throw new Error(visRes.error || 'Vision inference returned no output.');
            }
            return visRes.text.trim();
          }

          const systemLines: string[] = [
            'You are AURA assisting the user locally.',
          ];
          if (capturedContext.personalProfileSummary) {
            systemLines.push(`User Profile:\n${capturedContext.personalProfileSummary}`);
          }
          if (capturedContext.perception?.applicationName || capturedContext.perception?.windowTitle) {
            systemLines.push(
              `Latest Screen Observation Metadata: App="${capturedContext.perception.applicationName || 'Unknown'}", Window="${capturedContext.perception.windowTitle || 'Unknown'}"`
            );
          }

          const textRes = await this.modelRouter.routeTextGenerate(
            {
              requestId,
              model: routingDecision.model,
              systemPrompt: systemLines.join('\n\n'),
              messages,
            },
            {
              requiredCapability: 'text',
              abortSignal: signal,
            }
          );

          if (signal.aborted || entry.cancelled) {
            throw new SchedulerCancelledError(entry.cancelReason || 'Cancelled during text inference.');
          }
          if (textRes.error) {
            throw new Error(textRes.error);
          }
          return textRes.text.trim();
        }
      );

      // Final race guard: never return late model output if request was cancelled
      if (this.isCancelled(entry)) {
        return this.finalizeCancelled(entry, startedAt, intent, taskPlan, steps, proposedActions, warnings, modelsUsed, sharedContext.conversationId);
      }

      const stepDurationMs = Date.now() - execStartMs;
      if (taskPlan.steps.length > 0) {
        const primaryStep = taskPlan.steps[0];
        primaryStep.status = 'completed';
        steps.push({
          stepId: primaryStep.stepId,
          agent: primaryStep.agent,
          status: 'completed',
          durationMs: stepDurationMs,
        });
      }

      this.emitProgress({
        stage: 'completed',
        requestId,
        message: 'Orchestration completed.',
        elapsedMs: Date.now() - startedAt,
      });
      entry.terminalEmitted = true;

      return {
        ok: true,
        requestId,
        conversationId: sharedContext.conversationId,
        status: 'completed',
        intent,
        taskPlan,
        steps,
        finalResponse: inferenceText,
        proposedActions,
        errors: [],
        warnings,
        cancellation: { cancelled: false },
        startedAt,
        completedAt: Date.now(),
        durationMs: Date.now() - startedAt,
        modelsUsed,
      };
    } catch (err: any) {
      if (err instanceof SchedulerCancelledError || this.isCancelled(entry)) {
        return this.finalizeCancelled(
          entry,
          startedAt,
          intent,
          taskPlan,
          steps,
          proposedActions,
          warnings,
          modelsUsed,
          sharedContext?.conversationId
        );
      }

      if (err instanceof SchedulerTimeoutError) {
        const msg = err.message;
        if (taskPlan?.steps[0]) taskPlan.steps[0].status = 'timed_out';
        this.emitTerminalFailure(entry, 'timed_out', msg, startedAt);
        return {
          ok: false,
          requestId,
          conversationId: sharedContext?.conversationId ?? request.conversationId,
          status: 'timed_out',
          intent,
          taskPlan,
          steps,
          finalResponse: '',
          proposedActions,
          errors: [msg],
          warnings,
          cancellation: { cancelled: false },
          startedAt,
          completedAt: Date.now(),
          durationMs: Date.now() - startedAt,
          modelsUsed,
        };
      }

      const msg = err?.message || String(err);
      if (taskPlan?.steps[0]) taskPlan.steps[0].status = 'failed';
      this.emitTerminalFailure(entry, 'failed', msg, startedAt);
      return this.makeFailureResult(requestId, startedAt, msg, {
        conversationId: sharedContext?.conversationId ?? request.conversationId,
        intent,
        taskPlan,
        steps,
        proposedActions,
        warnings,
        modelsUsed,
      });
    } finally {
      this.activeRequests.delete(requestId);
    }
  }

  private isCancelled(entry: ActiveOrchestrationEntry): boolean {
    return entry.cancelled || entry.controller.signal.aborted;
  }

  private finalizeCancelled(
    entry: ActiveOrchestrationEntry,
    startedAt: number,
    intent: IntentDecision | undefined,
    taskPlan: TaskPlan | undefined,
    steps: TaskStepResult[],
    proposedActions: ProposedAction[],
    warnings: string[],
    modelsUsed: string[],
    conversationId?: string,
    synthesis?: SynthesisResult
  ): OrchestratorResult {
    const reason = entry.cancelReason || 'Orchestration request cancelled.';
    if (taskPlan?.steps[0] && taskPlan.steps[0].status === 'pending') {
      taskPlan.steps[0].status = 'cancelled';
    }
    if (!entry.terminalEmitted) {
      entry.terminalEmitted = true;
      this.emitProgress({
        stage: 'cancelled',
        requestId: entry.requestId,
        message: reason,
        elapsedMs: Date.now() - startedAt,
      });
    }
    return {
      ok: false,
      requestId: entry.requestId,
      conversationId,
      status: 'cancelled',
      intent,
      taskPlan,
      steps,
      finalResponse: synthesis?.finalResponse || '',
      spokenSummary: synthesis?.spokenSummary,
      synthesis,
      proposedActions,
      errors: [reason],
      warnings,
      cancellation: {
        cancelled: true,
        reason,
        cancelledAt: entry.cancelledAt ?? Date.now(),
      },
      startedAt,
      completedAt: Date.now(),
      durationMs: Date.now() - startedAt,
      modelsUsed,
    };
  }

  private emitTerminalFailure(
    entry: ActiveOrchestrationEntry,
    stage: 'failed' | 'timed_out',
    error: string,
    startedAt: number
  ): void {
    if (entry.terminalEmitted) return;
    entry.terminalEmitted = true;
    this.emitProgress({
      stage,
      requestId: entry.requestId,
      message: error,
      elapsedMs: Date.now() - startedAt,
      error,
    });
  }

  private emitProgress(event: OrchestratorProgressEvent): void {
    for (const listener of this.progressListeners) {
      try {
        listener(event);
      } catch {}
    }
  }

  private makeFailureResult(
    requestId: string,
    startedAt: number,
    error: string,
    extra?: {
      conversationId?: string;
      intent?: IntentDecision;
      taskPlan?: TaskPlan;
      steps?: TaskStepResult[];
      proposedActions?: ProposedAction[];
      warnings?: string[];
      modelsUsed?: string[];
    }
  ): OrchestratorResult {
    return {
      ok: false,
      requestId,
      conversationId: extra?.conversationId,
      status: 'failed',
      intent: extra?.intent,
      taskPlan: extra?.taskPlan,
      steps: extra?.steps || [],
      finalResponse: '',
      proposedActions: extra?.proposedActions || [],
      errors: [error],
      warnings: extra?.warnings || [],
      cancellation: { cancelled: false },
      startedAt,
      completedAt: Date.now(),
      durationMs: Date.now() - startedAt,
      modelsUsed: extra?.modelsUsed || [],
    };
  }
}

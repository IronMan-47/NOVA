import type {
  AgentName,
  AgentResult,
  ExecutionStatus,
  ProposedAction,
  SharedExecutionContext,
  TaskPlan,
  TaskPlanStep,
  TaskStepResult,
} from '../../src/types/orchestrator';
import { AgentRegistry } from './AgentRegistry';
import { ContextManager } from './ContextManager';
import { validateTaskPlan } from './TaskPlanner';

export interface PlanExecutionProgress {
  stepId: string;
  agent: AgentName;
  message: string;
}

export interface PlanExecutionResult {
  overallStatus: ExecutionStatus;
  steps: TaskStepResult[];
  agentResults: Record<string, AgentResult>;
  proposedActions: ProposedAction[];
  modelsUsed: string[];
  errors: string[];
  warnings: string[];
  updatedContext: SharedExecutionContext;
}

export class StepTimeoutError extends Error {
  public readonly code = 'STEP_TIMEOUT';
  constructor(stepId: string, timeoutMs: number) {
    super(`Step "${stepId}" timed out after ${timeoutMs}ms.`);
    this.name = 'StepTimeoutError';
  }
}

/**
 * M3.3 SequentialPlanExecutor.
 *
 * Executes validated TaskPlan steps one at a time in dependency order (maxConcurrent = 1).
 * Never runs agents in parallel, never executes deferred/unsupported/confirmation-gated steps,
 * and avoids nested InferenceScheduler deadlocks by executing steps sequentially and letting
 * leaf model calls use InferenceScheduler directly.
 */
export class SequentialPlanExecutor {
  private readonly agentRegistry: AgentRegistry;
  private readonly contextManager: ContextManager;
  private activeExecutionCount = 0;

  constructor(deps: {
    agentRegistry: AgentRegistry;
    contextManager?: ContextManager;
  }) {
    this.agentRegistry = deps.agentRegistry;
    this.contextManager = deps.contextManager || new ContextManager();
  }

  public getActiveExecutionCount(): number {
    return this.activeExecutionCount;
  }

  public async execute(params: {
    plan: TaskPlan;
    context: SharedExecutionContext;
    signal: AbortSignal;
    captureId?: string;
    sourceId?: string;
    presetId?: any;
    onStepStart?: (info: PlanExecutionProgress) => void;
    onStepComplete?: (result: TaskStepResult) => void;
  }): Promise<PlanExecutionResult> {
    const { plan, signal, captureId, sourceId, presetId, onStepStart, onStepComplete } = params;
    let sharedContext = params.context;
    const stepResults: TaskStepResult[] = [];
    const recordStepResult = (res: TaskStepResult) => {
      stepResults.push(res);
      onStepComplete?.(res);
    };
    const agentResults: Record<string, AgentResult> = {};
    const proposedActions: ProposedAction[] = [];
    const modelsUsed: string[] = [];
    const errors: string[] = [];
    const warnings: string[] = [...plan.warnings];

    const validation = validateTaskPlan(plan);
    if (!validation.valid) {
      return {
        overallStatus: 'failed',
        steps: stepResults,
        agentResults,
        proposedActions,
        modelsUsed,
        errors: validation.errors,
        warnings,
        updatedContext: sharedContext,
      };
    }

    this.activeExecutionCount += 1;
    const completedStepIds = new Set<string>();
    const nonCompletedStepStatus = new Map<string, ExecutionStatus>();
    let hasCompletedStep = false;
    let hasFailedStep = false;
    let hasTimedOutStep = false;
    let hasCancelledStep = false;
    let hasDeferredOrConfirmation = false;

    try {
      for (const step of plan.steps) {
        if (signal.aborted) {
          step.status = 'cancelled';
          hasCancelledStep = true;
          recordStepResult({
            stepId: step.stepId,
            agent: step.agent,
            status: 'cancelled',
            error: 'Execution cancelled before step started.',
            durationMs: 0,
          });
          continue;
        }

        // 1. Skip step if any dependency failed, deferred, or did not complete
        const blockingDep = step.dependsOn.find((depId: string) => !completedStepIds.has(depId));
        if (blockingDep) {
          const depStatus = nonCompletedStepStatus.get(blockingDep) || 'skipped';
          const skipReason = `Skipped because dependency "${blockingDep}" has status "${depStatus}".`;
          warnings.push(skipReason);

          if (step.executionAvailability === 'deferred_agent') {
            step.status = 'deferred';
            hasDeferredOrConfirmation = true;
            nonCompletedStepStatus.set(step.stepId, 'deferred');
            recordStepResult({
              stepId: step.stepId,
              agent: step.agent,
              status: 'deferred',
              error: skipReason,
              durationMs: 0,
            });
          } else {
            step.status = 'skipped';
            nonCompletedStepStatus.set(step.stepId, 'skipped');
            recordStepResult({
              stepId: step.stepId,
              agent: step.agent,
              status: 'skipped',
              error: skipReason,
              durationMs: 0,
            });
          }
          continue;
        }

        // 2. Non-executable availability checks (never execute deferred/confirmation/unsupported)
        if (step.executionAvailability === 'deferred_agent') {
          step.status = 'deferred';
          hasDeferredOrConfirmation = true;
          nonCompletedStepStatus.set(step.stepId, 'deferred');
          recordStepResult({
            stepId: step.stepId,
            agent: step.agent,
            status: 'deferred',
            durationMs: 0,
          });
          continue;
        }

        if (step.executionAvailability === 'requires_confirmation') {
          step.status = 'requires_confirmation';
          hasDeferredOrConfirmation = true;
          nonCompletedStepStatus.set(step.stepId, 'requires_confirmation');
          recordStepResult({
            stepId: step.stepId,
            agent: step.agent,
            status: 'requires_confirmation',
            durationMs: 0,
          });
          continue;
        }

        if (step.executionAvailability === 'unsupported') {
          step.status = 'skipped';
          nonCompletedStepStatus.set(step.stepId, 'skipped');
          recordStepResult({
            stepId: step.stepId,
            agent: step.agent,
            status: 'skipped',
            error: `Step "${step.stepId}" is unsupported for autonomous execution.`,
            durationMs: 0,
          });
          continue;
        }

        // 3. Resolve strictly through AgentRegistry
        const resolved = this.agentRegistry.resolveForStep(step);
        if (!resolved.ok || !resolved.agent) {
          const errMsg = resolved.reason || `Agent "${step.agent}" unavailable.`;
          step.status = 'failed';
          hasFailedStep = true;
          errors.push(errMsg);
          nonCompletedStepStatus.set(step.stepId, 'failed');
          recordStepResult({
            stepId: step.stepId,
            agent: step.agent,
            status: 'failed',
            error: errMsg,
            durationMs: 0,
          });
          continue;
        }

        // 4. Execute single step sequentially with timeout & AbortSignal propagation
        step.status = 'running';
        onStepStart?.({
          stepId: step.stepId,
          agent: step.agent,
          message: step.description,
        });

        const stepCtx = {
          ...this.contextManager.createAgentContext(
            sharedContext,
            {
              stepId: step.stepId,
              agent: step.agent,
              objective: step.description,
              dependsOn: step.dependsOn,
              requiredCapability: step.requiredCapabilities[0] || 'text',
              status: step.status,
              timeoutMs: step.timeoutMs,
            },
            signal
          ),
          captureId,
          sourceId,
          presetId,
          timeoutMs: step.timeoutMs,
        };

        const stepStart = Date.now();
        try {
          const rawResult = await this.executeStepWithTimeout(
            resolved.agent.execute.bind(resolved.agent),
            step,
            stepCtx,
            signal
          );

          // Guard against late responses if parent aborted right as step resolved
          if (signal.aborted) {
            step.status = 'cancelled';
            hasCancelledStep = true;
            nonCompletedStepStatus.set(step.stepId, 'cancelled');
            recordStepResult({
              stepId: step.stepId,
              agent: step.agent,
              status: 'cancelled',
              error: 'Step discarded because orchestration was cancelled.',
              durationMs: Date.now() - stepStart,
            });
            continue;
          }

          step.status = rawResult.status;
          agentResults[step.stepId] = rawResult;
          warnings.push(...rawResult.warnings);
          proposedActions.push(...rawResult.proposedActions);
          if (rawResult.modelUsed && !modelsUsed.includes(rawResult.modelUsed)) {
            modelsUsed.push(rawResult.modelUsed);
          }

          if (rawResult.status === 'completed') {
            hasCompletedStep = true;
            completedStepIds.add(step.stepId);
            sharedContext = this.contextManager.recordAgentResult(sharedContext, step.stepId, rawResult);
          } else {
            nonCompletedStepStatus.set(step.stepId, rawResult.status);
            if (rawResult.status === 'timed_out') hasTimedOutStep = true;
            else if (rawResult.status === 'cancelled') hasCancelledStep = true;
            else hasFailedStep = true;
            if (rawResult.error) errors.push(rawResult.error);
          }

          recordStepResult({
            stepId: step.stepId,
            agent: step.agent,
            status: rawResult.status,
            agentResult: rawResult,
            error: rawResult.error,
            durationMs: rawResult.durationMs,
          });
        } catch (err: any) {
          const elapsed = Date.now() - stepStart;
          if (err instanceof StepTimeoutError) {
            step.status = 'timed_out';
            hasTimedOutStep = true;
            errors.push(err.message);
            nonCompletedStepStatus.set(step.stepId, 'timed_out');
            recordStepResult({
              stepId: step.stepId,
              agent: step.agent,
              status: 'timed_out',
              error: err.message,
              durationMs: elapsed,
            });
          } else if (signal.aborted) {
            step.status = 'cancelled';
            hasCancelledStep = true;
            nonCompletedStepStatus.set(step.stepId, 'cancelled');
            recordStepResult({
              stepId: step.stepId,
              agent: step.agent,
              status: 'cancelled',
              error: 'Step cancelled.',
              durationMs: elapsed,
            });
          } else {
            const msg = err?.message || String(err);
            step.status = 'failed';
            hasFailedStep = true;
            errors.push(msg);
            nonCompletedStepStatus.set(step.stepId, 'failed');
            recordStepResult({
              stepId: step.stepId,
              agent: step.agent,
              status: 'failed',
              error: msg,
              durationMs: elapsed,
            });
          }
        }
      }

      let overallStatus: ExecutionStatus;
      if (signal.aborted || hasCancelledStep) {
        overallStatus = 'cancelled';
      } else if (hasTimedOutStep && !hasCompletedStep) {
        overallStatus = 'timed_out';
      } else if (hasFailedStep && !hasCompletedStep) {
        overallStatus = 'failed';
      } else if (hasDeferredOrConfirmation || hasFailedStep || hasTimedOutStep) {
        overallStatus = hasCompletedStep
          ? 'partially_completed'
          : hasFailedStep
          ? 'failed'
          : 'deferred';
      } else if (hasCompletedStep) {
        overallStatus = 'completed';
      } else {
        overallStatus = 'skipped';
      }

      return {
        overallStatus,
        steps: stepResults,
        agentResults,
        proposedActions,
        modelsUsed,
        errors,
        warnings,
        updatedContext: sharedContext,
      };
    } finally {
      this.activeExecutionCount = Math.max(0, this.activeExecutionCount - 1);
    }
  }

  private async executeStepWithTimeout(
    fn: (step: TaskPlanStep, context: any, signal: AbortSignal) => Promise<AgentResult>,
    step: TaskPlanStep,
    context: any,
    parentSignal: AbortSignal
  ): Promise<AgentResult> {
    const stepController = new AbortController();
    const onParentAbort = () => {
      stepController.abort(parentSignal.reason || 'parent_aborted');
    };

    if (parentSignal.aborted) {
      stepController.abort(parentSignal.reason || 'parent_aborted');
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }

    let timer: NodeJS.Timeout | null = null;
    try {
      const timeoutPromise = new Promise<never>((_res, rej) => {
        timer = setTimeout(() => {
          stepController.abort(`step_timeout:${step.timeoutMs}ms`);
          rej(new StepTimeoutError(step.stepId, step.timeoutMs));
        }, step.timeoutMs);
      });

      return await Promise.race([
        fn(step, context, stepController.signal),
        timeoutPromise,
      ]);
    } finally {
      if (timer) clearTimeout(timer);
      parentSignal.removeEventListener('abort', onParentAbort);
    }
  }
}

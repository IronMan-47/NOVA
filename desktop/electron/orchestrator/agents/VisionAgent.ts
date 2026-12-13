import type { BrowserWindow } from 'electron';
import { DEFAULT_VISION_MODEL_TAG } from '../../intelligence/ModelManager';
import {
  DEFAULT_VISION_TIMEOUT_MS,
  type VisionAnalysisService,
} from '../../perception/VisionAnalysisService';
import type { PerceptionService } from '../../perception/PerceptionService';
import type { VisionPresetId } from '../../../src/types/perception';
import type {
  AgentContext,
  AgentResult,
  SpecialistAgent,
  TaskPlanStep,
} from '../../../src/types/orchestrator';
import { sanitizeAndBoundText } from '../ContextManager';
import type { InferenceScheduler } from '../InferenceScheduler';
import type { OrchestratorModelRouter } from '../OrchestratorModelRouter';

export const DEFAULT_VISION_SNAPSHOT_FRESHNESS_MS = 60_000;

export function inferVisionPresetFromPrompt(
  prompt: string,
  explicitPreset?: VisionPresetId
): VisionPresetId {
  if (explicitPreset) {
    return explicitPreset;
  }
  const lower = (prompt || '').toLowerCase();
  if (/\b(?:errors?|exceptions?|stack\s*traces?|warnings?|failed|bugs?)\b/.test(lower)) {
    return 'find_errors';
  }
  if (/\b(?:code|function|typescript|javascript|python|syntax|editor)\b/.test(lower)) {
    return 'explain_code';
  }
  if (/\b(?:diagram|chart|graph|architecture|flowchart)\b/.test(lower)) {
    return 'explain_diagram';
  }
  if (/\b(?:extract|read|copy)\s+(?:the\s+)?(?:visible\s+)?text\b/.test(lower)) {
    return 'extract_text';
  }
  if (/\b(?:ui|layout|button|menu|toolbar|interface)\b/.test(lower)) {
    return 'ui_analysis';
  }
  if (/\b(?:what\s+app|application|workflow)\b/.test(lower)) {
    return 'explain_app';
  }
  return 'general_summary';
}

export interface VisionAgentDeps {
  visionAnalysisService?: Pick<VisionAnalysisService, 'analyzeCurrentScreen' | 'cancelAnalysis'> | null;
  perceptionService?: Pick<PerceptionService, 'getLatestSnapshot'> | null;
  modelRouter?: Pick<OrchestratorModelRouter, 'routeVisionInference' | 'selectModel' | 'abort'> | null;
  scheduler?: Pick<InferenceScheduler, 'enqueue'> | null;
  getMainWindow?: () => BrowserWindow | null;
  snapshotFreshnessMs?: number;
}

/**
 * M3.3 VisionAgent.
 *
 * Reuses AURA's VisionAnalysisService and Qwen3-VL 8B routing without bypassing
 * user-initiated capture requirements or analyzing stale screenshots silently.
 */
export class VisionAgent implements SpecialistAgent {
  public readonly name = 'vision' as const;
  public readonly supportedActions = ['analyze_screen'] as const;

  private readonly visionAnalysisService?: Pick<VisionAnalysisService, 'analyzeCurrentScreen' | 'cancelAnalysis'> | null;
  private readonly perceptionService?: Pick<PerceptionService, 'getLatestSnapshot'> | null;
  private readonly modelRouter?: Pick<OrchestratorModelRouter, 'routeVisionInference' | 'selectModel' | 'abort'> | null;
  private readonly scheduler?: Pick<InferenceScheduler, 'enqueue'> | null;
  private readonly getMainWindow?: () => BrowserWindow | null;
  private readonly snapshotFreshnessMs: number;

  constructor(deps?: VisionAgentDeps) {
    this.visionAnalysisService = deps?.visionAnalysisService ?? null;
    this.perceptionService = deps?.perceptionService ?? null;
    this.modelRouter = deps?.modelRouter ?? null;
    this.scheduler = deps?.scheduler ?? null;
    this.getMainWindow = deps?.getMainWindow;
    this.snapshotFreshnessMs = deps?.snapshotFreshnessMs ?? DEFAULT_VISION_SNAPSHOT_FRESHNESS_MS;
  }

  public canExecute(step: TaskPlanStep): boolean {
    return step.agent === this.name && step.action === 'analyze_screen';
  }

  public async execute(
    step: TaskPlanStep,
    context: AgentContext,
    signal: AbortSignal
  ): Promise<AgentResult> {
    const startedAt = Date.now();
    const warnings: string[] = [];

    if (signal.aborted) {
      return this.makeFailure(startedAt, 'cancelled', 'VisionAgent cancelled before execution.', warnings);
    }

    // 1. Reuse fresh recent vision output if captured very recently for the same screen session
    if (!context.captureId && !context.sourceId && context.perception?.visionAnalysisExcerpt) {
      const ageMs = Date.now() - context.perception.capturedAt;
      if (ageMs <= this.snapshotFreshnessMs) {
        const cleanSummary = sanitizeAndBoundText(context.perception.visionAnalysisExcerpt, 1500).text;
        return {
          agent: this.name,
          action: step.action,
          status: 'completed',
          summary: cleanSummary,
          facts: [
            `Reused fresh vision analysis captured ${Math.round(ageMs / 1000)}s ago (${context.perception.sourceName || 'screen'}).`,
            ...(context.perception.applicationName
              ? [`Observed app: ${context.perception.applicationName}`]
              : []),
          ],
          warnings,
          proposedActions: [],
          modelUsed: context.perception.visionModel || DEFAULT_VISION_MODEL_TAG,
          providerId: 'ollama',
          startedAt,
          completedAt: Date.now(),
          durationMs: Date.now() - startedAt,
        };
      }
      return this.makeFailure(
        startedAt,
        'failed',
        `Previous screenshot observation is stale (${Math.round(ageMs / 1000)}s old). Request a fresh capture before analyzing.`,
        warnings
      );
    }

    // 2. Explicit pre-captured single-use captureId routed through Qwen3-VL 8B
    if (context.captureId) {
      if (!this.modelRouter) {
        return this.makeFailure(
          startedAt,
          'failed',
          'OrchestratorModelRouter is unavailable for VisionAgent captureId analysis.',
          warnings
        );
      }

      const routeCheck = await this.modelRouter.selectModel({
        requiredCapability: 'vision',
        hasImages: true,
      });
      if (!routeCheck.ok || !routeCheck.model) {
        return this.makeFailure(
          startedAt,
          'failed',
          routeCheck.reason || 'Qwen3-VL 8B is unavailable for visual analysis.',
          warnings
        );
      }

      if (signal.aborted) {
        return this.makeFailure(startedAt, 'cancelled', 'VisionAgent cancelled before inference.', warnings);
      }

      const visReqId = `${context.requestId}-${step.stepId}`;
      const runInference = async (execSignal: AbortSignal) =>
        this.modelRouter!.routeVisionInference(
          {
            requestId: visReqId,
            captureId: context.captureId,
            messages: [
              {
                role: 'user',
                content: context.userText || step.description,
              },
            ],
            options: {
              num_ctx: 4096,
              keep_alive: '2m',
              inactivityTimeoutMs: context.timeoutMs || step.timeoutMs || DEFAULT_VISION_TIMEOUT_MS,
            },
          },
          {
            targetModel: routeCheck.model,
            abortSignal: execSignal,
          }
        );

      try {
        const res = this.scheduler
          ? await this.scheduler.enqueue(
              {
                taskId: visReqId,
                requestId: context.requestId,
                kind: 'vision',
                timeoutMs: step.timeoutMs || DEFAULT_VISION_TIMEOUT_MS,
                abortSignal: signal,
              },
              ({ signal: schedSignal }) => runInference(schedSignal)
            )
          : await runInference(signal);

        if (signal.aborted) {
          return this.makeFailure(startedAt, 'cancelled', 'VisionAgent cancelled during inference.', warnings);
        }
        if (res.error || !res.text.trim()) {
          return this.makeFailure(
            startedAt,
            'failed',
            res.error || 'Qwen3-VL returned no visible analysis.',
            warnings
          );
        }

        const safeText = sanitizeAndBoundText(res.text, 1800).text;
        return {
          agent: this.name,
          action: step.action,
          status: 'completed',
          summary: safeText,
          facts: [
            `Visual analysis completed using ${res.model || routeCheck.model}.`,
            safeText.slice(0, 220),
          ],
          warnings,
          proposedActions: [],
          modelUsed: res.model || routeCheck.model,
          providerId: routeCheck.providerId || 'ollama',
          startedAt,
          completedAt: Date.now(),
          durationMs: Date.now() - startedAt,
        };
      } catch (err: any) {
        if (signal.aborted || err?.code === 'SCHEDULER_CANCELLED') {
          return this.makeFailure(startedAt, 'cancelled', 'VisionAgent cancelled.', warnings);
        }
        if (err?.code === 'SCHEDULER_TIMEOUT') {
          return this.makeFailure(startedAt, 'timed_out', err.message, warnings);
        }
        return this.makeFailure(startedAt, 'failed', err?.message || String(err), warnings);
      }
    }

    // 3. Explicit user-selected capture source via VisionAnalysisService
    if (context.sourceId && this.visionAnalysisService) {
      const visReqId = `${context.requestId}-${step.stepId}`;
      const presetId = inferVisionPresetFromPrompt(context.userText, context.presetId);
      const onAbort = () => {
        this.visionAnalysisService?.cancelAnalysis(visReqId);
      };
      signal.addEventListener('abort', onAbort, { once: true });

      try {
        const analysisRes = await this.visionAnalysisService.analyzeCurrentScreen(
          {
            requestId: visReqId,
            sourceId: context.sourceId,
            presetId,
            prompt: context.userText,
            useLatestLiveFrame: false,
            timeoutMs: step.timeoutMs || DEFAULT_VISION_TIMEOUT_MS,
          },
          this.getMainWindow?.() ?? null
        );

        if (signal.aborted || analysisRes.stage === 'cancelled') {
          return this.makeFailure(startedAt, 'cancelled', 'Vision analysis cancelled.', warnings);
        }
        if (analysisRes.stage === 'timed_out') {
          return this.makeFailure(
            startedAt,
            'timed_out',
            analysisRes.error || 'Vision analysis timed out.',
            warnings
          );
        }
        if (!analysisRes.ok || !analysisRes.analysis.trim()) {
          return this.makeFailure(
            startedAt,
            'failed',
            analysisRes.error || 'VisionAnalysisService did not produce analysis output.',
            warnings
          );
        }

        const safeAnalysis = sanitizeAndBoundText(analysisRes.analysis, 1800).text;
        const facts: string[] = [];
        if (analysisRes.observedApp) facts.push(`Observed application: ${analysisRes.observedApp}`);
        if (analysisRes.windowTitle) {
          facts.push(`Window title: ${sanitizeAndBoundText(analysisRes.windowTitle, 140).text}`);
        }
        facts.push(`Summary: ${safeAnalysis.slice(0, 220)}`);

        return {
          agent: this.name,
          action: step.action,
          status: 'completed',
          summary: safeAnalysis,
          facts,
          warnings,
          proposedActions: [],
          modelUsed: analysisRes.model || DEFAULT_VISION_MODEL_TAG,
          providerId: 'ollama',
          startedAt,
          completedAt: Date.now(),
          durationMs: Date.now() - startedAt,
        };
      } catch (err: any) {
        return this.makeFailure(startedAt, 'failed', err?.message || String(err), warnings);
      } finally {
        signal.removeEventListener('abort', onAbort);
      }
    }

    // Check whether latest PerceptionService snapshot exists but is stale or lacks visual analysis
    const latestSnap = this.perceptionService?.getLatestSnapshot() ?? null;
    if (latestSnap) {
      const ageMs = Date.now() - latestSnap.timestamp;
      if (ageMs > this.snapshotFreshnessMs) {
        return this.makeFailure(
          startedAt,
          'failed',
          `Stored perception snapshot is stale (${Math.round(ageMs / 1000)}s old). Provide a fresh captureId or sourceId.`,
          warnings
        );
      }
    }

    return this.makeFailure(
      startedAt,
      'failed',
      'No user-initiated captureId or selected sourceId was provided for VisionAgent.',
      warnings
    );
  }

  private makeFailure(
    startedAt: number,
    status: 'failed' | 'cancelled' | 'timed_out',
    error: string,
    warnings: string[]
  ): AgentResult {
    const completedAt = Date.now();
    return {
      agent: this.name,
      action: 'analyze_screen',
      status,
      summary: '',
      facts: [],
      warnings,
      error,
      proposedActions: [],
      startedAt,
      completedAt,
      durationMs: completedAt - startedAt,
    };
  }
}

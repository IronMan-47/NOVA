import type { ApplicationCloser } from '../../applicationCloser';
import type { ApplicationRegistry } from '../../applicationRegistry';
import type { ActiveWindowService } from '../../perception/ActiveWindowService';
import type { PerceptionService } from '../../perception/PerceptionService';
import type {
  AgentContext,
  AgentResult,
  SpecialistAgent,
  TaskPlanStep,
} from '../../../src/types/orchestrator';
import { sanitizeAndBoundText } from '../ContextManager';

export const DEFAULT_DESKTOP_SNAPSHOT_FRESHNESS_MS = 60_000;

export interface DesktopContextAgentDeps {
  perceptionService?: Pick<PerceptionService, 'getLatestSnapshot'> | null;
  activeWindowService?: Pick<ActiveWindowService, 'getActiveWindow'> | null;
  applicationRegistry?: Pick<
    ApplicationRegistry,
    'getApplications' | 'resolveApplication'
  > | null;
  applicationCloser?: Pick<ApplicationCloser, 'checkRunning'> | null;
  snapshotFreshnessMs?: number;
}

/**
 * M3.3 DesktopContextAgent (Strictly Read-Only).
 *
 * Inspects active window, latest perception snapshot, and registered/running
 * applications using existing M2/M5 read-only services. Never launches, closes,
 * clicks, types, or starts continuous screen capture.
 */
export class DesktopContextAgent implements SpecialistAgent {
  public readonly name = 'desktop_context' as const;
  public readonly supportedActions = ['inspect_desktop_context'] as const;

  private readonly perceptionService?: Pick<PerceptionService, 'getLatestSnapshot'> | null;
  private readonly activeWindowService?: Pick<ActiveWindowService, 'getActiveWindow'> | null;
  private readonly applicationRegistry?: Pick<
    ApplicationRegistry,
    'getApplications' | 'resolveApplication'
  > | null;
  private readonly applicationCloser?: Pick<ApplicationCloser, 'checkRunning'> | null;
  private readonly snapshotFreshnessMs: number;

  constructor(deps?: DesktopContextAgentDeps) {
    this.perceptionService = deps?.perceptionService ?? null;
    this.activeWindowService = deps?.activeWindowService ?? null;
    this.applicationRegistry = deps?.applicationRegistry ?? null;
    this.applicationCloser = deps?.applicationCloser ?? null;
    this.snapshotFreshnessMs = deps?.snapshotFreshnessMs ?? DEFAULT_DESKTOP_SNAPSHOT_FRESHNESS_MS;
  }

  public canExecute(step: TaskPlanStep): boolean {
    return step.agent === this.name && step.action === 'inspect_desktop_context';
  }

  public async execute(
    step: TaskPlanStep,
    context: AgentContext,
    signal: AbortSignal
  ): Promise<AgentResult> {
    const startedAt = Date.now();
    const facts: string[] = [];
    const warnings: string[] = [];

    if (signal.aborted) {
      return this.makeResult(startedAt, 'cancelled', '', facts, warnings, 'DesktopContextAgent cancelled.');
    }

    // Reject unsupported / mutating actions defensively
    if (step.action !== 'inspect_desktop_context') {
      return this.makeResult(
        startedAt,
        'failed',
        '',
        facts,
        warnings,
        `DesktopContextAgent only permits read-only inspection; rejected "${step.action}".`
      );
    }

    // 1. Live active window inspection (no screenshot capture or UI automation mutation)
    let liveActiveApp: string | null = null;
    let liveWindowTitle: string | null = null;

    if (this.activeWindowService) {
      try {
        const winRes = await this.activeWindowService.getActiveWindow({ includeUiElements: false });
        if (signal.aborted) {
          return this.makeResult(startedAt, 'cancelled', '', facts, warnings, 'DesktopContextAgent cancelled.');
        }

        if (winRes.error) {
          warnings.push(`ActiveWindowService reported: ${winRes.error}`);
        }
        if (winRes.activeWindow) {
          const aw = winRes.activeWindow;
          liveActiveApp = aw.isAuraWindow ? 'AURA (in foreground)' : aw.processName;
          liveWindowTitle = sanitizeAndBoundText(aw.windowTitle || '', 160).text;
          facts.push(
            `[active_window_live] Foreground application: ${liveActiveApp} (PID ${aw.processId}), title: "${liveWindowTitle || 'Untitled'}", bounds: ${aw.bounds.width}x${aw.bounds.height}.`
          );
        } else {
          warnings.push('[active_window_live] No active foreground window metadata available.');
        }
      } catch (err: any) {
        warnings.push(`[active_window_live] Inspection error: ${err?.message || String(err)}`);
      }
    } else {
      warnings.push('[active_window_live] ActiveWindowService is unavailable.');
    }

    // 2. Existing PerceptionSnapshot inspection (freshness-checked, never captures independently)
    const snap = this.perceptionService?.getLatestSnapshot() ?? null;
    if (snap) {
      const ageMs = Math.max(0, Date.now() - snap.timestamp);
      const freshnessTag = ageMs > this.snapshotFreshnessMs ? 'stale' : 'fresh';
      if (freshnessTag === 'stale') {
        warnings.push(
          `[perception_snapshot] Latest perception snapshot is stale (${Math.round(ageMs / 1000)}s old).`
        );
      }

      const snapApp = snap.observed.applicationName || snap.observed.activeWindow?.processName || 'Unknown';
      const snapTitle = snap.observed.activeWindow?.windowTitle || snap.observed.sourceName || 'N/A';
      facts.push(
        `[perception_snapshot:${freshnessTag}] Source="${snap.observed.sourceType || 'screen'}", app="${sanitizeAndBoundText(snapApp, 100).text}", title="${sanitizeAndBoundText(snapTitle, 140).text}", ocrAvailable=${snap.ocrDerived.available}, uiElements=${snap.uiElements.length}.`
      );
    } else if (context.perception) {
      const ageMs = Math.max(0, Date.now() - context.perception.capturedAt);
      const freshnessTag = ageMs > this.snapshotFreshnessMs ? 'stale' : 'fresh';
      if (freshnessTag === 'stale') {
        warnings.push(
          `[context_perception] Cached perception metadata is stale (${Math.round(ageMs / 1000)}s old).`
        );
      }
      facts.push(
        `[context_perception:${freshnessTag}] App="${context.perception.applicationName || 'Unknown'}", window="${context.perception.windowTitle || 'Unknown'}".`
      );
    } else {
      warnings.push('[perception_snapshot] No desktop screenshot perception snapshot has been captured yet.');
    }

    // 3. Read-only application registry & process status check if user asked about a specific app
    const appRunningMatch = context.userText.match(
      /^(?:is|check\s+if)\s+([a-zA-Z0-9 .+\-_]{2,40}?)\s+(?:currently\s+)?running/i
    );

    if (this.applicationRegistry) {
      try {
        const apps = this.applicationRegistry.getApplications();
        facts.push(`[application_registry] ${apps.length} discovered local applications indexed.`);

        if (appRunningMatch?.[1]) {
          const query = appRunningMatch[1].trim();
          const resolved = this.applicationRegistry.resolveApplication(query);
          if (!resolved.notFound && resolved.app) {
            if (this.applicationCloser) {
              const running = await this.applicationCloser.checkRunning({ appId: resolved.app.id });
              facts.push(
                `[process_check] "${resolved.app.displayName}" running=${running.isRunning} (instances=${running.runningCount}).`
              );
            } else {
              warnings.push(`[process_check] Process inspection helper unavailable for "${resolved.app.displayName}".`);
            }
          } else if (this.applicationCloser) {
            const running = await this.applicationCloser.checkRunning({ query });
            facts.push(
              `[process_check] Query "${query}" running=${running.isRunning} (instances=${running.runningCount}).`
            );
          } else {
            warnings.push(`[application_registry] Application "${query}" status could not be resolved.`);
          }
        }
      } catch (err: any) {
        warnings.push(`[application_registry] Lookup error: ${err?.message || String(err)}`);
      }
    } else {
      warnings.push('[application_registry] ApplicationRegistry information is unavailable.');
    }

    if (signal.aborted) {
      return this.makeResult(startedAt, 'cancelled', '', facts, warnings, 'DesktopContextAgent cancelled.');
    }

    if (facts.length === 0) {
      return this.makeResult(
        startedAt,
        'failed',
        '',
        facts,
        warnings,
        'No desktop context sources were available to inspect.'
      );
    }

    const summary = facts.join('\n');
    return this.makeResult(startedAt, 'completed', summary, facts, warnings);
  }

  private makeResult(
    startedAt: number,
    status: AgentResult['status'],
    summary: string,
    facts: string[],
    warnings: string[],
    error?: string
  ): AgentResult {
    const completedAt = Date.now();
    return {
      agent: this.name,
      action: 'inspect_desktop_context',
      status,
      summary,
      facts,
      warnings,
      error,
      proposedActions: [],
      startedAt,
      completedAt,
      durationMs: completedAt - startedAt,
    };
  }
}

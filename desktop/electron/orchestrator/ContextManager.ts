import { McpToolExecutor } from '../mcp/toolExecutor';
import { redactSensitiveText } from '../perception/redaction';
import type { PerceptionSnapshot, VisionAnalysisResult } from '../../src/types/perception';
import type { UserPersonalProfile } from '../../src/types/personalContext';
import type {
  AgentContext,
  AgentResult,
  BoundedPerceptionSummary,
  ConversationContextSnapshot,
  OrchestratorConversationMessage,
  OrchestratorRequest,
  SanitizedToolSummary,
  SharedExecutionContext,
  TaskStep,
  UntrustedDataSource,
  UntrustedTextEnvelope,
} from '../../src/types/orchestrator';

export interface ContextManagerConfig {
  maxMessages: number;
  totalCharBudget: number;
  maxMessageChars: number;
  maxProfileChars: number;
  maxPerceptionOcrChars: number;
  maxUiLabels: number;
  maxUiLabelChars: number;
  maxVisionExcerptChars: number;
  maxToolSummaries: number;
  maxToolSummaryChars: number;
  maxAgentResultChars: number;
}

export const DEFAULT_CONTEXT_MANAGER_CONFIG: ContextManagerConfig = {
  maxMessages: 8,
  totalCharBudget: 6000,
  maxMessageChars: 600,
  maxProfileChars: 600,
  maxPerceptionOcrChars: 500,
  maxUiLabels: 8,
  maxUiLabelChars: 80,
  maxVisionExcerptChars: 600,
  maxToolSummaries: 6,
  maxToolSummaryChars: 500,
  maxAgentResultChars: 500,
};

export interface RawToolSummaryInput {
  toolName: string;
  serverId?: string;
  status: 'ok' | 'error' | 'skipped';
  source: UntrustedDataSource;
  rawText: string;
  recordedAt?: number;
}

export interface BuildContextParams {
  request: OrchestratorRequest;
  conversationSnapshot?: ConversationContextSnapshot | null;
  personalProfile?: Partial<UserPersonalProfile> | null;
  perceptionSnapshot?: PerceptionSnapshot | null;
  visionResult?: VisionAnalysisResult | null;
  toolSummaries?: ReadonlyArray<RawToolSummaryInput>;
  priorAgentResults?: Readonly<Record<string, AgentResult>>;
}

const DATA_URI_IMAGE_REGEX = /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/gi;
const LONG_BASE64_BLOB_REGEX = /(^|[\s"':,=])([A-Za-z0-9+/]{200,}={0,2})(?=$|[\s"',;])/g;

const PROFILE_SECRET_PATTERN =
  /\b(password|passwd|pwd|secret|api[_-]?key|bearer|credit[_-]?card|ssn|bank[_-]?account|auth[_-]?token)\b/i;

/**
 * Strips embedded base64 blobs / data URIs, applies secret redaction, and enforces a character limit.
 */
export function sanitizeAndBoundText(
  rawText: string,
  maxChars: number
): {
  text: string;
  rawLength: number;
  truncated: boolean;
  redactedCount: number;
} {
  if (!rawText || typeof rawText !== 'string') {
    return { text: '', rawLength: 0, truncated: false, redactedCount: 0 };
  }

  const rawLength = rawText.length;
  let cleaned = rawText
    .replace(DATA_URI_IMAGE_REGEX, '[OMITTED_IMAGE_DATA]')
    .replace(LONG_BASE64_BLOB_REGEX, '$1[OMITTED_BASE64_BLOB]');

  const redaction = redactSensitiveText(cleaned);
  cleaned = redaction.redacted.trim();

  let truncated = false;
  if (maxChars >= 0 && cleaned.length > maxChars) {
    truncated = true;
    const safeLimit = Math.max(0, maxChars - 3);
    cleaned = maxChars >= 3 ? `${cleaned.slice(0, safeLimit).trimEnd()}...` : cleaned.slice(0, maxChars);
  }

  return {
    text: cleaned,
    rawLength,
    truncated,
    redactedCount: redaction.redactionCount,
  };
}

/**
 * Wraps untrusted desktop/external text inside prompt-injection-resistant boundaries
 * after redaction, image-blob stripping, and bounding.
 */
export function sanitizeUntrustedText(
  source: UntrustedDataSource,
  label: string,
  rawText: string,
  maxChars: number
): UntrustedTextEnvelope {
  const bounded = sanitizeAndBoundText(rawText, maxChars);
  const mcpSanitized = McpToolExecutor.sanitizeExternalContent(bounded.text);

  return {
    source,
    label,
    sanitizedText: mcpSanitized.sanitized,
    rawLength: bounded.rawLength,
    truncated: bounded.truncated,
    redactedCount: bounded.redactedCount,
    injectionFlagged: mcpSanitized.flagged,
  };
}

/**
 * Validates and bounds an explicit conversation snapshot passed from the renderer.
 * ConversationManager in the renderer remains the sole persistence owner.
 */
export function validateAndBoundConversationSnapshot(
  snapshot: ConversationContextSnapshot | null | undefined,
  config: Pick<ContextManagerConfig, 'maxMessages' | 'maxMessageChars'>
): {
  conversationId: string;
  messages: OrchestratorConversationMessage[];
  truncated: boolean;
} {
  if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.messages)) {
    return {
      conversationId: typeof snapshot?.conversationId === 'string' ? snapshot.conversationId.trim() : '',
      messages: [],
      truncated: false,
    };
  }

  const conversationId =
    typeof snapshot.conversationId === 'string' ? snapshot.conversationId.trim() : '';

  const validMessages = snapshot.messages.filter(
    (m) =>
      m &&
      (m.role === 'user' || m.role === 'assistant' || m.role === 'system') &&
      typeof m.content === 'string' &&
      m.content.trim().length > 0
  );

  const countTruncated = validMessages.length > config.maxMessages;
  const sliced = validMessages.slice(-config.maxMessages);

  let contentTruncated = false;
  const boundedMessages: OrchestratorConversationMessage[] = sliced.map((msg, idx) => {
    const clean = sanitizeAndBoundText(msg.content, config.maxMessageChars);
    if (clean.truncated) {
      contentTruncated = true;
    }
    // Intentionally omit screenshotPreview / any image payload properties.
    return {
      id: typeof msg.id === 'string' && msg.id.trim() ? msg.id.trim() : `msg-${idx}`,
      role: msg.role,
      content: clean.text,
      timestamp: typeof msg.timestamp === 'number' && Number.isFinite(msg.timestamp) ? msg.timestamp : 0,
      hasScreenshot: Boolean(msg.hasScreenshot),
    };
  });

  return {
    conversationId,
    messages: boundedMessages,
    truncated: countTruncated || contentTruncated,
  };
}

export class ContextManager {
  private readonly config: ContextManagerConfig;

  constructor(config?: Partial<ContextManagerConfig>) {
    this.config = {
      ...DEFAULT_CONTEXT_MANAGER_CONFIG,
      ...(config || {}),
    };
  }

  public getConfig(): ContextManagerConfig {
    return { ...this.config };
  }

  /**
   * Assembles an immutable, bounded, redacted SharedExecutionContext for a single
   * orchestrator request without mutating any input structures or accessing localStorage.
   */
  public buildContext(params: BuildContextParams): SharedExecutionContext {
    const createdAt = Date.now();
    const truncatedSections: string[] = [];

    const requestUserClean = sanitizeAndBoundText(params.request.userText || '', this.config.maxMessageChars);
    if (requestUserClean.truncated) {
      truncatedSections.push('userText');
    }

    let remainingBudget = Math.max(0, this.config.totalCharBudget - requestUserClean.text.length);

    // 1. Conversation snapshot (validated & bounded, never reads renderer localStorage)
    const rawSnapshot = params.conversationSnapshot ?? params.request.conversationSnapshot ?? null;
    const convBounded = validateAndBoundConversationSnapshot(rawSnapshot, this.config);
    if (convBounded.truncated) {
      truncatedSections.push('recentMessages');
    }

    const recentMessages: OrchestratorConversationMessage[] = [];
    // Retain newest messages first within remainingBudget, then restore chronological order
    for (let i = convBounded.messages.length - 1; i >= 0; i--) {
      const msg = convBounded.messages[i];
      if (msg.content.length <= remainingBudget) {
        recentMessages.unshift(msg);
        remainingBudget -= msg.content.length;
      } else if (remainingBudget >= 32) {
        const shrunk = sanitizeAndBoundText(msg.content, remainingBudget);
        recentMessages.unshift({
          ...msg,
          content: shrunk.text,
        });
        remainingBudget = 0;
        if (!truncatedSections.includes('recentMessages')) {
          truncatedSections.push('recentMessages');
        }
        break;
      } else {
        if (!truncatedSections.includes('recentMessages')) {
          truncatedSections.push('recentMessages');
        }
        break;
      }
    }

    const conversationId =
      params.request.conversationId?.trim() ||
      convBounded.conversationId ||
      `ephemeral-${params.request.requestId}`;

    // 2. Personal profile (only when explicitly enabled, sanitized & budgeted)
    let personalProfileSummary: string | undefined;
    if (params.personalProfile && params.personalProfile.personalizationEnabled) {
      const rawProfileText = this.formatProfileSummary(params.personalProfile);
      const profileCap = Math.min(this.config.maxProfileChars, remainingBudget);
      if (rawProfileText && profileCap >= 24) {
        const boundedProfile = sanitizeAndBoundText(rawProfileText, profileCap);
        personalProfileSummary = boundedProfile.text;
        remainingBudget = Math.max(0, remainingBudget - boundedProfile.text.length);
        if (boundedProfile.truncated) {
          truncatedSections.push('personalProfile');
        }
      } else if (rawProfileText) {
        truncatedSections.push('personalProfile');
      }
    }

    // 3. Perception snapshot + optional VisionAnalysisResult (no screenshot base64!)
    const perception = this.buildBoundedPerception(
      params.perceptionSnapshot ?? params.visionResult?.snapshot ?? null,
      params.visionResult ?? null,
      remainingBudget,
      truncatedSections
    );
    if (perception) {
      const pCost = this.estimatePerceptionChars(perception);
      remainingBudget = Math.max(0, remainingBudget - Math.min(remainingBudget, pCost));
    }

    // 4. Sanitized tool summaries (untrusted data wrapped in XML boundaries)
    const toolSummaries: SanitizedToolSummary[] = [];
    const inputTools = (params.toolSummaries || []).slice(-this.config.maxToolSummaries);
    if ((params.toolSummaries?.length || 0) > this.config.maxToolSummaries) {
      truncatedSections.push('toolSummaries');
    }

    for (const tool of inputTools) {
      const cap = Math.min(this.config.maxToolSummaryChars, remainingBudget);
      if (cap < 32) {
        if (!truncatedSections.includes('toolSummaries')) {
          truncatedSections.push('toolSummaries');
        }
        break;
      }
      const envelope = sanitizeUntrustedText(
        tool.source,
        tool.toolName,
        tool.rawText,
        cap
      );
      if (envelope.truncated && !truncatedSections.includes('toolSummaries')) {
        truncatedSections.push('toolSummaries');
      }
      toolSummaries.push({
        toolName: tool.toolName,
        serverId: tool.serverId,
        status: tool.status,
        summary: envelope,
        recordedAt: tool.recordedAt ?? createdAt,
      });
      remainingBudget = Math.max(0, remainingBudget - Math.min(remainingBudget, envelope.sanitizedText.length));
    }

    // 5. Prior agent results (copied & bounded)
    const agentResults: Record<string, AgentResult> = {};
    if (params.priorAgentResults) {
      for (const [stepId, res] of Object.entries(params.priorAgentResults)) {
        const summaryCap = Math.min(this.config.maxAgentResultChars, Math.max(0, remainingBudget));
        const cleanSummary = sanitizeAndBoundText(res.summary, summaryCap);
        if (cleanSummary.truncated && !truncatedSections.includes('agentResults')) {
          truncatedSections.push('agentResults');
        }
        agentResults[stepId] = {
          ...res,
          summary: cleanSummary.text,
          facts: res.facts.map((f) => sanitizeAndBoundText(f, 200).text).filter(Boolean),
          warnings: [...res.warnings],
          proposedActions: res.proposedActions.map((a) => ({ ...a })),
        };
        remainingBudget = Math.max(0, remainingBudget - Math.min(remainingBudget, cleanSummary.text.length));
      }
    }

    const usedChars = Math.max(0, this.config.totalCharBudget - remainingBudget);

    return {
      requestId: params.request.requestId,
      conversationId,
      userText: requestUserClean.text,
      createdAt,
      charBudget: this.config.totalCharBudget,
      usedChars,
      truncatedSections,
      recentMessages,
      personalProfileSummary,
      perception,
      toolSummaries,
      agentResults,
      errors: [],
      warnings: [],
    };
  }

  /**
   * Produces a read-only AgentContext view for a single specialist step.
   */
  public createAgentContext(
    shared: SharedExecutionContext,
    step: TaskStep,
    abortSignal?: AbortSignal
  ): AgentContext {
    const clonedPrior: Record<string, AgentResult> = {};
    for (const [k, v] of Object.entries(shared.agentResults)) {
      clonedPrior[k] = {
        ...v,
        facts: [...v.facts],
        warnings: [...v.warnings],
        proposedActions: v.proposedActions.map((a) => ({ ...a })),
      };
    }

    return {
      requestId: shared.requestId,
      stepId: step.stepId,
      objective: step.objective,
      userText: shared.userText,
      conversationTail: shared.recentMessages.map((m) => ({ ...m })),
      personalProfileSummary: shared.personalProfileSummary,
      perception: shared.perception
        ? {
            ...shared.perception,
            uiaElementLabels: shared.perception.uiaElementLabels.map((u) => ({ ...u })),
            ocrExcerpt: shared.perception.ocrExcerpt ? { ...shared.perception.ocrExcerpt } : undefined,
          }
        : undefined,
      priorAgentResults: clonedPrior,
      toolSummaries: shared.toolSummaries.map((t) => ({
        ...t,
        summary: { ...t.summary },
      })),
      abortSignal,
    };
  }

  /**
   * Appends a bounded copy of a specialist AgentResult onto SharedExecutionContext
   * without exceeding the remaining character budget.
   */
  public recordAgentResult(
    shared: SharedExecutionContext,
    stepId: string,
    result: AgentResult
  ): SharedExecutionContext {
    const remaining = Math.max(0, shared.charBudget - shared.usedChars);
    const cap = Math.min(this.config.maxAgentResultChars, remaining);
    const cleanSummary = sanitizeAndBoundText(result.summary, cap);

    const updatedTruncated = [...shared.truncatedSections];
    if (cleanSummary.truncated && !updatedTruncated.includes(`agentResult:${stepId}`)) {
      updatedTruncated.push(`agentResult:${stepId}`);
    }

    const boundedResult: AgentResult = {
      ...result,
      summary: cleanSummary.text,
      facts: result.facts.slice(0, 8).map((f) => sanitizeAndBoundText(f, 200).text).filter(Boolean),
      warnings: [...result.warnings],
      proposedActions: result.proposedActions.map((a) => ({ ...a })),
    };

    return {
      ...shared,
      usedChars: Math.min(shared.charBudget, shared.usedChars + cleanSummary.text.length),
      truncatedSections: updatedTruncated,
      agentResults: {
        ...shared.agentResults,
        [stepId]: boundedResult,
      },
    };
  }

  private formatProfileSummary(profile: Partial<UserPersonalProfile>): string {
    const parts: string[] = [];
    const safePush = (label: string, val?: string | string[]) => {
      if (!val) return;
      const joined = Array.isArray(val) ? val.filter(Boolean).join(', ') : val;
      if (!joined.trim() || PROFILE_SECRET_PATTERN.test(joined)) return;
      parts.push(`${label}: ${joined.trim()}`);
    };

    safePush('Name', profile.name);
    safePush('Role', profile.role);
    safePush('Institution', profile.institution);
    safePush('Interests', profile.technicalInterests);
    safePush('Working Preferences', profile.workingPreferences);
    safePush('Current Projects', profile.currentProjects);
    safePush('Notes', profile.customNotes);

    return parts.join('\n');
  }

  private buildBoundedPerception(
    snapshot: PerceptionSnapshot | null,
    visionResult: VisionAnalysisResult | null,
    remainingBudget: number,
    truncatedSections: string[]
  ): BoundedPerceptionSummary | undefined {
    if (!snapshot && !visionResult) {
      return undefined;
    }

    let budget = remainingBudget;

    // UIA labels treated strictly as untrusted data
    const uiaCandidates = (snapshot?.uiElements || []).filter(
      (e) => e.evidenceSource === 'windows_uia'
    );
    if (uiaCandidates.length > this.config.maxUiLabels) {
      truncatedSections.push('uiElements');
    }

    const uiaElementLabels: UntrustedTextEnvelope[] = [];
    for (const el of uiaCandidates.slice(0, this.config.maxUiLabels)) {
      if (budget < 32) {
        if (!truncatedSections.includes('uiElements')) {
          truncatedSections.push('uiElements');
        }
        break;
      }
      const env = sanitizeUntrustedText(
        'ui_label',
        el.type,
        el.label,
        Math.min(this.config.maxUiLabelChars, budget)
      );
      uiaElementLabels.push(env);
      budget = Math.max(0, budget - Math.min(budget, env.sanitizedText.length));
    }

    // OCR excerpt (prefer snapshot redactedText, fallback to visionResult.ocrSnippet)
    const rawOcr = snapshot?.ocrDerived?.redactedText || visionResult?.ocrSnippet || '';
    let ocrExcerpt: UntrustedTextEnvelope | undefined;
    if (rawOcr.trim()) {
      const ocrCap = Math.min(this.config.maxPerceptionOcrChars, budget);
      if (ocrCap >= 32) {
        ocrExcerpt = sanitizeUntrustedText('ocr', 'screen_ocr', rawOcr, ocrCap);
        if (ocrExcerpt.truncated) {
          truncatedSections.push('perceptionOcr');
        }
        budget = Math.max(0, budget - Math.min(budget, ocrExcerpt.sanitizedText.length));
      } else {
        truncatedSections.push('perceptionOcr');
      }
    }

    let visionAnalysisExcerpt: string | undefined;
    if (visionResult?.analysis?.trim()) {
      const visCap = Math.min(this.config.maxVisionExcerptChars, budget);
      if (visCap >= 32) {
        const cleanVis = sanitizeAndBoundText(visionResult.analysis, visCap);
        visionAnalysisExcerpt = cleanVis.text;
        if (cleanVis.truncated) {
          truncatedSections.push('visionAnalysis');
        }
      } else {
        truncatedSections.push('visionAnalysis');
      }
    }

    const activeWin = snapshot?.observed?.activeWindow ?? null;
    const rawApp =
      snapshot?.observed?.applicationName ||
      activeWin?.processName ||
      visionResult?.observedApp ||
      null;
    const rawTitle =
      activeWin?.windowTitle ||
      snapshot?.observed?.sourceName ||
      visionResult?.windowTitle ||
      null;

    return {
      captureId: snapshot?.captureId ?? null,
      sessionId: snapshot?.sessionId ?? null,
      capturedAt: snapshot?.timestamp ?? visionResult?.timestamp ?? Date.now(),
      sourceType: snapshot?.observed?.sourceType ?? 'screen',
      sourceName: snapshot?.observed?.sourceName
        ? sanitizeAndBoundText(snapshot.observed.sourceName, 160).text
        : visionResult?.sourceName
        ? sanitizeAndBoundText(visionResult.sourceName, 160).text
        : null,
      applicationName: rawApp ? sanitizeAndBoundText(rawApp, 120).text : null,
      windowTitle: rawTitle ? sanitizeAndBoundText(rawTitle, 180).text : null,
      screenDimensions: snapshot?.observed?.screenDimensions
        ? { ...snapshot.observed.screenDimensions }
        : undefined,
      screenDiffSummary: snapshot?.observed?.screenDiff?.summary
        ? sanitizeAndBoundText(snapshot.observed.screenDiff.summary, 140).text
        : undefined,
      uiaElementLabels,
      ocrExcerpt,
      visionAnalysisExcerpt,
      visionModel: visionResult?.model,
    };
  }

  private estimatePerceptionChars(p: BoundedPerceptionSummary): number {
    let total =
      (p.applicationName?.length || 0) +
      (p.windowTitle?.length || 0) +
      (p.sourceName?.length || 0) +
      (p.screenDiffSummary?.length || 0) +
      (p.ocrExcerpt?.sanitizedText.length || 0) +
      (p.visionAnalysisExcerpt?.length || 0);
    for (const u of p.uiaElementLabels) {
      total += u.sanitizedText.length;
    }
    return total;
  }
}

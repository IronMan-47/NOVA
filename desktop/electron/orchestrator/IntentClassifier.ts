import { DesktopCommandRouter } from '../../src/services/desktop/desktopCommandRouter';
import { InfoCommandRouter } from '../../src/services/info/infoCommandRouter';
import { McpCommandRouter } from '../../src/services/mcp/mcpCommandRouter';
import type { IntentDecision } from '../../src/types/orchestrator';

export interface ClassifyInput {
  userText: string;
  captureId?: string;
  sourceId?: string;
}

const UNTRUSTED_ENVELOPE_REGEX =
  /<UNTRUSTED_EXTERNAL_CONTENT[^>]*>[\s\S]*?<\/UNTRUSTED_EXTERNAL_CONTENT>|<USER_CONTEXT[^>]*>[\s\S]*?<\/USER_CONTEXT>/gi;

// Explicit screen/visual analysis intents (strictly avoids matching general mentions like "screen tearing" or "screen size")
const VISION_INTENT_PATTERNS: RegExp[] = [
  /\b(?:analyze|analyse|inspect|describe|read|summarize|explain)\s+(?:this\s+|the\s+|my\s+)?(?:current\s+)?(?:screen|screenshot|capture|image|display|diagram|chart|ui)\b/i,
  /\b(?:what(?:'s|\s+is)\s+(?:currently\s+)?(?:visible\s+)?on\s+(?:my|the|this)\s+(?:screen|display)|what\s+do\s+you\s+see\s+on\s+(?:my|the)\s+screen)\b/i,
  /\b(?:look\s+at|check|see)\s+(?:my|the|this)\s+(?:current\s+)?(?:screen|screenshot|display)\b/i,
  /\b(?:extract|find)\s+(?:visible\s+text|errors|warnings)\s+(?:from|on)\s+(?:my|the|this)\s+(?:screen|screenshot)\b/i,
];

// Read-only desktop/window/process context inquiries (distinct from desktop launch/close actions)
const DESKTOP_CONTEXT_PATTERNS: RegExp[] = [
  /^(?:what|which)\s+(?:app|application|program|window)\s+(?:is|are)\s+(?:currently\s+)?(?:open|active|focused|in\s+focus|running)(?:\s+(?:right\s+now|now))?[?.!]*$/i,
  /^(?:what(?:'s|\s+is)\s+the\s+)?(?:active\s+window|focused\s+window|current\s+window(?:\s+title)?|foreground\s+(?:app|application|window))[?.!]*$/i,
  /^(?:is|check\s+if)\s+[a-zA-Z0-9 .+\-_]{2,40}\s+(?:currently\s+)?running(?:\s+right\s+now|\s+now)?[?.!]*$/i,
  /^(?:what|which)\s+(?:apps|applications|windows)\s+are\s+(?:currently\s+)?(?:open|running|installed)(?:\s+(?:right\s+now|on\s+my\s+pc|here))?[?.!]*$/i,
];

// Conservative coding / development patterns (avoids misclassifying conceptual "explain Rust/TS" questions)
const CODING_EXPLICIT_PATTERNS: RegExp[] = [
  /```[\s\S]+```/,
  /^(?:please\s+)?(?:write|implement|refactor|debug|fix|review|optimize|generate)\s+(?:a\s+|an\s+|the\s+|this\s+)?(?:typescript|javascript|python|react|node|sql|rust|go|html|css|vitest|unit\s+test|regex|code|function|method|class|component|hook|script|query|bug|error|stack\s*trace)\b/i,
  /^(?:please\s+)?explain\s+(?:this|the|my)\s+(?:typescript|javascript|python|react|sql|rust|code|function|method|class|component|hook|script|query|error|stack\s*trace)\b/i,
  /\b(?:TypeError|ReferenceError|SyntaxError|UnhandledPromiseRejection|stack\s*trace)\s*:/i,
];

// Very short deictic or non-actionable fragments that need clarification
const AMBIGUOUS_FRAGMENT_PATTERN =
  /^(?:do\s+it|do\s+that|fix\s+it|fix\s+that|check\s+it|check\s+that|run\s+it|open\s+it|close\s+it|help\s+me\s+with\s+that|help|something|anything|\?+|!+|\.+)$/i;

const MULTI_ACTION_CONNECTOR_PATTERN =
  /\b(?:and\s+then|then)\s+(?:open|close|search|analyze|summarize|explain|write|fix|check)\b/i;

const COMPOUND_VISUAL_CUES =
  /\b(?:look\s+at|check|inspect|analyze|analyse|read|see|explain)\b[\s\S]*\b(?:screen|screenshot|window|display|vs\s*code|vscode|editor|terminal)\b/i;
const COMPOUND_RESEARCH_CUES = /\b(?:research|search(?:\s+online|\s+the\s+web)?|look\s+up|find\s+why)\b/i;
const COMPOUND_CODING_CUES =
  /\b(?:suggest\s+(?:a\s+)?fix|fix\s+(?:it|this|the\s+(?:bug|error|code))|patch|debug|explain\s+the\s+code|write\s+(?:a\s+)?fix)\b/i;

const DESTRUCTIVE_ACTION_PATTERN =
  /^(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(?:(?:open|close|quit|exit|shut\s+down)\s+[^.!?\n]+?\s+and\s+)?(?:delete|remove|wipe|erase|format|uninstall|destroy|purge)\s+(?:all\s+)?(?:the\s+)?(.+?)[.!?]*$/i;

const INFORMATIONAL_QUESTION_GUARD =
  /^(?:what\s+is|what's|what\s+are|how\s+do\s+i|how\s+to|how\s+can\s+i|why\s+is|why\s+do|where\s+is|is\s+there|does\s+|do\s+you\s+know)\b/i;

/**
 * M3.1 Deterministic IntentClassifier.
 *
 * Security & Architecture invariants:
 * - Zero LLM calls for intent classification.
 * - Composes AURA's existing DesktopCommandRouter, McpCommandRouter, and InfoCommandRouter.
 * - Treats OCR text, window titles, emails, and embedded <UNTRUSTED_EXTERNAL_CONTENT>
 *   blocks as inert untrusted input, never as classifier instructions.
 * - Never executes desktop actions during classification.
 */
export class IntentClassifier {
  public classify(input: ClassifyInput): IntentDecision {
    const rawUserText = typeof input.userText === 'string' ? input.userText : '';
    const trimmed = rawUserText.trim();

    // Strip any embedded untrusted envelopes so external content cannot hijack intent routing.
    const cleanText = trimmed.replace(UNTRUSTED_ENVELOPE_REGEX, '').trim();

    if (!cleanText && !input.captureId) {
      return {
        intent: 'unsupported_or_ambiguous',
        confidence: 0.95,
        rationale: 'Empty or non-actionable user request after excluding untrusted envelopes.',
        suggestedAgents: [],
        requiresVision: false,
        isMultiStep: false,
        classifiedBy: 'deterministic',
        preservedUserText: rawUserText,
        matchedRouter: 'none',
        clarificationPrompt: 'Please clarify what you would like me to help with.',
      };
    }

    if (cleanText && AMBIGUOUS_FRAGMENT_PATTERN.test(cleanText) && !input.captureId) {
      return {
        intent: 'unsupported_or_ambiguous',
        confidence: 0.85,
        rationale: 'Request is ambiguous or lacks an explicit target.',
        suggestedAgents: [],
        requiresVision: false,
        isMultiStep: false,
        classifiedBy: 'deterministic',
        preservedUserText: rawUserText,
        matchedRouter: 'none',
        clarificationPrompt: 'Could you clarify which file, screen, or task you are referring to?',
      };
    }

    // 1. Explicit capture attachment OR explicit visual screen inquiry (including multi-step visual chains) -> vision / multi_step
    const hasCompoundVisual =
      Boolean(input.captureId) ||
      Boolean(input.sourceId && cleanText && /\b(screen|window|analyze|describe|explain)\b/i.test(cleanText)) ||
      VISION_INTENT_PATTERNS.some((p) => p.test(cleanText)) ||
      (COMPOUND_VISUAL_CUES.test(cleanText) &&
        (COMPOUND_RESEARCH_CUES.test(cleanText) || COMPOUND_CODING_CUES.test(cleanText)));

    if (hasCompoundVisual) {
      const hasResearch = COMPOUND_RESEARCH_CUES.test(cleanText);
      const hasCoding = COMPOUND_CODING_CUES.test(cleanText);
      const hasFollowUp = hasResearch || hasCoding || MULTI_ACTION_CONNECTOR_PATTERN.test(cleanText);

      const agents: Array<'vision' | 'research' | 'coding'> = ['vision'];
      if (hasResearch || (!hasCoding && hasFollowUp)) agents.push('research');
      if (hasCoding) agents.push('coding');

      return {
        intent: hasFollowUp ? 'multi_step' : 'vision',
        confidence: input.captureId ? 0.98 : 0.9,
        rationale: hasFollowUp
          ? 'Multi-step request combining visual inspection with downstream analysis.'
          : input.captureId
          ? 'Explicit screen capture attachment provided for visual analysis.'
          : 'User explicitly requested visual inspection or analysis of the screen.',
        suggestedAgents: agents,
        requiresVision: true,
        isMultiStep: hasFollowUp,
        classifiedBy: 'deterministic',
        preservedUserText: rawUserText,
        matchedRouter: 'vision',
      };
    }

    // 1b. Chained or destructive desktop action requests (proposal-only, never executed)
    if (!INFORMATIONAL_QUESTION_GUARD.test(cleanText) && DESTRUCTIVE_ACTION_PATTERN.test(cleanText)) {
      const hasChainedAppCmd = /\b(?:open|close|quit|exit)\s+/i.test(cleanText) && /\band\s+/i.test(cleanText);
      return {
        intent: 'action_proposal',
        confidence: 0.92,
        rationale: 'Request includes potentially destructive file/system action; strictly proposal/confirmation-gated.',
        suggestedAgents: ['desktop_context'],
        requiresVision: false,
        isMultiStep: hasChainedAppCmd,
        classifiedBy: 'deterministic',
        preservedUserText: rawUserText,
        matchedRouter: 'desktop',
      };
    }

    // 2. Desktop Context Inquiry (read-only foreground window / running app state)
    if (DESKTOP_CONTEXT_PATTERNS.some((p) => p.test(cleanText))) {
      return {
        intent: 'desktop_context',
        confidence: 0.9,
        rationale: 'User asked about active window, foreground application, or running apps.',
        suggestedAgents: ['desktop_context'],
        requiresVision: false,
        isMultiStep: false,
        classifiedBy: 'deterministic',
        preservedUserText: rawUserText,
        matchedRouter: 'desktop_context',
      };
    }

    // 3. Existing DesktopCommandRouter compatibility (propose-only, never execute in M3)
    const desktopCmd = DesktopCommandRouter.parse(cleanText);
    if (desktopCmd.isCommand) {
      if (desktopCmd.intent === 'OPEN_APPLICATION' || desktopCmd.intent === 'CLOSE_APPLICATION') {
        return {
          intent: 'action_proposal',
          confidence: 0.95,
          rationale: `DesktopCommandRouter matched ${desktopCmd.intent} for "${desktopCmd.targetApp || ''}". Action remains proposal-only.`,
          suggestedAgents: ['desktop_context'],
          requiresVision: false,
          isMultiStep: false,
          classifiedBy: 'deterministic',
          preservedUserText: rawUserText,
          matchedRouter: 'desktop',
        };
      }

      return {
        intent: 'unsupported_or_ambiguous',
        confidence: 0.92,
        rationale:
          desktopCmd.rejectionReason ||
          `DesktopCommandRouter flagged unsafe or ambiguous command (${desktopCmd.intent}).`,
        suggestedAgents: [],
        requiresVision: false,
        isMultiStep: false,
        classifiedBy: 'deterministic',
        preservedUserText: rawUserText,
        matchedRouter: 'desktop',
        clarificationPrompt:
          desktopCmd.rejectionReason || 'Please specify a single application cleanly.',
      };
    }

    // 4. Existing McpCommandRouter compatibility (Gmail read vs draft confirmation)
    const mcpIntent = McpCommandRouter.parse(cleanText, []);
    if (mcpIntent.isMcpIntent) {
      const isMutationProposal = mcpIntent.toolName === 'create_draft';
      return {
        intent: isMutationProposal ? 'action_proposal' : 'research',
        confidence: 0.92,
        rationale: `McpCommandRouter matched ${mcpIntent.serverId || 'mcp'}:${mcpIntent.toolName || 'tool'}.`,
        suggestedAgents: ['research'],
        requiresVision: false,
        isMultiStep: false,
        classifiedBy: 'deterministic',
        preservedUserText: rawUserText,
        matchedRouter: 'mcp',
      };
    }

    // 5. Existing InfoCommandRouter compatibility (Weather & Web Search)
    const infoIntent = InfoCommandRouter.parse(cleanText);
    if (infoIntent.isInfoIntent) {
      return {
        intent: 'research',
        confidence: 0.92,
        rationale: `InfoCommandRouter matched ${infoIntent.type || 'external_info'}: ${infoIntent.description || ''}`.trim(),
        suggestedAgents: ['research'],
        requiresVision: false,
        isMultiStep: false,
        classifiedBy: 'deterministic',
        preservedUserText: rawUserText,
        matchedRouter: 'info',
      };
    }

    // 6. Explicit Coding / Development requests (conservative matching)
    if (CODING_EXPLICIT_PATTERNS.some((p) => p.test(cleanText))) {
      return {
        intent: 'coding',
        confidence: 0.85,
        rationale: 'Request matches explicit coding, debugging, or technical implementation pattern.',
        suggestedAgents: ['coding'],
        requiresVision: false,
        isMultiStep: false,
        classifiedBy: 'deterministic',
        preservedUserText: rawUserText,
        matchedRouter: 'coding',
      };
    }

    // 7. Safe fallback: ordinary general conversation
    return {
      intent: 'conversation',
      confidence: 0.8,
      rationale: 'No specialist desktop, vision, research, or coding pattern matched; routing to general conversation.',
      suggestedAgents: [],
      requiresVision: false,
      isMultiStep: false,
      classifiedBy: 'deterministic',
      preservedUserText: rawUserText,
      matchedRouter: 'none',
    };
  }
}

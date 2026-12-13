import type { ParsedCommand, CommandIntentType } from '../../types/desktop';

/**
 * AURA — Milestone 5.2: Hardened Desktop Command Router
 * 
 * Deterministic intent recognition for explicit user desktop instructions.
 * Strictly separates conversational queries, bulk requests, multi-target commands,
 * vague pronouns, and authorized single-application computer operations.
 */
export class DesktopCommandRouter {
  // Regex to detect explanatory / informational questions that mention app names
  private static readonly QUESTION_PATTERNS = [
    /^(what\s+is|what's|what\s+are)\b/i,
    /^(how\s+do\s+i|how\s+to|how\s+can\s+i|how\s+should\s+i)\b/i,
    /^(can\s+you\s+explain|explain|tell\s+me\s+about|describe)\b/i,
    /^(why\s+is|why\s+do|why\s+would|why\s+did)\b/i,
    /^(where\s+is|where\s+can\s+i\s+find)\b/i,
    /^(is\s+there|does\s+|do\s+you\s+know)\b/i,
  ];

  // Regex to detect chained instructions with multiple actions (e.g. "close X and open Y", "open X and play Y")
  private static readonly CHAINED_ACTION_PATTERNS = [
    /\b(?:and|then|also)\s+(?:play|search|type|write|click|press|browse|send|download|install|listen|watch|read|run|execute|open|close|quit|launch|start|exit)\b/i,
    /\b(?:and|then)\s+(?:find|navigate|select|delete|modify)\b/i,
  ];

  // Patterns for bulk operation requests (e.g. "Close all apps", "Quit everything")
  private static readonly BULK_OPERATION_PATTERNS = [
    /^(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(?:close|quit|exit|shut\s+down|kill)\s+(?:all|everything|every\s+app|every\s+application|all\s+apps|all\s+applications|all\s+running\s+apps|all\s+running\s+applications)(?:\s+except\s+.*)?(?:\s+(?:for\s+me|please))?[.!?]?$/i,
    /^(?:close|quit|exit|kill)\s+all[.!?]?$/i,
    /^(?:close|quit|exit|kill)\s+everything[.!?]?$/i,
    /^(?:close|quit|exit)\s+every\s+app(?:lication)?[.!?]?$/i,
  ];

  // Vague targets or pronouns that must never resolve to an application
  private static readonly VAGUE_TARGET_WORDS = new Set([
    'it',
    'this',
    'that',
    'both',
    'the app',
    'the apps',
    'the application',
    'the applications',
    'that app',
    'that application',
    'this app',
    'this application',
    'the window',
    'the windows',
    'window',
    'windows',
    'something',
    'anything',
    'a file',
    'the door',
    'down',
    'my eyes',
    'app',
    'apps',
    'application',
    'applications',
    'program',
    'programs',
  ]);

  // Patterns for single/multi-target application opening instructions
  private static readonly LAUNCH_PATTERNS = [
    /^(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(?:open|launch|start|run)\s+(?:the\s+)?(.+?)(?:\s+(?:app|application|program))?(?:\s+(?:for\s+me|please))?[.!?]?$/i,
  ];

  // Patterns for single/multi-target application closing instructions
  private static readonly CLOSE_PATTERNS = [
    /^(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(?:close|quit|exit|shut\s+down)\s+(?:the\s+)?(.+?)(?:\s+(?:app|application|program|window))?(?:\s+(?:for\s+me|please))?[.!?]?$/i,
  ];

  /**
   * Parses user input text and determines if it represents an authorized, deterministic desktop command.
   */
  public static parse(userInput: string): ParsedCommand {
    const raw = (userInput || '').trim();
    if (!raw) {
      return { isCommand: false, intent: 'NONE', rawQuery: '' };
    }

    // 1. Check if the user is asking an informational / explanatory question
    for (const qPattern of this.QUESTION_PATTERNS) {
      if (qPattern.test(raw)) {
        return {
          isCommand: false,
          intent: 'NONE',
          rawQuery: raw,
          rejectionReason: 'Informational question: Routing to normal conversation.',
        };
      }
    }

    // 2. Reject chained action requests (e.g. "close spotify and open youtube")
    for (const chainPattern of this.CHAINED_ACTION_PATTERNS) {
      if (chainPattern.test(raw)) {
        return {
          isCommand: false,
          intent: 'NONE',
          rawQuery: raw,
          rejectionReason: 'Chained actions are not supported for safety and authorization constraints.',
        };
      }
    }

    // 3. Check for bulk-operation requests (e.g. "close all apps", "close everything")
    for (const bulkPattern of this.BULK_OPERATION_PATTERNS) {
      if (bulkPattern.test(raw)) {
        return {
          isCommand: true,
          intent: 'BULK_OPERATION',
          rawQuery: raw,
          rejectionReason: "I can't close all applications at once. That could interrupt unsaved work. Please specify one application.",
        };
      }
    }

    // 4. Check for explicit application launch patterns
    for (const pattern of this.LAUNCH_PATTERNS) {
      const match = raw.match(pattern);
      if (match && match[1]) {
        const parsed = this.evaluateCandidateTarget(match[1], 'OPEN_APPLICATION', raw);
        if (parsed) return parsed;
      }
    }

    // 5. Check for explicit application close patterns
    for (const pattern of this.CLOSE_PATTERNS) {
      const match = raw.match(pattern);
      if (match && match[1]) {
        const parsed = this.evaluateCandidateTarget(match[1], 'CLOSE_APPLICATION', raw);
        if (parsed) return parsed;
      }
    }

    return {
      isCommand: false,
      intent: 'NONE',
      rawQuery: raw,
    };
  }

  /**
   * Evaluates an extracted target string to distinguish single app, multiple apps, bulk, or vague pronouns.
   */
  private static evaluateCandidateTarget(
    rawTarget: string,
    baseIntent: 'OPEN_APPLICATION' | 'CLOSE_APPLICATION',
    fullQuery: string
  ): ParsedCommand | null {
    // Clean trailing punctuation and polite suffixes
    let clean = rawTarget
      .replace(/[.!?]+$/, '')
      .replace(/\s+(for\s+me|please)$/i, '')
      .replace(/\s+(for\s+me|please)$/i, '')
      .trim();

    if (!clean) return null;

    const lower = clean.toLowerCase();

    // A. Check for bulk quantifier in target (e.g. "all", "everything", "all apps")
    if (
      lower === 'all' ||
      lower === 'everything' ||
      lower === 'all apps' ||
      lower === 'all applications' ||
      lower.startsWith('all apps except') ||
      lower.startsWith('every app')
    ) {
      return {
        isCommand: true,
        intent: 'BULK_OPERATION',
        rawQuery: fullQuery,
        rejectionReason: "I can't close all applications at once. That could interrupt unsaved work. Please specify one application.",
      };
    }

    // B. Check for vague targets and pronouns (e.g. "both", "it", "that app")
    if (this.VAGUE_TARGET_WORDS.has(lower) || /^(?:both|it|this|that|the\s+app|that\s+app|this\s+app)$/i.test(lower)) {
      return {
        isCommand: true,
        intent: 'VAGUE_TARGET',
        rawQuery: fullQuery,
        rejectionReason: 'Please specify the exact name of the application you would like to open or close.',
      };
    }

    // C. Check for multiple application targets separated by "and", "&", or commas
    // e.g. "OpenCode and Antigravity", "Spotify and Chrome", "Chrome, Spotify and Discord"
    const splitRegex = /\s*,\s*(?:and\s+)?|\s+(?:and|&)\s+/i;
    if (splitRegex.test(clean)) {
      const parts = clean
        .split(splitRegex)
        .map((p) => p.replace(/^(?:the\s+)/i, '').trim())
        .filter((p) => p.length > 0);

      // Verify that these are indeed distinct targets
      if (parts.length > 1) {
        return {
          isCommand: true,
          intent: 'MULTIPLE_TARGETS',
          targets: parts,
          rawQuery: fullQuery,
          rejectionReason: `I identified ${parts.join(' and ')}. Please specify one application at a time.`,
        };
      }
    }

    // D. Single application target
    return {
      isCommand: true,
      intent: baseIntent,
      targetApp: clean,
      rawQuery: fullQuery,
    };
  }
}

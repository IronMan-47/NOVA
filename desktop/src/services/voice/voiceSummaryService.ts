import { VoiceService } from './voiceService';

/**
 * Counts words in a string, ignoring code blocks, urls, and special symbols.
 */
export function countWords(text: string): number {
  if (!text) return 0;
  const clean = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^\w\s\u00C0-\u024F]/g, ' ')
    .trim();
  return clean.split(/\s+/).filter(Boolean).length;
}

/**
 * Strips markdown code blocks, links, headers, internal reasoning tags,
 * and surrounding quotes to prepare spoken text.
 */
export function cleanSummaryText(rawText: string): string {
  if (!rawText) return '';
  let clean = rawText;

  // 1. Remove internal reasoning tokens (<think>...</think>)
  clean = clean.replace(/<think>[\s\S]*?<\/think>/gi, ' ');

  // 2. Remove markdown code blocks and inline code
  clean = clean.replace(/```[\s\S]*?```/g, ' ');
  clean = clean.replace(/`[^`]+`/g, ' ');

  // 3. Remove markdown links [text](url) -> text
  clean = clean.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

  // 4. Remove standalone URLs
  clean = clean.replace(/https?:\/\/\S+/gi, ' ');

  // 5. Remove headers, quotes, bullet points
  clean = clean.replace(/^#+\s+/gm, '');
  clean = clean.replace(/^>\s+/gm, '');
  clean = clean.replace(/^[\*\-\+]\s+/gm, '');
  clean = clean.replace(/^\d+\.\s+/gm, '');

  // 6. Remove formatting markers (bold, italic, strikethrough)
  clean = clean.replace(/(\*\*|__)(.*?)\1/g, '$2');
  clean = clean.replace(/(\*|_)(.*?)\1/g, '$2');
  clean = clean.replace(/~~(.*?)~~/g, '$1');

  // 7. Strip surrounding quotes if wrapped
  clean = clean.trim();
  if (
    (clean.startsWith('"') && clean.endsWith('"')) ||
    (clean.startsWith("'") && clean.endsWith("'"))
  ) {
    clean = clean.slice(1, -1).trim();
  }

  // 8. Collapse whitespace
  clean = clean.replace(/\s+/g, ' ').trim();
  return clean;
}

/**
 * Creates a safe extractive fallback from the original written answer
 * ensuring total word count <= 50 words and concluding with screen reference.
 */
export function generateExtractiveFallback(writtenResponse: string): string {
  const screenRef = 'You can read the full explanation on your screen.';
  const screenRefWords = countWords(screenRef); // 9 words
  const maxIntroWords = Math.max(15, 50 - screenRefWords); // ~41 words

  const cleaned = cleanSummaryText(writtenResponse);
  if (!cleaned) return screenRef;

  // Split into sentences
  const sentenceMatches = cleaned.match(/[^.!?]+[.!?]+(\s|$)/g);
  const sentences = sentenceMatches ? sentenceMatches.map((s) => s.trim()) : [cleaned];

  let intro = '';
  for (const s of sentences) {
    const candidate = intro ? `${intro} ${s}` : s;
    if (countWords(candidate) <= maxIntroWords) {
      intro = candidate;
    } else {
      break;
    }
  }

  if (!intro) {
    const words = cleaned.split(/\s+/).slice(0, maxIntroWords);
    intro = words.join(' ') + '.';
  }

  const result = `${intro.trim()} ${screenRef}`.trim();
  // Ensure strict safety: word count must not exceed 50
  if (countWords(result) > 50) {
    const safeWords = result.split(/\s+/).slice(0, 41).join(' ') + '. ' + screenRef;
    return safeWords;
  }
  return result;
}

export interface VoiceSummaryValidationResult {
  valid: boolean;
  cleanSummary: string;
  wordCount: number;
  shouldRetry: boolean;
  reason?: string;
}

/**
 * Validates generated voice summary according to Milestone 4.2 criteria.
 */
export function validateVoiceSummary(
  rawSummary: string,
  originalWritten: string
): VoiceSummaryValidationResult {
  const clean = cleanSummaryText(rawSummary);
  const wordCount = countWords(clean);
  const origWordCount = countWords(originalWritten);

  if (!clean || wordCount === 0) {
    return {
      valid: false,
      cleanSummary: '',
      wordCount: 0,
      shouldRetry: true,
      reason: 'Summary is empty',
    };
  }

  // If the written response was short (<= 50 words), preserve a concise answer without artificial padding
  if (origWordCount <= 50) {
    if (wordCount <= 50) {
      return { valid: true, cleanSummary: clean, wordCount, shouldRetry: false };
    }
    return {
      valid: false,
      cleanSummary: clean,
      wordCount,
      shouldRetry: true,
      reason: `Summary exceeds 50 words for short answer (${wordCount} words)`,
    };
  }

  // Substantive written response (> 50 words): Target is 40–50 words
  if (wordCount > 50) {
    return {
      valid: false,
      cleanSummary: clean,
      wordCount,
      shouldRetry: true,
      reason: `Summary exceeds 50 words (${wordCount} words)`,
    };
  }

  if (wordCount < 35 && origWordCount > 60) {
    return {
      valid: false,
      cleanSummary: clean,
      wordCount,
      shouldRetry: true,
      reason: `Summary is shorter than target 40-50 words (${wordCount} words)`,
    };
  }

  return { valid: true, cleanSummary: clean, wordCount, shouldRetry: false };
}

export class VoiceSummaryService {
  private static instance: VoiceSummaryService | null = null;
  private summaryCache: Map<string, { writtenContent: string; summary: string }> = new Map();
  private activeMessageId: string | null = null;
  private isSummarizing = false;
  private summarizingListeners: Set<(isSummarizing: boolean, messageId?: string) => void> = new Set();

  private constructor() {}

  public static getInstance(): VoiceSummaryService {
    if (!VoiceSummaryService.instance) {
      VoiceSummaryService.instance = new VoiceSummaryService();
    }
    return VoiceSummaryService.instance;
  }

  public getIsSummarizing(): boolean {
    return this.isSummarizing;
  }

  public getActiveMessageId(): string | null {
    return this.activeMessageId;
  }

  public onSummarizingChange(
    listener: (isSummarizing: boolean, messageId?: string) => void
  ): () => void {
    this.summarizingListeners.add(listener);
    return () => this.summarizingListeners.delete(listener);
  }

  private setSummarizing(summarizing: boolean, messageId?: string): void {
    this.isSummarizing = summarizing;
    this.activeMessageId = summarizing ? (messageId || null) : null;
    for (const listener of this.summarizingListeners) {
      try {
        listener(summarizing, messageId);
      } catch (err) {
        console.error('[VoiceSummaryService] Listener error:', err);
      }
    }
  }

  public getCachedSummary(messageId: string, currentWritten: string): string | null {
    const entry = this.summaryCache.get(messageId);
    if (!entry) return null;
    if (entry.writtenContent === currentWritten) {
      return entry.summary;
    }
    // Stale content, delete
    this.summaryCache.delete(messageId);
    return null;
  }

  public setCachedSummary(messageId: string, writtenContent: string, summary: string): void {
    this.summaryCache.set(messageId, { writtenContent, summary });
  }

  public clearCache(): void {
    this.summaryCache.clear();
  }

  public abort(): void {
    if (typeof window !== 'undefined' && window.electronAPI?.ollamaAbortVoiceSummary) {
      window.electronAPI.ollamaAbortVoiceSummary();
    }
    this.setSummarizing(false);
  }

  /**
   * Generates or retrieves a concise 40–50 word spoken summary of a completed written response.
   * In Milestone 4.3 (One-Pass Dual Channel), the spoken channel is generated in the first pass.
   * If not cached or for older messages, safe extractive fallback is used without triggering a 2nd LLM call.
   */
  public async getOrGenerateSummary(
    messageId: string,
    writtenResponse: string,
    existingSpoken?: string
  ): Promise<string> {
    // 1. Check in-memory cache
    const cached = this.getCachedSummary(messageId, writtenResponse);
    if (cached) {
      console.log(`[VoiceSummaryService] Using cached summary for ${messageId} (${countWords(cached)} words)`);
      return cached;
    }

    // 2. If pre-extracted spoken summary was provided from dual-channel stream
    if (existingSpoken && existingSpoken.trim()) {
      const cleanSpoken = cleanSummaryText(existingSpoken);
      this.setCachedSummary(messageId, writtenResponse, cleanSpoken);
      return cleanSpoken;
    }

    // 3. If written response is an error message or very brief (< 15 words), use directly
    if (writtenResponse.startsWith('[') || countWords(writtenResponse) < 15) {
      const direct = cleanSummaryText(writtenResponse);
      this.setCachedSummary(messageId, writtenResponse, direct);
      return direct;
    }

    // 4. Milestone 4.3 Rule: For older messages created before one-pass, use safe extractive fallback
    // without triggering an unnecessary second LLM inference request!
    console.log(`[VoiceSummaryService] Using deterministic extractive fallback for ${messageId} (zero extra LLM calls)`);
    const fallback = generateExtractiveFallback(writtenResponse);
    this.setCachedSummary(messageId, writtenResponse, fallback);
    return fallback;
  }

  /**
   * Generates the concise summary (or retrieves cached) and passes it to VoiceService for Piper playback.
   */
  public async speakSummaryForMessage(
    messageId: string,
    writtenResponse: string,
    existingSpoken?: string
  ): Promise<void> {
    this.setSummarizing(true, messageId);
    try {
      const summary = await this.getOrGenerateSummary(messageId, writtenResponse, existingSpoken);
      if (!summary || !summary.trim()) {
        return;
      }

      console.log(`[VoiceSummaryService] Speaking summary for ${messageId} (${countWords(summary)} words): "${summary}"`);
      const voice = VoiceService.getInstance();
      await voice.speakText(summary);
    } finally {
      this.setSummarizing(false);
    }
  }
}

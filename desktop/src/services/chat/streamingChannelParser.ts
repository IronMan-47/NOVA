import { cleanSummaryText, generateExtractiveFallback } from '../voice/voiceSummaryService';

export interface ChannelParserCallbacks {
  /**
   * Fired immediately when the spoken channel finishes (</AURA_SPOKEN> is encountered).
   * This allows Piper TTS synthesis to start in parallel while the written channel streams!
   */
  onSpokenComplete?: (spokenText: string) => void;
  /**
   * Fired for each chunk of written text to stream to the UI.
   */
  onWrittenChunk?: (chunk: string) => void;
  /**
   * Fired when generation completes.
   */
  onComplete?: (result: { spokenText: string; writtenText: string }) => void;
}

export const SPOKEN_START_TAG = '<AURA_SPOKEN>';
export const SPOKEN_END_TAG = '</AURA_SPOKEN>';
export const WRITTEN_START_TAG = '<AURA_WRITTEN>';
export const WRITTEN_END_TAG = '</AURA_WRITTEN>';

enum ParserState {
  INITIAL = 'INITIAL',
  IN_SPOKEN = 'IN_SPOKEN',
  AFTER_SPOKEN = 'AFTER_SPOKEN',
  IN_WRITTEN = 'IN_WRITTEN',
  FALLBACK_LEGACY = 'FALLBACK_LEGACY',
}

export class StreamingChannelParser {
  private state: ParserState = ParserState.INITIAL;
  private buffer = '';
  private spokenAccumulator = '';
  private writtenAccumulator = '';
  private spokenDelivered = false;
  private callbacks: ChannelParserCallbacks;

  constructor(callbacks: ChannelParserCallbacks = {}) {
    this.callbacks = callbacks;
  }

  /**
   * Ingests a new incoming token/chunk from the LLM stream.
   */
  public ingestChunk(chunk: string): void {
    if (!chunk) return;
    this.buffer += chunk;
    this.processBuffer();
  }

  private processBuffer(): void {
    let advanced = true;

    while (advanced && this.buffer.length > 0) {
      advanced = false;

      switch (this.state) {
        case ParserState.INITIAL: {
          // Check if buffer starts with or is leading up to <AURA_SPOKEN>
          const trimmed = this.buffer.trimStart();
          if (trimmed.startsWith(SPOKEN_START_TAG)) {
            // Found opening tag
            const tagIdx = this.buffer.indexOf(SPOKEN_START_TAG);
            this.buffer = this.buffer.slice(tagIdx + SPOKEN_START_TAG.length);
            this.state = ParserState.IN_SPOKEN;
            advanced = true;
          } else if (
            trimmed.length > 0 &&
            SPOKEN_START_TAG.startsWith(trimmed) &&
            trimmed.length < SPOKEN_START_TAG.length
          ) {
            // Partial match of <AURA_SPOKEN> (e.g. "<", "<AU"), wait for more chunks
            advanced = false;
          } else if (trimmed.length > 0 && !SPOKEN_START_TAG.startsWith(trimmed)) {
            // Buffer prefix cannot match <AURA_SPOKEN>. Fall back immediately to direct written streaming!
            this.state = ParserState.FALLBACK_LEGACY;
            const textToEmit = this.buffer;
            this.buffer = '';
            this.writtenAccumulator += textToEmit;
            this.callbacks.onWrittenChunk?.(textToEmit);
            advanced = true;
          } else {
            // Buffer is whitespace only, wait for next token
            advanced = false;
          }
          break;
        }

        case ParserState.IN_SPOKEN: {
          const endIdx = this.buffer.indexOf(SPOKEN_END_TAG);
          if (endIdx !== -1) {
            // Found closing </AURA_SPOKEN>
            const spokenPart = this.buffer.slice(0, endIdx);
            this.spokenAccumulator += spokenPart;
            this.buffer = this.buffer.slice(endIdx + SPOKEN_END_TAG.length);
            this.state = ParserState.AFTER_SPOKEN;
            advanced = true;

            // Immediately notify that spoken channel is complete!
            if (!this.spokenDelivered) {
              this.spokenDelivered = true;
              const cleanSpoken = cleanSummaryText(this.spokenAccumulator);
              this.callbacks.onSpokenComplete?.(cleanSpoken);
            }
          } else {
            // Check for partial end tag at the end of buffer (e.g. "</AURA_S")
            const partialEnd = this.findPartialEndTag(this.buffer, SPOKEN_END_TAG);
            if (partialEnd > 0) {
              const safeText = this.buffer.slice(0, this.buffer.length - partialEnd);
              this.spokenAccumulator += safeText;
              this.buffer = this.buffer.slice(this.buffer.length - partialEnd);
              advanced = false;
            } else {
              // Entire buffer is part of spoken channel for now, but don't emit to UI
              this.spokenAccumulator += this.buffer;
              this.buffer = '';
              advanced = false;
            }
          }
          break;
        }

        case ParserState.AFTER_SPOKEN: {
          // Waiting for <AURA_WRITTEN> tag
          const trimmed = this.buffer.trimStart();
          if (trimmed.startsWith(WRITTEN_START_TAG)) {
            const tagIdx = this.buffer.indexOf(WRITTEN_START_TAG);
            this.buffer = this.buffer.slice(tagIdx + WRITTEN_START_TAG.length);
            this.state = ParserState.IN_WRITTEN;
            advanced = true;
          } else if (
            WRITTEN_START_TAG.startsWith(trimmed) &&
            trimmed.length < WRITTEN_START_TAG.length
          ) {
            // Partial match of <AURA_WRITTEN>, wait for next token
            advanced = false;
          } else if (trimmed.length > 0 && !WRITTEN_START_TAG.startsWith(trimmed)) {
            // Model did not output <AURA_WRITTEN>, treat everything following as written text!
            this.state = ParserState.IN_WRITTEN;
            advanced = true;
          } else {
            advanced = false;
          }
          break;
        }

        case ParserState.IN_WRITTEN: {
          // Check for </AURA_WRITTEN>
          const endIdx = this.buffer.indexOf(WRITTEN_END_TAG);
          if (endIdx !== -1) {
            const writtenPart = this.buffer.slice(0, endIdx);
            this.writtenAccumulator += writtenPart;
            this.buffer = this.buffer.slice(endIdx + WRITTEN_END_TAG.length);
            if (writtenPart) {
              this.callbacks.onWrittenChunk?.(writtenPart);
            }
            advanced = true;
          } else {
            // Check for partial closing tag
            const partialEnd = this.findPartialEndTag(this.buffer, WRITTEN_END_TAG);
            if (partialEnd > 0) {
              const safeText = this.buffer.slice(0, this.buffer.length - partialEnd);
              this.writtenAccumulator += safeText;
              this.buffer = this.buffer.slice(this.buffer.length - partialEnd);
              if (safeText) {
                this.callbacks.onWrittenChunk?.(safeText);
              }
              advanced = false;
            } else {
              const textToEmit = this.buffer;
              this.writtenAccumulator += textToEmit;
              this.buffer = '';
              if (textToEmit) {
                this.callbacks.onWrittenChunk?.(textToEmit);
              }
              advanced = false;
            }
          }
          break;
        }

        case ParserState.FALLBACK_LEGACY: {
          // Stream everything directly as written text
          const textToEmit = this.buffer;
          this.writtenAccumulator += textToEmit;
          this.buffer = '';
          if (textToEmit) {
            this.callbacks.onWrittenChunk?.(textToEmit);
          }
          advanced = false;
          break;
        }
      }
    }
  }

  private findPartialEndTag(buf: string, tag: string): number {
    for (let len = tag.length - 1; len >= 1; len--) {
      const slice = tag.slice(0, len);
      if (buf.endsWith(slice)) {
        return len;
      }
    }
    return 0;
  }

  /**
   * Finalizes the parse at the end of the stream.
   */
  public finalize(): { spokenText: string; writtenText: string } {
    // If anything remains in buffer and we are in written/fallback mode, flush it
    if (this.buffer && (this.state === ParserState.IN_WRITTEN || this.state === ParserState.FALLBACK_LEGACY)) {
      // Strip any partial end tag
      let remaining = this.buffer.replace(new RegExp(`</?AURA_(WRITTEN|SPOKEN)>?`, 'gi'), '');
      if (remaining) {
        this.writtenAccumulator += remaining;
        this.callbacks.onWrittenChunk?.(remaining);
      }
      this.buffer = '';
    }

    let spoken = cleanSummaryText(this.spokenAccumulator);
    let written = this.writtenAccumulator
      .replace(/<AURA_SPOKEN>[\s\S]*?<\/AURA_SPOKEN>/gi, '')
      .replace(/<\/?AURA_WRITTEN>/gi, '')
      .replace(/<\/?AURA_SPOKEN>/gi, '')
      .trim();

    // If spoken channel was never closed or was empty, provide safe extractive fallback based on written content!
    if (!spoken && written) {
      spoken = generateExtractiveFallback(written);
      if (!this.spokenDelivered) {
        this.spokenDelivered = true;
        this.callbacks.onSpokenComplete?.(spoken);
      }
    }

    const result = { spokenText: spoken, writtenText: written };
    this.callbacks.onComplete?.(result);
    return result;
  }

  public getSpokenText(): string {
    return cleanSummaryText(this.spokenAccumulator);
  }

  public getWrittenText(): string {
    return this.writtenAccumulator.trim();
  }

  public isSpokenComplete(): boolean {
    return this.spokenDelivered;
  }
}

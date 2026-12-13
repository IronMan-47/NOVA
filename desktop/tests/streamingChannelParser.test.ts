import { describe, it, expect, vi } from 'vitest';
import {
  StreamingChannelParser,
  SPOKEN_START_TAG,
  SPOKEN_END_TAG,
  WRITTEN_START_TAG,
  WRITTEN_END_TAG,
} from '../src/services/chat/streamingChannelParser';
import { countWords } from '../src/services/voice/voiceSummaryService';

describe('StreamingChannelParser (Milestone 4.3)', () => {
  it('correctly separates spoken and written channels in a single pass', () => {
    let capturedSpoken = '';
    let capturedWrittenChunks: string[] = [];
    let completedResult: { spokenText: string; writtenText: string } | null = null;

    const parser = new StreamingChannelParser({
      onSpokenComplete: (spoken) => {
        capturedSpoken = spoken;
      },
      onWrittenChunk: (chunk) => {
        capturedWrittenChunks.push(chunk);
      },
      onComplete: (result) => {
        completedResult = result;
      },
    });

    const fullStream = `${SPOKEN_START_TAG}
Recursion is when a function calls itself to solve a smaller part of the problem. Each recursive step moves toward a base case. You can read the full explanation on your screen.
${SPOKEN_END_TAG}
${WRITTEN_START_TAG}
# Understanding Recursion

Recursion involves two main components:
1. **Base Case**: The termination condition.
2. **Recursive Step**: The function invoking itself with reduced parameters.

\`\`\`typescript
function factorial(n: number): number {
  if (n <= 1) return 1;
  return n * factorial(n - 1);
}
\`\`\`
${WRITTEN_END_TAG}`;

    // Feed in small token chunks
    const chunkSize = 15;
    for (let i = 0; i < fullStream.length; i += chunkSize) {
      parser.ingestChunk(fullStream.slice(i, i + chunkSize));
    }

    const final = parser.finalize();

    // Verify spoken channel fired and is clean
    expect(capturedSpoken).toBeTruthy();
    expect(capturedSpoken).toContain('Recursion is when a function calls itself');
    expect(capturedSpoken).toContain('You can read the full explanation on your screen.');
    expect(capturedSpoken).not.toContain('<AURA_SPOKEN>');
    expect(capturedSpoken).not.toContain('</AURA_SPOKEN>');

    // Verify written channel received streamed chunks
    const reconstructedWritten = capturedWrittenChunks.join('');
    expect(reconstructedWritten).toContain('# Understanding Recursion');
    expect(reconstructedWritten).toContain('function factorial');
    expect(reconstructedWritten).not.toContain('<AURA_WRITTEN>');
    expect(reconstructedWritten).not.toContain('</AURA_WRITTEN>');
    expect(reconstructedWritten).not.toContain('<AURA_SPOKEN>');

    // Verify finalize result
    expect(final.spokenText).toBe(capturedSpoken);
    expect(final.writtenText).toContain('# Understanding Recursion');
    expect(completedResult).toEqual(final);
  });

  it('triggers onSpokenComplete immediately when closing tag is reached, before written finishes', () => {
    let spokenFiredAt = -1;
    let chunksProcessed = 0;

    const parser = new StreamingChannelParser({
      onSpokenComplete: () => {
        spokenFiredAt = chunksProcessed;
      },
    });

    const chunks = [
      '<AURA_',
      'SPOKEN>',
      'Here is the short ',
      'spoken response. ',
      'You can read the full explanation on your screen.',
      '</AURA_',
      'SPOKEN>', // <-- onSpokenComplete should fire here!
      '\n<AURA_WRITTEN>',
      '\nHere is paragraph one of the detailed written response.',
      '\nHere is paragraph two.',
      '\nHere is paragraph three.',
      '</AURA_WRITTEN>',
    ];

    chunks.forEach((chunk, idx) => {
      chunksProcessed = idx;
      parser.ingestChunk(chunk);
    });

    expect(spokenFiredAt).toBe(6); // Fired at index 6, long before index 11!
    expect(parser.isSpokenComplete()).toBe(true);
  });

  it('handles fragmented tags across arbitrary token boundaries', () => {
    let capturedSpoken = '';
    let capturedWritten = '';

    const parser = new StreamingChannelParser({
      onSpokenComplete: (s) => {
        capturedSpoken = s;
      },
      onWrittenChunk: (w) => {
        capturedWritten += w;
      },
    });

    // Highly fragmented token arrival
    const fragments = [
      '<', 'A', 'U', 'R', 'A', '_', 'S', 'P', 'O', 'K', 'E', 'N', '>',
      'Quick ', 'summary ', 'for Adit. ',
      'You can read the full explanation on your screen.',
      '<', '/', 'A', 'U', 'R', 'A', '_', 'S', 'P', 'O', 'K', 'E', 'N', '>',
      '<', 'A', 'U', 'R', 'A', '_', 'W', 'R', 'I', 'T', 'T', 'E', 'N', '>',
      'Detailed ', 'analysis ', 'text.',
      '<', '/', 'A', 'U', 'R', 'A', '_', 'W', 'R', 'I', 'T', 'T', 'E', 'N', '>',
    ];

    for (const f of fragments) {
      parser.ingestChunk(f);
    }

    const res = parser.finalize();
    expect(capturedSpoken).toBe('Quick summary for Adit. You can read the full explanation on your screen.');
    expect(capturedWritten).toBe('Detailed analysis text.');
    expect(res.writtenText).toBe('Detailed analysis text.');
  });

  it('provides safe extractive fallback (<= 50 words) if LLM does not output dual-channel tags', () => {
    let capturedSpoken = '';
    let capturedWritten = '';

    const parser = new StreamingChannelParser({
      onSpokenComplete: (s) => {
        capturedSpoken = s;
      },
      onWrittenChunk: (w) => {
        capturedWritten += w;
      },
    });

    const legacyText =
      'JavaScript event loop processes the call stack, microtask queue, and macrotask queue. ' +
      'Promises and MutationObservers go to the microtask queue, which has higher priority than macrotasks like setTimeout. ' +
      'When the call stack empties, the microtask queue runs to completion before the next macrotask is dequeued and executed.';

    // Model streams plain text without tags
    parser.ingestChunk(legacyText);
    const final = parser.finalize();

    // Written content should contain the full text
    expect(capturedWritten).toBe(legacyText);
    expect(final.writtenText).toBe(legacyText);

    // Spoken fallback should be generated deterministically without extra LLM call
    expect(final.spokenText).toBeTruthy();
    expect(final.spokenText).toContain('You can read the full explanation on your screen.');
    expect(countWords(final.spokenText)).toBeLessThanOrEqual(50);
  });

  it('guarantees protocol markers never appear in written output or spoken summary', () => {
    const parser = new StreamingChannelParser();
    parser.ingestChunk(
      '<AURA_SPOKEN>Spoken voice only. You can read the full explanation on your screen.</AURA_SPOKEN>' +
      '<AURA_WRITTEN>Written answer only.</AURA_WRITTEN>'
    );

    const res = parser.finalize();
    expect(res.spokenText).not.toMatch(/<.*?>/);
    expect(res.writtenText).not.toContain('<AURA_SPOKEN>');
    expect(res.writtenText).not.toContain('</AURA_SPOKEN>');
    expect(res.writtenText).not.toContain('<AURA_WRITTEN>');
    expect(res.writtenText).not.toContain('</AURA_WRITTEN>');
    expect(res.spokenText).toBe('Spoken voice only. You can read the full explanation on your screen.');
    expect(res.writtenText).toBe('Written answer only.');
  });
});

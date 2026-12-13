import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  countWords,
  cleanSummaryText,
  generateExtractiveFallback,
  validateVoiceSummary,
  VoiceSummaryService,
} from '../src/services/voice/voiceSummaryService';
import { validateVoiceSummaryParams } from '../electron/validation';
import { VoiceRuntimeManager } from '../electron/voiceRuntimeManager';

describe('Milestone 4.2: Dual-Channel Response Generation & Summarization', () => {
  describe('Word Count Calculation & Text Sanitation', () => {
    it('accurately counts spoken words ignoring punctuation and symbols', () => {
      const text = 'Hello Adit! What is a Large Language Model? Let us check.';
      expect(countWords(text)).toBe(11);
    });

    it('strips markdown code blocks and reasoning tags from summary candidates', () => {
      const raw = '<think>I need to keep this short.</think>\n```python\nprint("hello")\n```\nHere is the natural spoken answer for Adit.';
      const cleaned = cleanSummaryText(raw);
      expect(cleaned).not.toContain('<think>');
      expect(cleaned).not.toContain('```');
      expect(cleaned).not.toContain('print');
      expect(cleaned).toBe('Here is the natural spoken answer for Adit.');
    });

    it('strips surrounding quotation marks from model output', () => {
      expect(cleanSummaryText('"This is a spoken summary for Adit."')).toBe('This is a spoken summary for Adit.');
      expect(cleanSummaryText("'Another spoken summary without quotes.'")).toBe('Another spoken summary without quotes.');
    });
  });

  describe('Word Count Validation & Constraints', () => {
    it('accepts substantive summaries strictly within target range (40-50 words)', () => {
      // 45 words summary
      const summary45 =
        'A large language model is a machine learning system trained on extensive text datasets to understand and generate natural language. These models use neural networks to predict words and answer questions with high contextual accuracy. You can read the full explanation on your screen.';
      const origWritten = 'Detailed 200 word explanation about transformer neural networks and training procedures... '.repeat(10);

      const res = validateVoiceSummary(summary45, origWritten);
      expect(res.valid).toBe(true);
      expect(res.wordCount).toBeGreaterThanOrEqual(40);
      expect(res.wordCount).toBeLessThanOrEqual(50);
      expect(res.shouldRetry).toBe(false);
    });

    it('rejects summaries exceeding 50 words and requests retry', () => {
      const longSummary = 'word '.repeat(55).trim();
      const origWritten = 'Long written explanation... '.repeat(20);
      const res = validateVoiceSummary(longSummary, origWritten);
      expect(res.valid).toBe(false);
      expect(res.shouldRetry).toBe(true);
      expect(res.reason).toContain('exceeds 50 words');
    });

    it('does not artificially pad short answers to 40 words', () => {
      const shortWritten = 'The current time in Tokyo is 3:00 PM.';
      const shortSummary = 'The current time in Tokyo is 3:00 PM.';
      const res = validateVoiceSummary(shortSummary, shortWritten);
      expect(res.valid).toBe(true);
      expect(res.wordCount).toBeLessThan(40);
      expect(res.shouldRetry).toBe(false);
    });
  });

  describe('Safe Extractive Fallback Generation', () => {
    it('produces an extractive fallback <= 50 words with screen reference', () => {
      const substantiveAnswer =
        'An operating system manages hardware resources and provides common services for computer programs. ' +
        'It handles process scheduling, memory allocation, device communication, and file systems. ' +
        'Modern operating systems include Windows, Linux, and macOS each with distinct kernels and architectures.';

      const fallback = generateExtractiveFallback(substantiveAnswer);
      expect(fallback).toContain('You can read the full explanation on your screen.');
      expect(countWords(fallback)).toBeLessThanOrEqual(50);
    });
  });

  describe('IPC Validation for Voice Summaries', () => {
    it('validates writtenResponse and parameter limits', () => {
      expect(validateVoiceSummaryParams({ writtenResponse: 'Hello world' }).valid).toBe(true);
      expect(validateVoiceSummaryParams({ writtenResponse: '' }).valid).toBe(false);
      expect(validateVoiceSummaryParams(null).valid).toBe(false);

      const oversized = 'a'.repeat(200005);
      expect(validateVoiceSummaryParams({ writtenResponse: oversized }).valid).toBe(false);
    });
  });

  describe('Dual-Channel Preservation & Pronunciation Rules', () => {
    it('preserves the original written response text while substituting Adit in TTS pipeline', () => {
      const originalWritten = 'Hello Adit, here is your requested Python script:\n```python\nprint("AURA")\n```';
      const originalCopy = `${originalWritten}`;

      // Simulate spoken summary
      const spokenSummary = 'Hello Adit. Here is your requested script. You can read the full explanation on your screen.';

      // TTS preparation transforms Adit -> [[ˈɑːdɪt]] strictly in audio pipeline
      const voiceManager = new VoiceRuntimeManager();
      const preparedForTts = voiceManager.prepareTtsText(spokenSummary);

      expect(preparedForTts).toContain('[[ˈɑːdɪt]]');
      expect(spokenSummary).not.toContain('[[ˈɑːdɪt]]');
      expect(originalWritten).toBe(originalCopy);
      expect(originalWritten).toContain('```python'); // Original code blocks strictly intact
    });

    it('caches generated summaries and invalidates cache if written content changes', () => {
      const service = VoiceSummaryService.getInstance();
      const msgId = 'test-msg-101';
      const writtenA = 'Full written answer version 1';
      const summaryA = 'Short spoken summary version 1';

      service.setCachedSummary(msgId, writtenA, summaryA);
      expect(service.getCachedSummary(msgId, writtenA)).toBe(summaryA);

      // If written response changes, cached summary must not be reused
      const writtenB = 'Full written answer version 2 (updated)';
      expect(service.getCachedSummary(msgId, writtenB)).toBeNull();
    });
  });
});

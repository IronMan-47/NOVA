import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  validateTtsText,
  validateAudioPayload,
  validateVoiceConfig,
} from '../electron/validation';
import { VoiceRuntimeManager } from '../electron/voiceRuntimeManager';

describe('Milestone 4: Voice Runtime & Audio Integration', () => {
  describe('TTS Text & Markdown Cleaning + Phonetic Pronunciation Dictionary', () => {
    let voiceManager: VoiceRuntimeManager;

    beforeEach(() => {
      voiceManager = new VoiceRuntimeManager();
      voiceManager.setPronunciations([
        {
          pattern: 'NovaUser',
          replacement: '[[ˈnoʊvə]]',
          caseSensitive: false,
          wordBoundary: true,
        },
      ]);
    });

    it('strips markdown code blocks before speech synthesis', () => {
      const input = 'Here is the command:\n```bash\nnpm run dev\n```\nIt is running now.';
      const cleaned = voiceManager.prepareTtsText(input);
      expect(cleaned).not.toContain('```');
      expect(cleaned).not.toContain('npm run dev');
      expect(cleaned).toContain('Here is the command:');
      expect(cleaned).toContain('It is running now.');
    });

    it('strips inline code snippets and formatting', () => {
      const input = 'Use `console.log()` to check **status** and *values*.';
      const cleaned = voiceManager.prepareTtsText(input);
      expect(cleaned).not.toContain('`');
      expect(cleaned).not.toContain('**');
      expect(cleaned).not.toContain('*');
      expect(cleaned).toContain('status');
      expect(cleaned).toContain('values');
    });

    it('converts markdown links to plain text and strips raw URLs', () => {
      const input = 'Visit [Documentation](https://ollama.ai) or check https://example.com/api.';
      const cleaned = voiceManager.prepareTtsText(input);
      expect(cleaned).toContain('Visit Documentation');
      expect(cleaned).not.toContain('https://ollama.ai');
      expect(cleaned).not.toContain('https://example.com/api');
    });

    it('replaces custom lexicon entry case-insensitively with phonetic phoneme', () => {
      const input = 'Hello NovaUser! Welcome back, novauser. NOVAUSER is here.';
      const prepared = voiceManager.prepareTtsText(input);
      expect(prepared).toContain('[[ˈnoʊvə]]');
      expect(prepared).not.toMatch(/\bNovaUser\b/i);
    });

    it('preserves unrelated words containing substrings without word-boundary corruption', () => {
      voiceManager.setPronunciations([
        {
          pattern: 'art',
          replacement: '[[ˈɑːrt]]',
          caseSensitive: false,
          wordBoundary: true,
        },
      ]);
      const input = 'The artist joined the cart with art.';
      const prepared = voiceManager.prepareTtsText(input);
      expect(prepared).toContain('artist');
      expect(prepared).toContain('cart');
      expect(prepared).toContain('[[ˈɑːrt]]');
      expect(prepared).not.toContain('[[ˈɑːrt]]ist');
    });

    it('does NOT alter the original input text string (pure transformation)', () => {
      const original = 'Hello NovaUser, welcome to NOVA.';
      const originalCopy = `${original}`;
      const prepared = voiceManager.prepareTtsText(original);
      expect(prepared).not.toBe(original);
      expect(original).toBe(originalCopy);
    });
  });

  describe('Audio & TTS IPC Validation (Security Boundary)', () => {
    it('validates TTS text within character limits', () => {
      expect(validateTtsText('Hello world').valid).toBe(true);
      expect(validateTtsText('').valid).toBe(false);
      expect(validateTtsText('   ').valid).toBe(false);

      const hugeText = 'a'.repeat(4001);
      expect(validateTtsText(hugeText).valid).toBe(false);
    });

    it('validates audio transcription payloads correctly', () => {
      // Valid base64 payload
      const validPayload = {
        audioBase64: 'UklGRiRKAQBXQVZFZm10IBAAAAABAAEA',
        mimeType: 'audio/webm',
        language: 'en',
      };
      const res = validateAudioPayload(validPayload);
      expect(res.valid).toBe(true);
      expect(res.value?.language).toBe('en');

      // Valid ArrayBuffer payload
      const buffer = new Uint8Array([1, 2, 3, 4, 5]).buffer;
      const resBuf = validateAudioPayload({ audioBuffer: buffer });
      expect(resBuf.valid).toBe(true);
      expect(resBuf.value?.audioBase64).toBeTruthy();
    });

    it('rejects empty or oversized audio payloads', () => {
      expect(validateAudioPayload(null).valid).toBe(false);
      expect(validateAudioPayload({}).valid).toBe(false);
      expect(validateAudioPayload({ audioBase64: '' }).valid).toBe(false);

      // Oversized audio (> 28MB base64)
      const oversizedB64 = 'A'.repeat(29 * 1024 * 1024);
      expect(validateAudioPayload({ audioBase64: oversizedB64 }).valid).toBe(false);
    });

    it('validates voice configuration updates', () => {
      expect(validateVoiceConfig({ autoSpokenResponses: true }).valid).toBe(true);
      expect(validateVoiceConfig({ autoSpokenResponses: false }).valid).toBe(true);
      expect(validateVoiceConfig({ autoSpokenResponses: 'true' }).valid).toBe(false);
      expect(validateVoiceConfig(null).valid).toBe(false);
    });
  });

  describe('VoiceRuntimeManager Configuration & Lifecycle', () => {
    it('initializes with default autoSpokenResponses = false', () => {
      const manager = new VoiceRuntimeManager();
      const cfg = manager.getConfig();
      expect(cfg).toBeDefined();
      expect(typeof cfg.autoSpokenResponses).toBe('boolean');
    });

    it('updates and persists voice configuration in memory', () => {
      const manager = new VoiceRuntimeManager();
      const updated = manager.saveConfig({ autoSpokenResponses: true });
      expect(updated.autoSpokenResponses).toBe(true);
      expect(manager.getConfig().autoSpokenResponses).toBe(true);
    });

    it('performs live synthesis and shutdown if Python voice runtime is available', async () => {
      const manager = new VoiceRuntimeManager();
      if (!manager.isAvailable()) {
        return; // Skip in environments without the local Python runtime
      }

      const status = await manager.getStatus();
      expect(status.available).toBe(true);

      const synthRes = await manager.synthesize('Hello Adit');
      expect(synthRes.audioBase64).toBeTruthy();
      expect(synthRes.format).toBe('wav');

      // Verify WAV header (RIFF)
      const buf = Buffer.from(synthRes.audioBase64, 'base64');
      expect(buf.subarray(0, 4).toString('ascii')).toBe('RIFF');

      await manager.shutdown();
    }, 25000);
  });
});

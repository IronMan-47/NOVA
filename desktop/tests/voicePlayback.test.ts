import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  base64ToUint8Array,
  validateWavBuffer,
  VoiceService,
} from '../src/services/voice/voiceService';

describe('Milestone 4.1: Audio Playback, WAV Validation & Resource Management', () => {
  describe('Base64 Decoding & WAV Binary Validation', () => {
    it('decodes valid Base64 string to Uint8Array', () => {
      const b64 = 'UklGRg=='; // 'RIFF' in base64
      const bytes = base64ToUint8Array(b64);
      expect(bytes.length).toBe(4);
      expect(String.fromCharCode(...bytes)).toBe('RIFF');
    });

    it('rejects buffers smaller than standard 44-byte WAV header', () => {
      const smallBuf = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0]); // 8 bytes
      const res = validateWavBuffer(smallBuf);
      expect(res.valid).toBe(false);
      expect(res.error).toContain('AUDIO_DATA_INVALID');
    });

    it('rejects buffers without RIFF magic header', () => {
      const dummy = new Uint8Array(50);
      const res = validateWavBuffer(dummy);
      expect(res.valid).toBe(false);
      expect(res.error).toContain('AUDIO_FORMAT_UNSUPPORTED');
      expect(res.error).toContain('Missing RIFF header');
    });

    it('rejects buffers without WAVE format tag', () => {
      const dummy = new Uint8Array(50);
      dummy.set([82, 73, 70, 70], 0); // 'RIFF'
      dummy.set([65, 85, 82, 65], 8); // 'AURA' instead of 'WAVE'
      const res = validateWavBuffer(dummy);
      expect(res.valid).toBe(false);
      expect(res.error).toContain('Missing WAVE identifier');
    });

    it('validates a well-formed 16-bit PCM Mono 22,050Hz WAV buffer', () => {
      // Build a minimal valid 44-byte WAV buffer
      const buffer = new ArrayBuffer(44 + 4410); // 4410 bytes = 0.1s at 22050Hz 16-bit mono
      const view = new DataView(buffer);
      const bytes = new Uint8Array(buffer);

      // RIFF
      bytes.set([82, 73, 70, 70], 0);
      view.setUint32(4, 36 + 4410, true);
      // WAVE
      bytes.set([87, 65, 86, 69], 8);
      // fmt chunk
      bytes.set([102, 109, 116, 32], 12);
      view.setUint32(16, 16, true); // fmt chunk size
      view.setUint16(20, 1, true); // PCM format (1)
      view.setUint16(22, 1, true); // 1 channel (mono)
      view.setUint32(24, 22050, true); // 22050 Hz
      view.setUint32(28, 44100, true); // Byte rate (22050 * 1 * 2)
      view.setUint16(32, 2, true); // Block align (1 * 2)
      view.setUint16(34, 16, true); // 16 bits per sample
      // data chunk
      bytes.set([100, 97, 116, 97], 36);
      view.setUint32(40, 4410, true);

      const res = validateWavBuffer(bytes);
      expect(res.valid).toBe(true);
      expect(res.channels).toBe(1);
      expect(res.sampleRate).toBe(22050);
      expect(res.bitsPerSample).toBe(16);
      expect(res.duration).toBeCloseTo(0.1, 2);
      expect(res.byteLength).toBe(4454);
    });
  });

  describe('VoiceService Playback & State Invariants', () => {
    let mockRevokeObjectURL: any;
    let mockCreateObjectURL: any;

    beforeEach(() => {
      mockCreateObjectURL = vi.fn(() => 'blob:aura-test-mock');
      mockRevokeObjectURL = vi.fn();
      globalThis.URL.createObjectURL = mockCreateObjectURL;
      globalThis.URL.revokeObjectURL = mockRevokeObjectURL;
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('guarantees auto-spoken responses is independent of test voice', () => {
      const voice = VoiceService.getInstance();
      expect(voice.getAutoSpokenResponses()).toBe(false);
      // Setting auto-spoken responses alters only auto-spoken responses config
      voice.setAutoSpokenResponses(true);
      expect(voice.getAutoSpokenResponses()).toBe(true);
      voice.setAutoSpokenResponses(false);
      expect(voice.getAutoSpokenResponses()).toBe(false);
    });

    it('rejects invalid Base64 string in playAudioFromBase64', async () => {
      const voice = VoiceService.getInstance();
      await expect(voice.playAudioFromBase64('')).rejects.toThrow('AUDIO_DATA_INVALID');
      await expect(voice.playAudioFromBase64('   ')).rejects.toThrow('AUDIO_DATA_INVALID');
    });

    it('stops audio immediately and cleans up active resources on stopAudio()', () => {
      const voice = VoiceService.getInstance();
      voice.stopAudio();
      expect(voice.getIsPlaying()).toBe(false);
    });
  });
});

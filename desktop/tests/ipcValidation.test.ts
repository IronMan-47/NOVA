import { describe, it, expect } from 'vitest';
import {
  validateWindowMode,
  validateRequestId,
  validateSaveConfig,
  validateChatMessages,
  validateChatStreamParams,
} from '../electron/validation';

describe('IPC Input Validation', () => {
  describe('validateWindowMode', () => {
    it('accepts valid modes (widget, compact, fullscreen)', () => {
      expect(validateWindowMode('widget').valid).toBe(true);
      expect(validateWindowMode('compact').valid).toBe(true);
      expect(validateWindowMode('fullscreen').valid).toBe(true);
    });

    it('rejects unknown or invalid window modes', () => {
      expect(validateWindowMode('minimized').valid).toBe(false);
      expect(validateWindowMode(123).valid).toBe(false);
      expect(validateWindowMode(null).valid).toBe(false);
    });
  });

  describe('validateRequestId', () => {
    it('accepts valid request IDs', () => {
      const res = validateRequestId('req-1730000000-abc12');
      expect(res.valid).toBe(true);
      expect(res.value).toBe('req-1730000000-abc12');
    });

    it('rejects empty or overly long request IDs', () => {
      expect(validateRequestId('').valid).toBe(false);
      expect(validateRequestId('   ').valid).toBe(false);
      expect(validateRequestId('a'.repeat(129)).valid).toBe(false);
    });

    it('rejects special shell injection characters in request IDs', () => {
      expect(validateRequestId('req; rm -rf /').valid).toBe(false);
      expect(validateRequestId('req$(whoami)').valid).toBe(false);
    });
  });

  describe('validateSaveConfig', () => {
    it('accepts valid partial config', () => {
      const res = validateSaveConfig({
        endpoint: 'http://127.0.0.1:11434',
        selectedModel: 'qwen3.5:4b',
        systemPrompt: 'Custom prompt',
        temperature: 0.5,
      });
      expect(res.valid).toBe(true);
      expect(res.value?.selectedModel).toBe('qwen3.5:4b');
    });

    it('rejects unrecognized config fields', () => {
      const res = validateSaveConfig({
        selectedModel: 'qwen3.5:4b',
        unknownKey: 'malicious',
      });
      expect(res.valid).toBe(false);
      expect(res.error).toContain('Unexpected config property');
    });

    it('rejects invalid temperature or system prompt length', () => {
      expect(validateSaveConfig({ temperature: 3.5 }).valid).toBe(false);
      expect(validateSaveConfig({ systemPrompt: 'a'.repeat(9000) }).valid).toBe(false);
    });
  });

  describe('validateChatMessages', () => {
    it('accepts valid messages with allowed roles', () => {
      const res = validateChatMessages([
        { role: 'system', content: 'You are AURA.' },
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi!' },
      ]);
      expect(res.valid).toBe(true);
      expect(res.value?.length).toBe(3);
    });

    it('rejects invalid roles or missing content', () => {
      const resRole = validateChatMessages([{ role: 'hacker', content: 'test' }]);
      expect(resRole.valid).toBe(false);
      expect(resRole.error).toContain('Invalid role');

      const resContent = validateChatMessages([{ role: 'user', content: 12345 }]);
      expect(resContent.valid).toBe(false);
      expect(resContent.error).toContain('Content at index 0 must be a string');
    });

    it('rejects empty array or message payload over limit', () => {
      expect(validateChatMessages([]).valid).toBe(false);
      expect(validateChatMessages(new Array(201).fill({ role: 'user', content: 'hi' })).valid).toBe(false);
    });
  });

  describe('validateChatStreamParams', () => {
    it('validates complete chat stream params', () => {
      const res = validateChatStreamParams({
        requestId: 'req-12345',
        messages: [{ role: 'user', content: 'Hello' }],
        model: 'qwen3.5:4b',
      });
      expect(res.valid).toBe(true);
      expect(res.value?.requestId).toBe('req-12345');
    });

    it('rejects invalid params structure', () => {
      expect(validateChatStreamParams(null).valid).toBe(false);
      expect(validateChatStreamParams({ messages: [] }).valid).toBe(false);
    });
  });
});

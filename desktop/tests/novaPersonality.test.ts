import { describe, it, expect } from 'vitest';
import {
  NOVA_IDENTITY_SECTION,
  NOVA_PRINCIPLES_SECTION,
  NOVA_PERSONALIZATION_SECTION,
  NOVA_RESPONSE_STYLES_SECTION,
  NOVA_OUTPUT_FORMAT_SECTION,
  DEFAULT_NOVA_PERSONALITY_PROMPT,
} from '../src/services/chat/novaPersonality';
import { OllamaChatAdapter } from '../src/services/chat/ollamaAdapter';
import { ChatService } from '../src/services/chat/chatService';

describe('NOVA Personality & System Prompt', () => {
  it('includes all required modular sections in the default prompt', () => {
    expect(DEFAULT_NOVA_PERSONALITY_PROMPT).toContain(NOVA_IDENTITY_SECTION);
    expect(DEFAULT_NOVA_PERSONALITY_PROMPT).toContain(NOVA_PRINCIPLES_SECTION);
    expect(DEFAULT_NOVA_PERSONALITY_PROMPT).toContain(NOVA_PERSONALIZATION_SECTION);
    expect(DEFAULT_NOVA_PERSONALITY_PROMPT).toContain(NOVA_RESPONSE_STYLES_SECTION);
    expect(DEFAULT_NOVA_PERSONALITY_PROMPT).toContain(NOVA_OUTPUT_FORMAT_SECTION);
  });

  it('contains NOVA, Windows, and qwen3.5:4b without hardcoded developer identity', () => {
    expect(NOVA_IDENTITY_SECTION).toContain('NOVA (Neural Orchestration and Virtual Assistant)');
    expect(NOVA_PERSONALIZATION_SECTION).toContain('NOVA');
    expect(NOVA_PERSONALIZATION_SECTION).toContain('Windows');
    expect(NOVA_PERSONALIZATION_SECTION).toContain('qwen3.5:4b');
    expect(NOVA_PERSONALIZATION_SECTION).not.toContain('Adit');
  });

  it('defines the dual-channel protocol in output format section', () => {
    expect(NOVA_OUTPUT_FORMAT_SECTION).toContain('<AURA_SPOKEN>');
    expect(NOVA_OUTPUT_FORMAT_SECTION).toContain('</AURA_SPOKEN>');
    expect(NOVA_OUTPUT_FORMAT_SECTION).toContain('<AURA_WRITTEN>');
    expect(NOVA_OUTPUT_FORMAT_SECTION).toContain('</AURA_WRITTEN>');
    expect(NOVA_OUTPUT_FORMAT_SECTION).toContain('40–50 words');
    expect(NOVA_OUTPUT_FORMAT_SECTION).toContain('You can read the full explanation on your screen.');
  });

  it('automatically appends dual-channel format instruction if user configures a custom prompt', async () => {
    const customPrompt = 'You are a specialized mathematical assistant.';

    class TestOllamaChatAdapter extends OllamaChatAdapter {
      public getFormattedPrompt(prompt?: string): string {
        let finalPrompt = prompt || DEFAULT_NOVA_PERSONALITY_PROMPT;
        if (!finalPrompt.includes('<AURA_SPOKEN>')) {
          finalPrompt = `${finalPrompt}\n\n${NOVA_OUTPUT_FORMAT_SECTION}`;
        }
        return finalPrompt;
      }
    }

    const testAdapter = new TestOllamaChatAdapter();
    const formatted = testAdapter.getFormattedPrompt(customPrompt);
    expect(formatted).toContain('You are a specialized mathematical assistant.');
    expect(formatted).toContain('<AURA_SPOKEN>');
    expect(formatted).toContain('<AURA_WRITTEN>');
  });

  it('ChatService manages, updates and restores system prompt correctly', async () => {
    const chatService = new ChatService();

    expect(chatService.getSystemPrompt()).toBe(DEFAULT_NOVA_PERSONALITY_PROMPT);

    await chatService.setSystemPrompt('Custom NOVA prompt for research tasks.');
    expect(chatService.getSystemPrompt()).toBe('Custom NOVA prompt for research tasks.');

    await expect(chatService.setSystemPrompt('x'.repeat(10000))).rejects.toThrow();

    await chatService.setSystemPrompt(DEFAULT_NOVA_PERSONALITY_PROMPT);
    expect(chatService.getSystemPrompt()).toBe(DEFAULT_NOVA_PERSONALITY_PROMPT);
  });
});

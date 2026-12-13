import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { PersonalContextService } from '../src/services/personal/personalContextService';
import { DEFAULT_EMPTY_PROFILE, SEED_PERSONAL_PROFILE } from '../src/types/personalContext';

describe('Milestone 6: Personal Context Profile Engine', () => {
  let service: PersonalContextService;
  const origWindow = (globalThis as any).window;

  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as any).window = {
      localStorage: {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
      },
    };
    (PersonalContextService as any).instance = undefined;
    service = PersonalContextService.getInstance();
  });

  afterEach(() => {
    (globalThis as any).window = origWindow;
  });

  it('starts with a clean blank default profile without developer PII', () => {
    expect(DEFAULT_EMPTY_PROFILE.name).toBe('');
    expect(SEED_PERSONAL_PROFILE.name).toBe('');
    const profile = service.getProfile();
    expect(profile.name).toBe('');
    expect(profile.role).toBe('');
    expect(profile.institution).toBe('');
    expect(profile.personalizationEnabled).toBe(false);
    expect(service.generateSystemPromptBlock()).toBe('');
  });

  it('generates a clearly demarcated <USER_CONTEXT> system prompt block from saved profile', () => {
    service.saveProfile({
      name: 'Jordan Lee',
      role: 'Systems Engineer',
      institution: 'Northstar Labs',
      technicalInterests: ['Systems & Architecture', 'TypeScript / JavaScript'],
      skills: ['Node.js', 'Rust'],
      learningPreferences: ['Conceptual understanding with mental models'],
      explanationDepth: 'deep',
      responseStyle: 'technical',
      preferredLanguage: 'en',
      personalizationEnabled: true,
    });

    const block = service.generateSystemPromptBlock();
    expect(block).toContain('<USER_CONTEXT>');
    expect(block).toContain('</USER_CONTEXT>');
    expect(block).toContain('User: Jordan Lee');
    expect(block).toContain('Systems Engineer, Northstar Labs');
    expect(block).toContain('Skills & Expertise: Node.js, Rust');
    expect(block).toContain('Preferred Explanation Depth: deep');
    expect(block).toContain('Preferred Response Style: technical');
  });

  it('returns empty prompt block when personalization is disabled', () => {
    service.saveProfile({ name: 'Jordan Lee', personalizationEnabled: true });
    service.setPersonalizationEnabled(false);
    expect(service.generateSystemPromptBlock()).toBe('');
  });

  it('redacts sensitive keywords such as passwords or API keys from user updates', () => {
    service.saveProfile({
      name: 'Jordan Lee',
      customNotes: 'My super secret password is 123456 and api_key is secret-token',
    });

    const updated = service.getProfile();
    expect(updated.customNotes).toContain('[REDACTED_SENSITIVE]');
    expect(updated.customNotes).not.toContain('password');
    expect(updated.customNotes).not.toContain('api_key');
  });

  it('clears profile and resets optional preferences cleanly', () => {
    service.saveProfile({
      name: 'Jordan Lee',
      role: 'Designer',
      technicalInterests: ['UI/UX Design'],
      personalizationEnabled: true,
    });

    service.restoreSeedDefaults();
    let profile = service.getProfile();
    expect(profile.name).toBe('Jordan Lee');
    expect(profile.role).toBe('');
    expect(profile.technicalInterests).toEqual([]);

    service.clearProfile();
    profile = service.getProfile();
    expect(profile.name).toBe('');
    expect(profile.personalizationEnabled).toBe(false);
    expect(service.generateSystemPromptBlock()).toBe('');
  });
});

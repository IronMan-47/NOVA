import { describe, it, expect, beforeEach } from 'vitest';
import { themeService, AURA_THEMES, AuraThemeId } from '../src/services/theme/themeService';

describe('Milestone 6: Theme System & Cinematic Visual Tokens', () => {
  beforeEach(() => {
    themeService.setTheme('gold');
  });

  it('provides all 4 required cinematic JARVIS themes', () => {
    const themeIds = AURA_THEMES.map((t) => t.id);
    expect(themeIds).toContain('gold');
    expect(themeIds).toContain('cyan');
    expect(themeIds).toContain('violet');
    expect(themeIds).toContain('ice');
  });

  it('defaults to Gold Reactor theme with golden & cyan accents', () => {
    const current = themeService.getThemeDetails();
    expect(current.id).toBe('gold');
    expect(current.name).toBe('Gold Reactor');
    expect(current.primaryColor).toBe('#F59E0B');
    expect(current.secondaryColor).toBe('#06B6D4');
  });

  it('switches themes and notifies subscribers', () => {
    let notifiedTheme: AuraThemeId | null = null;
    const unsub = themeService.subscribe((t) => {
      notifiedTheme = t;
    });

    themeService.setTheme('cyan');
    expect(themeService.getTheme()).toBe('cyan');
    expect(notifiedTheme).toBe('cyan');

    themeService.setTheme('violet');
    expect(themeService.getTheme()).toBe('violet');
    expect(notifiedTheme).toBe('violet');

    unsub();
  });

  it('retrieves specific theme details accurately', () => {
    const ice = themeService.getThemeDetails('ice');
    expect(ice.name).toBe('Ice Blue');
    expect(ice.primaryColor).toBe('#38BDF8');

    const violet = themeService.getThemeDetails('violet');
    expect(violet.name).toBe('Violet Nebula');
    expect(violet.primaryColor).toBe('#A855F7');
  });
});

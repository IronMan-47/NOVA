import type { OnboardingStateSnapshot, CompleteOnboardingPayload } from '../src/types/onboarding';
import {
  DEFAULT_EMPTY_PROFILE,
  type PreferredLanguageCode,
  type UserPersonalProfile,
} from '../src/types/personalContext';
import { hasLegacyAuraUserData } from './appPaths';
import type { SettingsStore } from './settingsStore';
import type { PersonalProfileManager } from './personalProfileManager';
import type { VoiceRuntimeManager } from './voiceRuntimeManager';

export interface OnboardingDeps {
  settingsStore: Pick<SettingsStore, 'get' | 'set'>;
  profileManager: Pick<PersonalProfileManager, 'getProfile' | 'saveProfile' | 'hasSavedProfile'>;
  voiceRuntimeManager?: Pick<VoiceRuntimeManager, 'getConfig' | 'saveConfig'> | null;
}

const VALID_LANGUAGES = new Set<PreferredLanguageCode>(['en', 'hi', 'auto']);

export function getOnboardingStateSnapshot(deps: OnboardingDeps): OnboardingStateSnapshot {
  const onboardingCompleted = Boolean(deps.settingsStore.get('onboarding_completed'));
  const hasExistingProfile = deps.profileManager.hasSavedProfile();
  const profile = deps.profileManager.getProfile();
  const preferredLanguage =
    (profile.preferredLanguage && VALID_LANGUAGES.has(profile.preferredLanguage)
      ? profile.preferredLanguage
      : undefined) ||
    (deps.settingsStore.get('preferred_language') as PreferredLanguageCode) ||
    'en';

  return {
    // Existing upgraded AURA users with a valid saved profile skip forced registration
    needsOnboarding: !onboardingCompleted && !hasExistingProfile,
    onboardingCompleted,
    hasExistingProfile,
    isMigratedFromAura: hasLegacyAuraUserData(),
    profile,
    preferredLanguage,
    autoSpokenResponses: deps.voiceRuntimeManager?.getConfig().autoSpokenResponses ?? false,
  };
}

export function completeOnboardingRegistration(
  payload: CompleteOnboardingPayload,
  deps: OnboardingDeps
): { ok: boolean; error?: string; snapshot?: OnboardingStateSnapshot } {
  if (!payload || typeof payload !== 'object' || !payload.profile) {
    return { ok: false, error: 'Invalid onboarding payload.' };
  }

  const rawProfile = payload.profile;
  const trimmedName = typeof rawProfile.name === 'string' ? rawProfile.name.trim() : '';
  if (!trimmedName) {
    return {
      ok: false,
      error: 'Preferred name / Display name is required to complete setup.',
    };
  }

  const cleanLang: PreferredLanguageCode =
    payload.preferredLanguage && VALID_LANGUAGES.has(payload.preferredLanguage)
      ? payload.preferredLanguage
      : rawProfile.preferredLanguage && VALID_LANGUAGES.has(rawProfile.preferredLanguage)
        ? rawProfile.preferredLanguage
        : 'en';

  const cleanProfile: UserPersonalProfile = {
    ...DEFAULT_EMPTY_PROFILE,
    ...rawProfile,
    name: trimmedName.slice(0, 120),
    role: typeof rawProfile.role === 'string' ? rawProfile.role.trim().slice(0, 160) : '',
    institution:
      typeof rawProfile.institution === 'string' ? rawProfile.institution.trim().slice(0, 160) : '',
    technicalInterests: Array.isArray(rawProfile.technicalInterests)
      ? rawProfile.technicalInterests.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : [],
    skills: Array.isArray(rawProfile.skills)
      ? rawProfile.skills.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : [],
    learningPreferences: Array.isArray(rawProfile.learningPreferences)
      ? rawProfile.learningPreferences.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : [],
    workingPreferences: Array.isArray(rawProfile.workingPreferences)
      ? rawProfile.workingPreferences.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : [],
    currentProjects: Array.isArray(rawProfile.currentProjects)
      ? rawProfile.currentProjects.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : [],
    explanationDepth: rawProfile.explanationDepth || 'balanced',
    responseStyle: rawProfile.responseStyle || 'conversational',
    preferredLanguage: cleanLang,
    customNotes:
      typeof rawProfile.customNotes === 'string' ? rawProfile.customNotes.trim().slice(0, 500) : '',
    personalizationEnabled:
      typeof rawProfile.personalizationEnabled === 'boolean'
        ? rawProfile.personalizationEnabled
        : true,
    lastUpdated: Date.now(),
  };

  const saved = deps.profileManager.saveProfile(cleanProfile);
  if (!saved) {
    return { ok: false, error: 'Failed to persist local user profile to disk.' };
  }

  deps.settingsStore.set('onboarding_completed', true);
  deps.settingsStore.set('preferred_language', cleanLang);

  if (typeof payload.autoSpokenResponses === 'boolean' && deps.voiceRuntimeManager) {
    deps.voiceRuntimeManager.saveConfig({ autoSpokenResponses: payload.autoSpokenResponses });
  }

  return {
    ok: true,
    snapshot: getOnboardingStateSnapshot(deps),
  };
}

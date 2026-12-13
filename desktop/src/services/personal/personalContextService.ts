import {
  UserPersonalProfile,
  DEFAULT_EMPTY_PROFILE,
  ExplanationDepthPreference,
  ResponseStylePreference,
  PreferredLanguageCode,
} from '../../types/personalContext';

const PROFILE_STORAGE_KEY = 'aura_personal_profile_v1';

// Blacklist patterns to strictly exclude sensitive data
const SENSITIVE_PATTERNS = [
  /password/i,
  /secret/i,
  /api[_-]?key/i,
  /bearer/i,
  /credit[_-]?card/i,
  /ssn\b/i,
  /bank[_-]?account/i,
  /auth[_-]?token/i,
];

const VALID_DEPTHS = new Set<ExplanationDepthPreference>(['concise', 'balanced', 'deep']);
const VALID_STYLES = new Set<ResponseStylePreference>([
  'direct',
  'conversational',
  'technical',
  'step_by_step',
]);
const VALID_LANGS = new Set<PreferredLanguageCode>(['en', 'hi', 'auto']);

export class PersonalContextService {
  private static instance: PersonalContextService;
  private profile: UserPersonalProfile;
  private listeners: Set<(profile: UserPersonalProfile) => void> = new Set();

  private constructor() {
    this.profile = this.loadProfile();
  }

  public static getInstance(): PersonalContextService {
    if (!PersonalContextService.instance) {
      PersonalContextService.instance = new PersonalContextService();
    }
    return PersonalContextService.instance;
  }

  private loadProfile(): UserPersonalProfile {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const saved = window.localStorage.getItem(PROFILE_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          return { ...DEFAULT_EMPTY_PROFILE, ...parsed };
        }
      }
    } catch {
      console.warn('[PersonalContextService] Failed to parse cached profile.');
    }
    return { ...DEFAULT_EMPTY_PROFILE };
  }

  /**
   * Synchronizes profile state with the authoritative Electron main-process store.
   * Ensures existing migrated AURA profiles or newly saved profiles take precedence.
   */
  public async hydrateFromMainProcess(): Promise<UserPersonalProfile> {
    try {
      if (typeof window !== 'undefined' && window.electronAPI?.personalGetProfile) {
        const mainProfile = await window.electronAPI.personalGetProfile();
        if (mainProfile && typeof mainProfile === 'object') {
          const sanitized = this.sanitizeUpdates(mainProfile);
          const merged: UserPersonalProfile = {
            ...DEFAULT_EMPTY_PROFILE,
            ...sanitized,
            lastUpdated:
              typeof mainProfile.lastUpdated === 'number'
                ? mainProfile.lastUpdated
                : this.profile.lastUpdated,
          };

          // Prefer authoritative main profile if it has a saved name or cached renderer is empty
          if (merged.name || !this.profile.name) {
            this.profile = merged;
            if (window.localStorage) {
              window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(this.profile));
            }
            this.notify();
          }
        }
      }
    } catch {
      // Non-fatal fallback
    }
    return { ...this.profile };
  }

  public getProfile(): UserPersonalProfile {
    return { ...this.profile };
  }

  public saveProfile(updates: Partial<UserPersonalProfile>): UserPersonalProfile {
    const sanitized = this.sanitizeUpdates(updates);
    this.profile = {
      ...this.profile,
      ...sanitized,
      lastUpdated: Date.now(),
    };

    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(this.profile));
      }
      if (typeof window !== 'undefined' && window.electronAPI?.personalSaveProfile) {
        window.electronAPI.personalSaveProfile(this.profile).catch(() => {});
      }
    } catch {
      console.warn('[PersonalContextService] Failed to persist profile updates.');
    }

    this.notify();
    return { ...this.profile };
  }

  public setPersonalizationEnabled(enabled: boolean): void {
    this.saveProfile({ personalizationEnabled: enabled });
  }

  /**
   * Resets optional preferences while retaining or clearing developer-free defaults cleanly.
   */
  public restoreSeedDefaults(): UserPersonalProfile {
    this.profile = {
      ...DEFAULT_EMPTY_PROFILE,
      name: this.profile.name || '',
      personalizationEnabled: Boolean(this.profile.name?.trim()),
      lastUpdated: Date.now(),
    };
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(this.profile));
      }
      if (typeof window !== 'undefined' && window.electronAPI?.personalSaveProfile) {
        window.electronAPI.personalSaveProfile(this.profile).catch(() => {});
      }
    } catch {}
    this.notify();
    return { ...this.profile };
  }

  public clearProfile(): UserPersonalProfile {
    this.profile = {
      ...DEFAULT_EMPTY_PROFILE,
      lastUpdated: Date.now(),
    };
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(this.profile));
      }
      if (typeof window !== 'undefined' && window.electronAPI?.personalSaveProfile) {
        window.electronAPI.personalSaveProfile(this.profile).catch(() => {});
      }
    } catch {}
    this.notify();
    return { ...this.profile };
  }

  private sanitizeUpdates(updates: Partial<UserPersonalProfile>): Partial<UserPersonalProfile> {
    const clean: Partial<UserPersonalProfile> = {};

    const sanitizeString = (str?: string) => {
      if (!str || typeof str !== 'string') return '';
      let s = str.slice(0, 1000);
      for (const pattern of SENSITIVE_PATTERNS) {
        if (pattern.test(s)) {
          console.warn('[PersonalContext] Redacted sensitive keyword matching:', pattern);
          s = s.replace(pattern, '[REDACTED_SENSITIVE]');
        }
      }
      return s;
    };

    const sanitizeArray = (arr?: string[]) => {
      if (!Array.isArray(arr)) return [];
      return arr.map(sanitizeString).filter(Boolean).slice(0, 20);
    };

    if (updates.name !== undefined) clean.name = sanitizeString(updates.name).trim();
    if (updates.role !== undefined) clean.role = sanitizeString(updates.role).trim();
    if (updates.institution !== undefined) clean.institution = sanitizeString(updates.institution).trim();
    if (updates.customNotes !== undefined) clean.customNotes = sanitizeString(updates.customNotes).trim();
    if (updates.technicalInterests !== undefined) {
      clean.technicalInterests = sanitizeArray(updates.technicalInterests);
    }
    if (updates.skills !== undefined) clean.skills = sanitizeArray(updates.skills);
    if (updates.learningPreferences !== undefined) {
      clean.learningPreferences = sanitizeArray(updates.learningPreferences);
    }
    if (updates.workingPreferences !== undefined) {
      clean.workingPreferences = sanitizeArray(updates.workingPreferences);
    }
    if (updates.currentProjects !== undefined) {
      clean.currentProjects = sanitizeArray(updates.currentProjects);
    }
    if (updates.explanationDepth && VALID_DEPTHS.has(updates.explanationDepth)) {
      clean.explanationDepth = updates.explanationDepth;
    }
    if (updates.responseStyle && VALID_STYLES.has(updates.responseStyle)) {
      clean.responseStyle = updates.responseStyle;
    }
    if (updates.preferredLanguage && VALID_LANGS.has(updates.preferredLanguage)) {
      clean.preferredLanguage = updates.preferredLanguage;
    }
    if (updates.personalizationEnabled !== undefined) {
      clean.personalizationEnabled = Boolean(updates.personalizationEnabled);
    }

    return clean;
  }

  /**
   * Generates the demarcated <USER_CONTEXT> prompt fragment used by local LLM calls.
   * Returns an empty string if personalization is disabled or no user profile exists.
   */
  public generateSystemPromptBlock(): string {
    if (!this.profile.personalizationEnabled || !this.profile.name?.trim()) {
      return '';
    }

    const lines: string[] = [
      '\n<USER_CONTEXT>',
      `User: ${this.profile.name.trim()}`,
    ];

    if (this.profile.role || this.profile.institution) {
      lines.push(
        `Background: ${[this.profile.role, this.profile.institution].filter(Boolean).join(', ')}`
      );
    }

    if (this.profile.technicalInterests.length > 0) {
      lines.push(`Technical Interests: ${this.profile.technicalInterests.join(', ')}`);
    }

    if (this.profile.skills && this.profile.skills.length > 0) {
      lines.push(`Skills & Expertise: ${this.profile.skills.join(', ')}`);
    }

    if (this.profile.learningPreferences.length > 0) {
      lines.push(`Learning Preferences: ${this.profile.learningPreferences.join('; ')}`);
    }

    if (this.profile.workingPreferences.length > 0) {
      lines.push(`Working Preferences: ${this.profile.workingPreferences.join('; ')}`);
    }

    if (this.profile.currentProjects.length > 0) {
      lines.push(`Current Projects: ${this.profile.currentProjects.join(', ')}`);
    }

    if (this.profile.explanationDepth) {
      lines.push(`Preferred Explanation Depth: ${this.profile.explanationDepth}`);
    }

    if (this.profile.responseStyle) {
      lines.push(`Preferred Response Style: ${this.profile.responseStyle}`);
    }

    if (this.profile.preferredLanguage) {
      lines.push(`Preferred Language: ${this.profile.preferredLanguage}`);
    }

    if (this.profile.customNotes) {
      lines.push(`Notes: ${this.profile.customNotes}`);
    }

    lines.push(
      'Instruction: Adapt response style, explanation depth, technical terminology, examples, and language to match the user profile above.',
      '</USER_CONTEXT>\n'
    );

    return lines.join('\n');
  }

  public subscribe(listener: (profile: UserPersonalProfile) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn(this.profile));
  }
}

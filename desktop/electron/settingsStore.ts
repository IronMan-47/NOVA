import fs from 'fs';
import { resolveNovaDataFile } from './appPaths';

export interface AuraSettings {
  weather_default_location: string;
  search_provider_mode: 'gemini_only' | 'gemini_with_groq_fallback' | 'groq_only';
  gemini_model: string;
  groq_model: string;
  weather_timeout_ms: number;
  orchestrator_enabled?: boolean;
  onboarding_completed?: boolean;
  preferred_language?: 'en' | 'hi' | 'auto';
}

const DEFAULT_SETTINGS: AuraSettings = {
  weather_default_location: 'New Delhi',
  search_provider_mode: 'gemini_only',
  gemini_model: 'gemini-2.5-flash',
  groq_model: 'openai/gpt-oss-20b',
  weather_timeout_ms: 8000,
  orchestrator_enabled: false,
  onboarding_completed: false,
  preferred_language: 'en',
};

export class SettingsStore {
  private static instance: SettingsStore;
  private filePath: string;
  private settings: AuraSettings;

  private constructor() {
    this.filePath = resolveNovaDataFile('aura_settings.json');
    this.settings = { ...DEFAULT_SETTINGS };
    this.load();
  }

  public static getInstance(): SettingsStore {
    if (!SettingsStore.instance) {
      SettingsStore.instance = new SettingsStore();
    }
    return SettingsStore.instance;
  }

  private load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        this.settings = {
          ...DEFAULT_SETTINGS,
          ...(parsed && typeof parsed === 'object' ? parsed : {}),
          orchestrator_enabled:
            typeof parsed?.orchestrator_enabled === 'boolean'
              ? parsed.orchestrator_enabled
              : false,
          onboarding_completed:
            typeof parsed?.onboarding_completed === 'boolean'
              ? parsed.onboarding_completed
              : false,
        };
      }
    } catch {
      this.settings = { ...DEFAULT_SETTINGS };
    }
  }

  private save(): void {
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(this.settings, null, 2), 'utf-8');
    } catch (err) {
      console.error('[SettingsStore] Failed to save settings:', err);
    }
  }

  public get<K extends keyof AuraSettings>(key: K): AuraSettings[K] {
    return this.settings[key];
  }

  public set<K extends keyof AuraSettings>(key: K, value: AuraSettings[K]): void {
    this.settings[key] = value;
    this.save();
  }

  public getAll(): AuraSettings {
    return { ...this.settings };
  }
}

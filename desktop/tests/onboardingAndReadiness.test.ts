import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_EMPTY_PROFILE,
  SEED_PERSONAL_PROFILE,
  type UserPersonalProfile,
} from '../src/types/personalContext';
import { PersonalContextService } from '../src/services/personal/personalContextService';
import { PersonalProfileManager } from '../electron/personalProfileManager';
import { SettingsStore } from '../electron/settingsStore';
import {
  getOnboardingStateSnapshot,
  completeOnboardingRegistration,
} from '../electron/onboardingManager';
import { ModelManager, DEFAULT_TEXT_MODEL_TAG, DEFAULT_VISION_MODEL_TAG } from '../electron/intelligence/ModelManager';
import { OllamaEngine } from '../electron/intelligence/providers/OllamaEngine';
import { VoiceRuntimeManager } from '../electron/voiceRuntimeManager';
import { AURA_PERSONALIZATION_SECTION } from '../src/services/chat/novaPersonality';
import { OnboardingWizard } from '../src/components/onboarding/OnboardingWizard';
import { PersonalContextView } from '../src/components/fullscreen/PersonalContextView';
import { SettingsView } from '../src/components/fullscreen/SettingsView';
import { SystemHealthView } from '../src/components/fullscreen/SystemHealthView';
import { FullscreenAssistant } from '../src/components/fullscreen/FullscreenAssistant';
import { ChatService } from '../src/services/chat/chatService';
import type { ChatAdapter } from '../src/services/chat/types';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

function makeStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => store.set(key, String(value)),
    removeItem: (key: string) => store.delete(key),
    clear: () => store.clear(),
  };
}

describe('NOVA M3.6 Addition — First-Launch Onboarding, Local Profile & Ollama Readiness', () => {
  const originalEnv = { ...process.env };
  const originalWindow = (globalThis as any).window;
  const originalFetch = globalThis.fetch;
  let tempRoot = '';

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-onboarding-'));
    process.env.LOCALAPPDATA = tempRoot;
    delete process.env.AURA_HOME;
    delete process.env.NOVA_HOME;

    (PersonalProfileManager as any).instance = undefined;
    (SettingsStore as any).instance = undefined;
    (PersonalContextService as any).instance = undefined;
    ModelManager.resetInstance();

    const localStorage = makeStorageMock();
    (globalThis as any).window = {
      localStorage,
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  });

  afterEach(() => {
    ModelManager.resetInstance();
    (PersonalProfileManager as any).instance = undefined;
    (SettingsStore as any).instance = undefined;
    (PersonalContextService as any).instance = undefined;
    globalThis.fetch = originalFetch;
    (globalThis as any).window = originalWindow;
    process.env = { ...originalEnv };
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    } catch {}
    vi.restoreAllMocks();
  });

  // 1 & 9. Fresh install + Zero developer-specific defaults
  it('shows onboarding on fresh install and contains zero developer-specific personal data in defaults or UI', () => {
    expect(DEFAULT_EMPTY_PROFILE.name).toBe('');
    expect(SEED_PERSONAL_PROFILE.name).toBe('');
    expect(AURA_PERSONALIZATION_SECTION).not.toMatch(/Adit|VIT Bhopal|Computer Science Student/i);

    const profileMgr = PersonalProfileManager.getInstance();
    const settingsStore = SettingsStore.getInstance();
    const snap = getOnboardingStateSnapshot({ settingsStore, profileManager: profileMgr });

    expect(snap.needsOnboarding).toBe(true);
    expect(snap.onboardingCompleted).toBe(false);
    expect(snap.hasExistingProfile).toBe(false);
    expect(snap.profile.name).toBe('');

    const voiceMgr = new VoiceRuntimeManager();
    expect(voiceMgr.prepareTtsText('Hello user')).toBe('Hello user');

    // Verify rendered production components contain no developer PII
    const fullHtml = renderToStaticMarkup(
      React.createElement(FullscreenAssistant, {
        messages: [],
        state: 'idle',
        orbState: 'idle',
        backendStatus: 'CONNECTED',
        selectedModel: 'qwen3.5:4b',
        availableModels: [],
        ollamaVersion: '0.40.18',
        onSendMessage: () => {},
        onStopGeneration: () => {},
        onSelectModel: () => {},
        onRefreshModels: async () => {},
        onRefreshConnection: async () => {},
        onCollapseCompact: () => {},
        onCollapseWidget: () => {},
        onClose: () => {},
      })
    );
    expect(fullHtml).not.toMatch(/Adit Prasad|VIT Bhopal/i);

    const profileHtml = renderToStaticMarkup(React.createElement(PersonalContextView));
    expect(profileHtml).not.toMatch(/Adit Prasad|VIT Bhopal|B\.Tech Computer Science/i);

    const settingsHtml = renderToStaticMarkup(
      React.createElement(SettingsView, {
        backendStatus: 'CONNECTED',
        selectedModel: 'qwen3.5:4b',
        availableModels: [],
        ollamaVersion: '0.40.18',
        onSelectModel: () => {},
        onRefreshModels: async () => {},
        onRefreshConnection: async () => {},
      })
    );
    expect(settingsHtml).not.toContain('Adit');

    const healthHtml = renderToStaticMarkup(
      React.createElement(SystemHealthView, {
        backendStatus: 'CONNECTED',
        selectedModel: 'qwen3.5:4b',
        availableModels: [],
        ollamaVersion: '0.40.18',
        onRefreshAll: async () => {},
      })
    );
    expect(healthHtml).not.toContain('Adit');
  });

  // 2, 3, 4, 5, 6, 7, 8, 11. Registration validation, persistence across restarts, editing, personalization context
  it('validates display name, creates profile with optional fields, persists across restart, edits cleanly, and loads into prompt context', () => {
    const profileMgr = PersonalProfileManager.getInstance();
    const settingsStore = SettingsStore.getInstance();
    const voiceMgr = new VoiceRuntimeManager();

    // 4. Rejects missing display name
    const rejected = completeOnboardingRegistration(
      { profile: { ...DEFAULT_EMPTY_PROFILE, name: '   ' } },
      { settingsStore, profileManager: profileMgr, voiceRuntimeManager: voiceMgr }
    );
    expect(rejected.ok).toBe(false);
    expect(rejected.error).toContain('required');
    expect(settingsStore.get('onboarding_completed')).toBe(false);

    // 3 & 5 & 11. Valid creation with optional fields & preferences
    const created = completeOnboardingRegistration(
      {
        profile: {
          ...DEFAULT_EMPTY_PROFILE,
          name: 'Priya Sharma',
          role: 'Data Scientist',
          institution: 'Horizon Analytics',
          technicalInterests: ['Data Science', 'AI & Machine Learning'],
          skills: ['Python', 'SQL & Databases'],
          learningPreferences: ['Conceptual understanding with mental models'],
          explanationDepth: 'deep',
          responseStyle: 'technical',
          preferredLanguage: 'hi',
          personalizationEnabled: true,
        },
        preferredLanguage: 'hi',
        autoSpokenResponses: true,
      },
      { settingsStore, profileManager: profileMgr, voiceRuntimeManager: voiceMgr }
    );
    expect(created.ok).toBe(true);
    expect(created.snapshot?.needsOnboarding).toBe(false);
    expect(created.snapshot?.onboardingCompleted).toBe(true);

    // 2 & 6. Simulate app restart (new singleton instances reading disk)
    (PersonalProfileManager as any).instance = undefined;
    (SettingsStore as any).instance = undefined;
    const restartedProfileMgr = PersonalProfileManager.getInstance();
    const restartedSettings = SettingsStore.getInstance();
    const restartedSnap = getOnboardingStateSnapshot({
      settingsStore: restartedSettings,
      profileManager: restartedProfileMgr,
    });

    expect(restartedSnap.needsOnboarding).toBe(false);
    expect(restartedSnap.onboardingCompleted).toBe(true);
    expect(restartedSnap.profile.name).toBe('Priya Sharma');
    expect(restartedSnap.profile.role).toBe('Data Scientist');
    expect(restartedSnap.profile.skills).toEqual(['Python', 'SQL & Databases']);
    expect(restartedSnap.profile.explanationDepth).toBe('deep');
    expect(restartedSnap.profile.responseStyle).toBe('technical');

    // 7 & 8. Profile editing & loading into PersonalContextService prompt block
    const ctxSvc = PersonalContextService.getInstance();
    ctxSvc.saveProfile(restartedSnap.profile);
    ctxSvc.saveProfile({ role: 'Principal Data Scientist' });

    const block = ctxSvc.generateSystemPromptBlock();
    expect(block).toContain('User: Priya Sharma');
    expect(block).toContain('Principal Data Scientist, Horizon Analytics');
    expect(block).toContain('Skills & Expertise: Python, SQL & Databases');
    expect(block).toContain('Preferred Explanation Depth: deep');
    expect(block).toContain('Preferred Response Style: technical');
    expect(block).toContain('Preferred Language: hi');
  });

  // 10. Existing AURA profile preservation & migration without forcing registration
  it('preserves existing AURA user profile on upgrade and skips forced registration', () => {
    const legacyAuraDir = path.join(tempRoot, 'AURA');
    fs.mkdirSync(legacyAuraDir, { recursive: true });
    const legacyProfile: UserPersonalProfile = {
      ...DEFAULT_EMPTY_PROFILE,
      name: 'Existing AURA User',
      role: 'Architect',
      institution: 'Legacy Corp',
      technicalInterests: ['Systems & Architecture'],
      personalizationEnabled: true,
      lastUpdated: 1700000000000,
    };
    fs.writeFileSync(path.join(legacyAuraDir, 'profile.json'), JSON.stringify(legacyProfile), 'utf8');
    fs.writeFileSync(
      path.join(legacyAuraDir, 'aura_settings.json'),
      JSON.stringify({ weather_default_location: 'Bengaluru', orchestrator_enabled: true }),
      'utf8'
    );

    const profileMgr = PersonalProfileManager.getInstance();
    const settingsStore = SettingsStore.getInstance();
    const snap = getOnboardingStateSnapshot({ settingsStore, profileManager: profileMgr });

    expect(snap.isMigratedFromAura).toBe(true);
    expect(snap.hasExistingProfile).toBe(true);
    expect(snap.needsOnboarding).toBe(false);
    expect(snap.profile.name).toBe('Existing AURA User');
    expect(settingsStore.get('weather_default_location')).toBe('Bengaluru');
    expect(fs.existsSync(path.join(legacyAuraDir, 'profile.json'))).toBe(true);
  });

  // 12–19 & 24. Ollama version check, service-not-running vs not-detected, /api/tags, exact matching, readiness states & recovery
  it('verifies Ollama availability, differentiates service_not_running vs not_detected, checks exact models, and recovers', async () => {
    const mm = ModelManager.getInstance();
    const ollama = mm.getOllamaEngine();

    // 13 & 14. Connection refused while executable detected -> service_not_running (not falsely claimed uninstalled)
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:11434')) as any;
    vi.spyOn(ollama, 'detectWindowsExecutable').mockResolvedValue({
      found: true,
      path: 'C:\\Users\\Test\\AppData\\Local\\Programs\\Ollama\\ollama.exe',
    });

    const stoppedReport = await mm.checkEnvironmentReadiness();
    expect(stoppedReport.reachable).toBe(false);
    expect(stoppedReport.installState).toBe('service_not_running');
    expect(stoppedReport.executableDetected).toBe(true);
    expect(stoppedReport.chatReady).toBe(false);

    // 14. Connection refused & executable absent -> not_detected
    vi.spyOn(ollama, 'detectWindowsExecutable').mockResolvedValue({ found: false });
    const notDetectedReport = await mm.checkEnvironmentReadiness();
    expect(notDetectedReport.installState).toBe('not_detected');

    // 16 & 18 & 24. Recovery -> Ollama reachable, ONLY near-match installed ('qwen3.5:4b-instruct' != 'qwen3.5:4b')
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/version')) {
        return new Response(JSON.stringify({ version: '0.40.18' }), { status: 200 });
      }
      if (url.endsWith('/api/tags')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'qwen3.5:4b-instruct', size: 2_500_000_000 },
              { name: 'qwen3-vl:32b', size: 18_000_000_000 },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }) as any;

    const missingExactReport = await mm.checkEnvironmentReadiness();
    expect(missingExactReport.reachable).toBe(true);
    expect(missingExactReport.ollamaVersion).toBe('0.40.18');
    expect(missingExactReport.chatReady).toBe(false);
    expect(missingExactReport.visionReady).toBe(false);
    expect(missingExactReport.readinessLevel).toBe('models_missing');

    // 17. Default text model installed, vision model missing -> chat usable, vision unavailable, not marked fullyReady
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/version')) {
        return new Response(JSON.stringify({ version: '0.40.18' }), { status: 200 });
      }
      if (url.endsWith('/api/tags')) {
        return new Response(
          JSON.stringify({
            models: [{ name: DEFAULT_TEXT_MODEL_TAG, size: 3_100_000_000 }],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }) as any;

    const chatOnlyReport = await mm.checkEnvironmentReadiness();
    expect(chatOnlyReport.chatReady).toBe(true);
    expect(chatOnlyReport.visionReady).toBe(false);
    expect(chatOnlyReport.fullyReady).toBe(false);
    expect(chatOnlyReport.readinessLevel).toBe('chat_only_ready');

    // 15 & 19. Both exact required models installed after inventory refresh
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/version')) {
        return new Response(JSON.stringify({ version: '0.40.18' }), { status: 200 });
      }
      if (url.endsWith('/api/tags')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: DEFAULT_TEXT_MODEL_TAG, size: 3_100_000_000 },
              { name: DEFAULT_VISION_MODEL_TAG, size: 6_200_000_000 },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }) as any;

    const fullReport = await mm.checkEnvironmentReadiness();
    expect(fullReport.fullyReady).toBe(true);
    expect(fullReport.readinessLevel).toBe('fully_ready');
    expect(fullReport.requiredModels.find((m) => m.name === DEFAULT_TEXT_MODEL_TAG)?.pullCommand).toBe(
      `ollama pull ${DEFAULT_TEXT_MODEL_TAG}`
    );
  });

  // 20, 21, 22, 23. Explicit-consent download, no download without consent, no arbitrary pull, no model deletion
  it('enforces explicit confirmation and allowlist on /api/pull, emits progress, refreshes tags, and never deletes models', async () => {
    const mm = ModelManager.getInstance();
    let installedModels = [{ name: 'llama3.2:latest', size: 2_000_000_000 }];
    const deletedUrls: string[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (method === 'DELETE') {
        deletedUrls.push(url);
      }
      if (url.endsWith('/api/version')) {
        return new Response(JSON.stringify({ version: '0.40.18' }), { status: 200 });
      }
      if (url.endsWith('/api/tags')) {
        return new Response(JSON.stringify({ models: installedModels }), { status: 200 });
      }
      if (url.endsWith('/api/pull')) {
        installedModels = [
          ...installedModels,
          { name: DEFAULT_TEXT_MODEL_TAG, size: 3_100_000_000 },
        ];
        const ndjson =
          JSON.stringify({ status: 'downloading', completed: 50, total: 100 }) +
          '\n' +
          JSON.stringify({ status: 'success', completed: 100, total: 100 }) +
          '\n';
        return new Response(ndjson, { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = fetchMock as any;

    // 22. No download without confirmation
    const unconfirmed = await mm.pullRequiredModel({
      modelName: DEFAULT_TEXT_MODEL_TAG,
      confirmed: false,
    });
    expect(unconfirmed.ok).toBe(false);
    expect(fetchMock.mock.calls.some((c) => String(c[0]).endsWith('/api/pull'))).toBe(false);

    // Rejects arbitrary unallowlisted model pull
    const arbitrary = await mm.pullRequiredModel({
      modelName: 'untrusted/random-model:latest',
      confirmed: true,
    });
    expect(arbitrary.ok).toBe(false);
    expect(arbitrary.error).toContain('not permitted');

    // 21 & 23. Confirmed pull downloads allowlisted model, refreshes /api/tags, leaves existing models untouched
    const events: any[] = [];
    const mockWin = {
      isDestroyed: () => false,
      webContents: {
        send: (_ch: string, evt: any) => events.push(evt),
      },
    } as any;

    const confirmedRes = await mm.pullRequiredModel(
      { modelName: DEFAULT_TEXT_MODEL_TAG, confirmed: true },
      mockWin
    );
    expect(confirmedRes.ok).toBe(true);
    expect(confirmedRes.readiness?.chatReady).toBe(true);
    expect(confirmedRes.readiness?.installedModelNames).toContain('llama3.2:latest');
    expect(events.some((e) => e.done === true)).toBe(true);
    expect(deletedUrls.length).toBe(0);
  });

  // 25. Onboarding UI rendering + normal chat behavior after setup
  it('renders OnboardingWizard cleanly and supports normal chat flow with saved local profile after completion', async () => {
    const wizardHtml = renderToStaticMarkup(
      React.createElement(OnboardingWizard, {
        initialState: {
          needsOnboarding: true,
          onboardingCompleted: false,
          hasExistingProfile: false,
          isMigratedFromAura: false,
          profile: { ...DEFAULT_EMPTY_PROFILE },
          preferredLanguage: 'en',
          autoSpokenResponses: false,
        },
        onComplete: () => {},
      })
    );
    expect(wizardHtml).toContain('Welcome to NOVA');
    expect(wizardHtml).toContain('Neural Orchestration and Virtual Assistant');

    PersonalContextService.getInstance().saveProfile({
      name: 'Taylor',
      role: 'Engineer',
      personalizationEnabled: true,
    });

    const adapter: ChatAdapter = {
      name: 'Mock',
      isMock: true,
      description: 'Test adapter',
      sendMessage: async (_msgs, onChunk) => {
        onChunk?.('<AURA_SPOKEN>Ready to assist.</AURA_SPOKEN><AURA_WRITTEN>Hello Taylor, I am ready.</AURA_WRITTEN>');
        return '<AURA_SPOKEN>Ready to assist.</AURA_SPOKEN><AURA_WRITTEN>Hello Taylor, I am ready.</AURA_WRITTEN>';
      },
    };

    const chat = new ChatService(adapter);
    await chat.sendMessage('Hi NOVA');
    const msgs = chat.getMessages();
    expect(msgs.some((m) => m.role === 'assistant' && m.content.includes('Hello Taylor'))).toBe(true);
  });

  it('contains zero developer PII in staged onboarding & source assets under dist-electron targets', () => {
    const onboardingSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src', 'components', 'onboarding', 'OnboardingWizard.tsx'),
      'utf8'
    );
    expect(onboardingSrc).not.toMatch(/Adit|VIT Bhopal/i);
  });
});

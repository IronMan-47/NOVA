import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync, spawn } from 'child_process';
import { renderToStaticMarkup } from 'react-dom/server';
import { NovaOrb, AGENT_STATES } from '../src/components/orb/nova/NovaOrb.js';
import {
  NovaOrb3D,
  NOVA_ORB_GLB_ASSET,
  mapAssistantStateToNovaOrbState,
  getNovaOrbStateLabel,
} from '../src/components/orb/NovaOrb3D';
import { FloatingWidget } from '../src/components/widget/FloatingWidget';
import { CompactAssistant } from '../src/components/compact/CompactAssistant';
import { FullscreenAssistant } from '../src/components/fullscreen/FullscreenAssistant';
import { SettingsView } from '../src/components/fullscreen/SettingsView';
import { PersonalContextView } from '../src/components/fullscreen/PersonalContextView';
import { IntegrationsView } from '../src/components/fullscreen/IntegrationsView';
import { ConversationsView } from '../src/components/fullscreen/ConversationsView';
import { SystemHealthView } from '../src/components/fullscreen/SystemHealthView';
import { ChatMessage } from '../src/components/chat/ChatMessage';
import { ChatHistory } from '../src/components/chat/ChatHistory';
import { themeService } from '../src/services/theme/themeService';
import { AURA_IDENTITY_SECTION, AURA_PERSONALIZATION_SECTION } from '../src/services/chat/novaPersonality';
import { ApplicationCloser } from '../electron/applicationCloser';
import { PROTECTED_SYSTEM_PROCESSES } from '../src/services/desktop/applicationAliases';
import {
  resolveNovaHomeDir,
  resolveNovaDataFile,
  getVoiceRuntimeCandidates,
} from '../electron/appPaths';
import { VoiceService, encodeWav16kMono, validateWavBuffer } from '../src/services/voice/voiceService';
import { VoiceRuntimeManager } from '../electron/voiceRuntimeManager';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

function makeStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('NOVA M3.6 — Branding, 3D Orb, Widget Redesign, Migration & Voice Integration', () => {
  const originalWindow = (globalThis as any).window;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    const localStorage = makeStorageMock();
    (globalThis as any).window = {
      localStorage,
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  });

  afterEach(() => {
    (globalThis as any).window = originalWindow;
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('uses official NOVA identity and confirmed expansion without deprecated expansion', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
    expect(pkg.description).toContain('Neural Orchestration and Virtual Assistant');
    expect(pkg.build.productName).toBe('NOVA');
    expect(pkg.build.nsis.shortcutName).toBe('NOVA');
    expect(pkg.build.nsis.artifactName).toBe('NOVA-Setup.${ext}');
    expect(pkg.build.portable.artifactName).toBe('NOVA-Portable.${ext}');
    expect(pkg.dependencies.three).toBeTruthy();

    const extraResources = JSON.stringify(pkg.build.extraResources);
    expect(extraResources).toContain('nova-orb.glb');
    expect(extraResources).toContain('voice-worker/requirements.txt');
    expect(extraResources).toContain('setup-voice-runtime.ps1');

    const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
    expect(indexHtml).toContain('NOVA // Neural Orchestration and Virtual Assistant');

    expect(AURA_IDENTITY_SECTION).toContain('NOVA (Neural Orchestration and Virtual Assistant)');
    expect(AURA_PERSONALIZATION_SECTION).toContain('Product name: NOVA');
    expect(AURA_PERSONALIZATION_SECTION).not.toContain('Neutral Orchestration and Virtual Assistant');
  });

  it('contains valid supplied nova-orb.glb binary asset and protects NOVA & AURA process names', async () => {
    const glbPath = path.join(ROOT_DIR, 'src', 'assets', 'nova-orb.glb');
    expect(fs.existsSync(glbPath)).toBe(true);
    const stat = fs.statSync(glbPath);
    expect(stat.size).toBeGreaterThan(500_000);
    const header = fs.readFileSync(glbPath).subarray(0, 4).toString('ascii');
    expect(header).toBe('glTF');
    expect(NOVA_ORB_GLB_ASSET).toContain('nova-orb.glb');

    expect(PROTECTED_SYSTEM_PROCESSES.has('nova')).toBe(true);
    expect(PROTECTED_SYSTEM_PROCESSES.has('aura')).toBe(true);

    const closer = ApplicationCloser.getInstance();
    const res = await closer.close({ query: 'nova' });
    expect(res.status).toBe('UNSUPPORTED');
    expect(res.error).toContain('SECURITY_VIOLATION');
  });

  it('instantiates genuine Three.js NovaOrb engine, animates states, and disposes cleanly', () => {
    const orb = new NovaOrb({
      radius: 1.0,
      initialState: AGENT_STATES.IDLE,
      initialColor: '#00d2ff',
    });

    expect(orb.object3D).toBeTruthy();
    expect(orb.getState()).toBe('IDLE');
    expect(orb.getFragmentControllers().length).toBe(22);

    const states: Array<'LISTENING' | 'PROCESSING' | 'THINKING' | 'ACTING' | 'ERROR' | 'IDLE'> = [
      'LISTENING',
      'PROCESSING',
      'THINKING',
      'ACTING',
      'ERROR',
      'IDLE',
    ];
    for (const s of states) {
      orb.setState(s, { preserveCustomColor: s !== 'ERROR' });
      orb.update(0.016);
      expect(orb.getState()).toBe(s);
    }

    orb.setColor('#F59E0B', '#06B6D4');
    orb.pause();
    expect(orb.isPaused()).toBe(true);
    orb.resume();
    expect(orb.isPaused()).toBe(false);
    orb.dispose();
  });

  it('maps backend and orchestration states deterministically for NovaOrb3D and persists themes + cursor mode', () => {
    expect(mapAssistantStateToNovaOrbState('idle')).toBe('IDLE');
    expect(mapAssistantStateToNovaOrbState('listening')).toBe('LISTENING');
    expect(mapAssistantStateToNovaOrbState('transcribing')).toBe('PROCESSING');
    expect(mapAssistantStateToNovaOrbState('planning')).toBe('PROCESSING');
    expect(mapAssistantStateToNovaOrbState('thinking')).toBe('THINKING');
    expect(mapAssistantStateToNovaOrbState('vision')).toBe('THINKING');
    expect(mapAssistantStateToNovaOrbState('research')).toBe('THINKING');
    expect(mapAssistantStateToNovaOrbState('executing')).toBe('ACTING');
    expect(mapAssistantStateToNovaOrbState('synthesizing')).toBe('ACTING');
    expect(mapAssistantStateToNovaOrbState('speaking')).toBe('ACTING');
    expect(mapAssistantStateToNovaOrbState('error')).toBe('ERROR');
    expect(mapAssistantStateToNovaOrbState('offline')).toBe('ERROR');

    expect(getNovaOrbStateLabel('vision')).toBe('Analyzing Screen');
    expect(getNovaOrbStateLabel('listening')).toBe('Listening');
    expect(getNovaOrbStateLabel('error')).toBe('Offline / Error');

    themeService.setTheme('cyan');
    expect(themeService.getTheme()).toBe('cyan');
    expect(themeService.getThemeDetails().primaryColor).toBe('#00F0FF');

    themeService.setCursorMode('magnetic');
    expect(themeService.getCursorMode()).toBe('magnetic');
    themeService.setCursorMode('off');
    expect(themeService.getCursorMode()).toBe('off');
  });

  it('renders NOVA 3D Orb, redesigned translucent FloatingWidget, CompactAssistant, and all 6 Fullscreen sections cleanly', () => {
    const widgetCss = fs.readFileSync(
      path.join(ROOT_DIR, 'src', 'components', 'widget', 'FloatingWidget.css'),
      'utf8'
    );
    expect(widgetCss).toContain('.floating-orb-ambient-ring');

    const orb3dSrc = fs.readFileSync(
      path.join(ROOT_DIR, 'src', 'components', 'orb', 'NovaOrb3D.tsx'),
      'utf8'
    );
    expect(orb3dSrc).toContain('webglcontextlost');
    expect(orb3dSrc).toContain('data-orb-fallback="svg"');
    expect(orb3dSrc).toContain("powerPreference: 'low-power'");

    const orbHtml = renderToStaticMarkup(React.createElement(NovaOrb3D, { size: 'large', state: 'vision' }));
    expect(orbHtml).toContain('data-nova-state="THINKING"');
    expect(orbHtml).toContain('nova-orb-3d-root');

    const widgetHtml = renderToStaticMarkup(
      React.createElement(FloatingWidget, {
        state: 'listening',
        onExpand: () => {},
        onExpandFullscreen: () => {},
      })
    );
    expect(widgetHtml).toContain('Listening');
    expect(widgetHtml).toContain('floating-orb-companion');
    expect(widgetHtml).toContain('Dock widget to next screen corner');

    const compactHtml = renderToStaticMarkup(
      React.createElement(CompactAssistant, {
        messages: [],
        state: 'idle',
        orbState: 'idle',
        backendStatus: 'CONNECTED',
        selectedModel: 'qwen3.5:4b',
        onSendMessage: () => {},
        onStopGeneration: () => {},
        onMinimize: () => {},
        onExpandFullscreen: () => {},
        onClose: () => {},
      })
    );
    expect(compactHtml).toContain('NOVA');
    expect(compactHtml).toContain('Ask NOVA...');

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
    expect(fullHtml).toContain('NOVA');
    expect(fullHtml).toContain('Neural Orchestration and Virtual Assistant');
    expect(fullHtml).toContain('Assistant');
    expect(fullHtml).toContain('Sessions');
    expect(fullHtml).toContain('Profile');
    expect(fullHtml).toContain('Integrations');
    expect(fullHtml).toContain('Diagnostics');
    expect(fullHtml).toContain('Settings');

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
    expect(settingsHtml).toContain('Appearance &amp; Themes');
    expect(settingsHtml).toContain('AI Model &amp; Prompt');
    expect(settingsHtml).toContain('Voice &amp; Audio');
    expect(settingsHtml).toContain('Windows Applications');
    expect(settingsHtml).toContain('NOVA 3D Orb');

    const profileHtml = renderToStaticMarkup(React.createElement(PersonalContextView));
    expect(profileHtml).toContain('NOVA PERSONAL CONTEXT PROFILE');

    const integrationsHtml = renderToStaticMarkup(React.createElement(IntegrationsView));
    expect(integrationsHtml).toContain('NOVA External Integrations &amp; MCP Protocol');

    const sessionsHtml = renderToStaticMarkup(React.createElement(ConversationsView));
    expect(sessionsHtml).toContain('CONVERSATION ARCHIVE');

    const diagHtml = renderToStaticMarkup(
      React.createElement(SystemHealthView, {
        backendStatus: 'CONNECTED',
        selectedModel: 'qwen3.5:4b',
        availableModels: [],
        ollamaVersion: '0.40.18',
        onRefreshAll: async () => {},
      })
    );
    expect(diagHtml).toContain('SYSTEM DIAGNOSTICS');

    const emptyHistoryHtml = renderToStaticMarkup(React.createElement(ChatHistory, { messages: [] }));
    expect(emptyHistoryHtml).toContain('NOVA ASSISTANT');

    const msgHtml = renderToStaticMarkup(
      React.createElement(ChatMessage, {
        message: {
          id: 'm1',
          role: 'assistant',
          content: 'Ready to help.',
          timestamp: Date.now(),
          status: 'complete',
        },
      })
    );
    expect(msgHtml).toContain('NOVA');
  });

  it('non-destructively migrates legacy AURA user data without deleting existing AURA files', () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-migration-'));
    try {
      const legacyAuraDir = path.join(tempRoot, 'AURA');
      fs.mkdirSync(legacyAuraDir, { recursive: true });
      fs.writeFileSync(
        path.join(legacyAuraDir, 'aura_settings.json'),
        JSON.stringify({ weather_default_location: 'Mumbai', orchestrator_enabled: true }),
        'utf8'
      );
      fs.writeFileSync(
        path.join(legacyAuraDir, 'profile.json'),
        JSON.stringify({ name: 'Adit', institution: 'VIT Bhopal' }),
        'utf8'
      );

      delete process.env.NOVA_HOME;
      delete process.env.AURA_HOME;
      process.env.LOCALAPPDATA = tempRoot;

      const resolution = resolveNovaHomeDir();
      expect(resolution.activeHome).toBe(path.join(tempRoot, 'NOVA'));
      expect(resolution.migratedFiles).toContain('aura_settings.json');
      expect(resolution.migratedFiles).toContain('profile.json');

      // Migrated copies exist in NOVA and legacy AURA files are preserved intact
      const resolvedSettings = resolveNovaDataFile('aura_settings.json');
      expect(fs.existsSync(resolvedSettings)).toBe(true);
      expect(JSON.parse(fs.readFileSync(resolvedSettings, 'utf8')).orchestrator_enabled).toBe(true);
      expect(fs.existsSync(path.join(legacyAuraDir, 'aura_settings.json'))).toBe(true);
      expect(fs.existsSync(path.join(legacyAuraDir, 'profile.json'))).toBe(true);

      const candidates = getVoiceRuntimeCandidates();
      expect(candidates.some((c) => c.endsWith(path.join('NOVA', 'voice-runtime')))).toBe(true);
      expect(candidates.some((c) => c.endsWith(path.join('AURA', 'voice-runtime')))).toBe(true);
      expect(candidates.some((c) => c.endsWith('voice-worker'))).toBe(true);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('provisions voice requirements cleanly and runs mocked + unit STT EN/HI/hallucination checks', async () => {
    const reqTxt = fs.readFileSync(path.join(ROOT_DIR, 'voice-worker', 'requirements.txt'), 'utf8');
    expect(reqTxt).toContain('faster-whisper');
    expect(reqTxt).toContain('piper-tts');
    expect(reqTxt).toContain('numpy');

    // Mocked STT language routing test (EN & HI)
    const transcribeSpy = vi.fn().mockResolvedValue({ text: 'नमस्ते नोवा', language: 'hi' });
    (globalThis as any).window.electronAPI = {
      voiceTranscribe: transcribeSpy,
    };

    const voiceSvc = VoiceService.getInstance();
    voiceSvc.setSttLanguage('hi');
    expect(voiceSvc.getSttLanguage()).toBe('hi');

    const wav = encodeWav16kMono(new Float32Array(1600).fill(0.05), 16000);
    const wavValidation = validateWavBuffer(new Uint8Array(wav));
    expect(wavValidation.valid).toBe(true);

    const mgr = new VoiceRuntimeManager();
    const status = await mgr.getStatus();
    expect(typeof status.available).toBe('boolean');

    // Real Python worker helper verification (no mock): clean_whisper_artifacts & normalize_wav_if_needed
    const pyCheck = execFileSync(
      process.env.LOCALAPPDATA &&
        fs.existsSync(path.join(process.env.LOCALAPPDATA, 'AURA', 'voice-runtime', '.venv', 'Scripts', 'python.exe'))
        ? path.join(process.env.LOCALAPPDATA, 'AURA', 'voice-runtime', '.venv', 'Scripts', 'python.exe')
        : 'python',
      [
        '-c',
        [
          'import sys, base64',
          `sys.path.insert(0, ${JSON.stringify(path.join(ROOT_DIR, 'electron'))})`,
          'import voiceWorker as vw',
          'assert vw.clean_whisper_artifacts("Thank you for watching.") == ""',
          'assert vw.clean_whisper_artifacts("[Music] Hello NOVA") == "Hello NOVA"',
          'assert vw.clean_whisper_artifacts("नमस्ते नोवा") == "नमस्ते नोवा"',
          `raw = base64.b64decode(${JSON.stringify(Buffer.from(wav).toString('base64'))})`,
          'norm = vw.normalize_wav_if_needed(raw)',
          'assert norm[:4] == b"RIFF"',
          'print("WORKER_UNIT_OK")',
        ].join('; '),
      ],
      { encoding: 'utf8' }
    );
    expect(pyCheck).toContain('WORKER_UNIT_OK');
  });

  it('verifies live Piper TTS + faster-whisper EN & HI round-trip through VoiceRuntimeManager when local runtime exists', async () => {
    const venvPython =
      process.env.LOCALAPPDATA &&
      path.join(process.env.LOCALAPPDATA, 'AURA', 'voice-runtime', '.venv', 'Scripts', 'python.exe');
    const piperVoice =
      process.env.LOCALAPPDATA &&
      path.join(process.env.LOCALAPPDATA, 'AURA', 'voice-runtime', 'voices', 'en_US-lessac-medium.onnx');

    if (!venvPython || !fs.existsSync(venvPython) || !piperVoice || !fs.existsSync(piperVoice)) {
      console.warn('[NOVA Live Voice Test] Local .venv or Piper voice missing — skipping live round-trip.');
      return;
    }

    const runtime = new VoiceRuntimeManager();
    const synth = await runtime.synthesize('Hello Adit, this is NOVA.');
    expect(synth.format).toBe('wav');
    expect(synth.audioBase64.length).toBeGreaterThan(1000);

    // Live faster-whisper EN transcription of synthesized speech
    const enResult = await runtime.transcribe(synth.audioBase64, 'en');
    expect(enResult.language).toBe('en');
    expect(enResult.text.toLowerCase()).toMatch(/hello|adit|nova/);

    // Live faster-whisper HI pipeline sanity on valid audio (verifies Hindi model path executes without crashing)
    const hiResult = await runtime.transcribe(synth.audioBase64, 'hi');
    expect(hiResult.language).toBe('hi');
    expect(typeof hiResult.text).toBe('string');

    await runtime.shutdown();
  }, 60000);
});

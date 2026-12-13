import React, { useState, useEffect } from 'react';
import { useTheme } from '../../services/theme/useTheme';
import type { OllamaStatus, OllamaModel } from '../../services/ollama/types';
import type { VoiceStatus, VoiceDiagnosticState } from '../../types/voice';
import type { DiscoveredApplication } from '../../types/desktop';
import { VoiceService } from '../../services/voice/voiceService';
import { DesktopAppService } from '../../services/desktop/desktopAppService';
import { defaultChatService } from '../../services/chat/chatService';
import { DEFAULT_AURA_PERSONALITY_PROMPT } from '../../services/chat/novaPersonality';
import type { ProviderDescriptor, EngineHealth } from '../../../electron/intelligence/types';
import type { OllamaReadinessReport } from '../../types/onboarding';
import {
  Palette,
  Cpu,
  Volume2,
  AppWindow,
  RotateCcw,
  Check,
  Loader2,
  ExternalLink,
  XCircle,
  MousePointer,
  Sparkles,
  Copy,
  RefreshCw,
} from 'lucide-react';
import './SettingsView.css';

interface SettingsViewProps {
  backendStatus: OllamaStatus;
  selectedModel: string;
  availableModels: OllamaModel[];
  ollamaVersion: string;
  onSelectModel: (modelName: string) => void;
  onRefreshModels: () => Promise<void>;
  onRefreshConnection: () => Promise<void>;
  onReopenOnboarding?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  backendStatus,
  selectedModel,
  availableModels,
  ollamaVersion,
  onSelectModel,
  onRefreshModels,
  onRefreshConnection,
  onReopenOnboarding,
}) => {
  const { themeId, themes, setTheme, cursorMode, setCursorMode } = useTheme();
  const [activeTab, setActiveTab] = useState<'appearance' | 'ai' | 'voice' | 'applications'>('appearance');

  // AI settings
  const [activeProvider, setActiveProvider] = useState<string>(
    defaultChatService.getActiveProvider() || 'ollama'
  );
  const [providersList, setProvidersList] = useState<ProviderDescriptor[]>([]);
  const [providerHealth, setProviderHealth] = useState<EngineHealth | null>(null);
  const [endpointInput, setEndpointInput] = useState('http://127.0.0.1:11434');
  const [endpointError, setEndpointError] = useState<string | null>(null);
  const [systemPromptInput, setSystemPromptInput] = useState<string>(
    defaultChatService.getSystemPrompt() || DEFAULT_AURA_PERSONALITY_PROMPT
  );
  const [isSavingAI, setIsSavingAI] = useState(false);
  const [aiSaveSuccess, setAiSaveSuccess] = useState(false);
  const [orchestratorEnabled, setOrchestratorEnabled] = useState<boolean>(false);
  const [isTogglingOrchestrator, setIsTogglingOrchestrator] = useState<boolean>(false);
  const [orchestratorToggleError, setOrchestratorToggleError] = useState<string | null>(null);
  const [readinessReport, setReadinessReport] = useState<OllamaReadinessReport | null>(null);
  const [isCheckingReadiness, setIsCheckingReadiness] = useState(false);
  const [copiedPullCmd, setCopiedPullCmd] = useState<string | null>(null);

  // Voice settings
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus | null>(null);
  const [autoSpoken, setAutoSpoken] = useState(false);
  const [sttLanguage, setSttLanguage] = useState<'en' | 'hi' | 'auto'>(() =>
    VoiceService.getInstance().getSttLanguage()
  );
  const [isTestingVoice, setIsTestingVoice] = useState(false);
  const [testVoiceSuccess, setTestVoiceSuccess] = useState(false);
  const [diagnosticState, setDiagnosticState] = useState<VoiceDiagnosticState | null>(null);
  const [isOpeningPlayer, setIsOpeningPlayer] = useState(false);
  const [isSettingUpVoice, setIsSettingUpVoice] = useState(false);
  const [voiceSetupMessage, setVoiceSetupMessage] = useState<string | null>(null);

  // Desktop apps
  const [discoveredApps, setDiscoveredApps] = useState<DiscoveredApplication[]>([]);
  const [appSearch, setAppSearch] = useState('');
  const [isRefreshingApps, setIsRefreshingApps] = useState(false);
  const [appOpMsg, setAppOpMsg] = useState<string | null>(null);

  useEffect(() => {
    if (window.electronAPI?.modelListProviders) {
      window.electronAPI.modelListProviders().then((list) => {
        if (Array.isArray(list)) {
          setProvidersList(list);
          const current = list.find((p) => p.id === activeProvider);
          if (current?.configuredEndpoint) {
            setEndpointInput(current.configuredEndpoint);
          }
        }
      }).catch(() => {});
    }

    if (window.electronAPI?.modelCheckHealth) {
      window.electronAPI.modelCheckHealth({ providerId: activeProvider }).then((h) => {
        setProviderHealth(h);
      }).catch(() => {});
    }

    if (window.electronAPI?.ollamaGetConfig) {
      window.electronAPI.ollamaGetConfig().then((cfg) => {
        if (activeProvider === 'ollama' && cfg?.endpoint) setEndpointInput(cfg.endpoint);
        if (cfg?.systemPrompt) setSystemPromptInput(cfg.systemPrompt);
      }).catch(() => {});
    }

    const voice = VoiceService.getInstance();
    voice.getStatus().then((st) => setVoiceStatus(st)).catch(() => {});
    setAutoSpoken(voice.getAutoSpokenResponses());

    const unsubVoice = voice.onConfigChange((cfg) => {
      setAutoSpoken(cfg.autoSpokenResponses);
    });

    DesktopAppService.getInstance().getApplications().then((apps) => {
      setDiscoveredApps(apps);
    }).catch(() => {});

    if (window.electronAPI?.orchestratorGetStatus) {
      window.electronAPI.orchestratorGetStatus().then((status) => {
        setOrchestratorEnabled(Boolean(status?.enabled));
      }).catch(() => {});
    }

    if (window.electronAPI?.modelCheckReadiness) {
      window.electronAPI.modelCheckReadiness().then((report) => {
        setReadinessReport(report);
      }).catch(() => {});
    }

    return unsubVoice;
  }, [activeProvider]);

  const handleToggleOrchestration = async (enabled: boolean) => {
    setOrchestratorToggleError(null);
    const prev = orchestratorEnabled;
    setOrchestratorEnabled(enabled);
    if (!window.electronAPI?.orchestratorSetEnabled) {
      defaultChatService.setOrchestrationEnabled(enabled);
      return;
    }

    setIsTogglingOrchestrator(true);
    try {
      const status = await window.electronAPI.orchestratorSetEnabled({ enabled });
      const actual = Boolean(status?.enabled);
      setOrchestratorEnabled(actual);
      defaultChatService.setOrchestrationEnabled(actual);
    } catch (err: any) {
      setOrchestratorEnabled(prev);
      setOrchestratorToggleError(err?.message || 'Failed to update orchestration setting.');
    } finally {
      setIsTogglingOrchestrator(false);
    }
  };

  const handleSwitchProvider = async (providerId: string) => {
    const previousProvider = activeProvider;
    setActiveProvider(providerId);
    setEndpointError(null);
    const res = await defaultChatService.setActiveProvider(providerId);
    if (!res.success) {
      setActiveProvider(previousProvider);
      setEndpointError(res.error || 'Failed to switch provider');
      return;
    }
    if (window.electronAPI?.modelListProviders) {
      const list = await window.electronAPI.modelListProviders();
      setProvidersList(list);
      const current = list.find((p) => p.id === providerId);
      if (current?.configuredEndpoint) {
        setEndpointInput(current.configuredEndpoint);
      }
    }
    if (window.electronAPI?.modelCheckHealth) {
      const h = await window.electronAPI.modelCheckHealth({ providerId });
      setProviderHealth(h);
    }
    await onRefreshConnection();
    await onRefreshModels();
  };

  const handleSaveAISettings = async () => {
    setEndpointError(null);
    const trimmed = endpointInput.trim().replace(/\/+$/, '');

    let isLoopback = false;
    try {
      const u = new URL(trimmed);
      isLoopback =
        u.protocol === 'http:' &&
        ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(u.hostname.toLowerCase());
    } catch {}

    if (!isLoopback) {
      setEndpointError(
        'Endpoint restricted to local loopback (e.g. http://127.0.0.1:11434, http://localhost:8000/v1).'
      );
      return;
    }

    setIsSavingAI(true);
    try {
      await defaultChatService.setSystemPrompt(systemPromptInput);

      if (window.electronAPI?.modelSetEndpoint) {
        const setRes = await window.electronAPI.modelSetEndpoint({
          providerId: activeProvider,
          endpoint: trimmed,
        });
        if (!setRes.ok) {
          setEndpointError(setRes.error || 'Failed to save endpoint');
          setIsSavingAI(false);
          return;
        }
      }

      if (activeProvider === 'ollama' && window.electronAPI?.ollamaSaveConfig) {
        await window.electronAPI.ollamaSaveConfig({
          endpoint: trimmed,
          selectedModel,
          systemPrompt: systemPromptInput,
        });
      }

      const h = await window.electronAPI?.modelCheckHealth?.({
        providerId: activeProvider,
        endpoint: trimmed,
      });
      if (h) setProviderHealth(h);

      await onRefreshConnection();
      await onRefreshModels();

      setAiSaveSuccess(true);
      setTimeout(() => setAiSaveSuccess(false), 2000);
    } catch (err: any) {
      setEndpointError(err?.message || 'Failed to save configuration');
    } finally {
      setIsSavingAI(false);
    }
  };

  const handleRestorePrompt = async () => {
    setSystemPromptInput(DEFAULT_AURA_PERSONALITY_PROMPT);
    await defaultChatService.setSystemPrompt(DEFAULT_AURA_PERSONALITY_PROMPT);
    if (window.electronAPI?.ollamaSaveConfig) {
      await window.electronAPI.ollamaSaveConfig({
        systemPrompt: DEFAULT_AURA_PERSONALITY_PROMPT,
      });
    }
  };

  const handleToggleAutoSpoken = async (enabled: boolean) => {
    setAutoSpoken(enabled);
    await VoiceService.getInstance().setAutoSpokenResponses(enabled);
  };

  const handleTestVoice = async () => {
    setIsTestingVoice(true);
    setTestVoiceSuccess(false);
    setDiagnosticState(null);
    try {
      const voice = VoiceService.getInstance();
      const res = await voice.runDiagnosticTest((update) => setDiagnosticState(update));
      if (res.stage === 'playback_completed') setTestVoiceSuccess(true);
    } catch (err) {
      console.warn('Voice test failed:', err);
    } finally {
      setIsTestingVoice(false);
    }
  };

  const handleOpenInSystemPlayer = async () => {
    if (!diagnosticState?.lastAudioBase64) return;
    setIsOpeningPlayer(true);
    try {
      await VoiceService.getInstance().openInSystemPlayer(diagnosticState.lastAudioBase64);
    } finally {
      setIsOpeningPlayer(false);
    }
  };

  const handleRefreshApps = async () => {
    setIsRefreshingApps(true);
    try {
      const apps = await DesktopAppService.getInstance().getApplications(true);
      setDiscoveredApps(apps);
    } finally {
      setIsRefreshingApps(false);
    }
  };

  const handleLaunchApp = async (appId: string, name: string) => {
    setAppOpMsg(`Launching ${name}...`);
    try {
      const res = await DesktopAppService.getInstance().launch({ appId });
      if (res.status === 'LAUNCHED') setAppOpMsg(`✓ Launch request delivered for ${name}`);
      else setAppOpMsg(`Launch failed: ${res.error || res.message}`);
    } catch (err: any) {
      setAppOpMsg(`Error: ${err?.message || err}`);
    }
    setTimeout(() => setAppOpMsg(null), 3000);
  };

  const handleCloseApp = async (appId: string, name: string) => {
    setAppOpMsg(`Closing ${name}...`);
    try {
      const res = await DesktopAppService.getInstance().close({ appId });
      if (res.status === 'CLOSED') setAppOpMsg(`✓ ${name} closed successfully`);
      else if (res.status === 'CLOSE_REQUESTED') setAppOpMsg(`ℹ Close request delivered to ${name}`);
      else setAppOpMsg(`Close failed: ${res.error || res.message}`);
    } catch (err: any) {
      setAppOpMsg(`Error: ${err?.message || err}`);
    }
    setTimeout(() => setAppOpMsg(null), 3000);
  };

  const currentModelDetails = availableModels.find((m) => m.name === selectedModel);

  const formatBytes = (bytes?: number) => {
    if (!bytes) return 'N/A';
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  };

  return (
    <div className="settings-view-shell">
      {/* Settings Navigation Tabs */}
      <div className="settings-tabs-bar">
        <button
          className={`settings-tab-btn ${activeTab === 'appearance' ? 'active' : ''}`}
          onClick={() => setActiveTab('appearance')}
        >
          <Palette size={14} /> Appearance & Themes
        </button>
        <button
          className={`settings-tab-btn ${activeTab === 'ai' ? 'active' : ''}`}
          onClick={() => setActiveTab('ai')}
        >
          <Cpu size={14} /> AI Model & Prompt
        </button>
        <button
          className={`settings-tab-btn ${activeTab === 'voice' ? 'active' : ''}`}
          onClick={() => setActiveTab('voice')}
        >
          <Volume2 size={14} /> Voice & Audio
        </button>
        <button
          className={`settings-tab-btn ${activeTab === 'applications' ? 'active' : ''}`}
          onClick={() => setActiveTab('applications')}
        >
          <AppWindow size={14} /> Windows Applications
        </button>
      </div>

      <div className="settings-tab-content">
        {/* Appearance Tab */}
        {activeTab === 'appearance' && (
          <div className="tab-pane">
            <div className="settings-card">
              <h3 className="pane-section-title">
                <Palette size={14} className="text-accent" /> THEME SELECTION
              </h3>
              <p className="pane-section-desc">
                Select your preferred visual atmosphere. All themes feature glassmorphic HUD styling with responsive luminescence.
              </p>
              <div className="themes-grid">
                {themes.map((t) => (
                  <div
                    key={t.id}
                    className={`theme-card ${themeId === t.id ? 'active' : ''}`}
                    onClick={() => setTheme(t.id)}
                  >
                    <div
                      className="theme-color-preview"
                      style={{ background: t.previewGradient }}
                    />
                    <div className="theme-info">
                      <div className="theme-header-row">
                        <span className="theme-name">{t.name}</span>
                        {themeId === t.id && <span className="theme-active-tag">ACTIVE</span>}
                      </div>
                      <p className="theme-desc">{t.description}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="settings-card">
              <h3 className="pane-section-title">
                <MousePointer size={14} className="text-accent" /> CURSOR REACTIVITY MODE
              </h3>
              <p className="pane-section-desc">
                Controls how the central holographic NOVA 3D Orb moves in response to your mouse pointer.
              </p>
              <div className="cursor-modes-grid">
                {[
                  {
                    id: 'reactive',
                    title: 'Cursor Reactive',
                    desc: 'Smooth 3D parallax tilt of core and orbital rings toward the cursor.',
                  },
                  {
                    id: 'magnetic',
                    title: 'Magnetic Follow',
                    desc: 'Dynamic gravitational attraction drifting the orb toward the cursor.',
                  },
                  {
                    id: 'off',
                    title: 'Off',
                    desc: 'Centered static gyroscopic rotation without pointer parallax.',
                  },
                ].map((mode) => (
                  <div
                    key={mode.id}
                    className={`cursor-mode-card ${cursorMode === mode.id ? 'active' : ''}`}
                    onClick={() => setCursorMode(mode.id as any)}
                  >
                    <span className="cursor-title">{mode.title}</span>
                    <p className="cursor-desc">{mode.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* AI Inference Tab */}
        {activeTab === 'ai' && (
          <div className="tab-pane">
            <div className="settings-card">
              <h3 className="pane-section-title">
                <Cpu size={14} className="text-accent" /> INFERENCE ENGINE & MODEL MANAGER
              </h3>
              <p className="pane-section-desc">
                Switch between local private inference runtimes (Ollama daemon vs local OpenAI-compatible endpoints like vLLM, llama.cpp, LM Studio).
              </p>

              {/* Provider Selection Cards */}
              <div className="provider-cards-grid">
                {[
                  {
                    id: 'ollama',
                    name: 'Ollama Native (Local LLM)',
                    desc: 'Default private local inference via native Ollama daemon.',
                  },
                  {
                    id: 'local_openai',
                    name: 'Local OpenAI-Compatible Server',
                    desc: 'Local SSE inference via llama.cpp, vLLM, or LM Studio.',
                  },
                ].map((prov) => {
                  const isActive = activeProvider === prov.id;
                  const isAvailable =
                    prov.id === activeProvider
                      ? (providerHealth?.ok ?? (backendStatus === 'CONNECTED'))
                      : (providersList.find((p) => p.id === prov.id)?.isAvailable ?? false);

                  return (
                    <div
                      key={prov.id}
                      className={`provider-card ${isActive ? 'active' : ''}`}
                      onClick={() => handleSwitchProvider(prov.id)}
                    >
                      <div className="provider-card-header">
                        <span className="provider-title">{prov.name}</span>
                        <span
                          className={`provider-status-badge ${
                            isAvailable ? 'connected' : 'disconnected'
                          }`}
                        >
                          {isAvailable ? 'CONNECTED' : 'DISCONNECTED'}
                        </span>
                      </div>
                      <p className="provider-desc">{prov.desc}</p>
                    </div>
                  );
                })}
              </div>

              <div className="setting-field">
                <label>API Endpoint (Local Loopback Only)</label>
                <input
                  type="text"
                  className="cyber-field"
                  value={endpointInput}
                  onChange={(e) => setEndpointInput(e.target.value)}
                  placeholder={
                    activeProvider === 'ollama'
                      ? 'http://127.0.0.1:11434'
                      : 'http://127.0.0.1:8000/v1'
                  }
                />
                {endpointError && <div className="error-text">{endpointError}</div>}
              </div>

              <div className="setting-field">
                <div className="label-with-action">
                  <label>Installed Local Model ({activeProvider})</label>
                  <button className="scan-btn" onClick={() => onRefreshModels()}>
                    <RotateCcw size={10} /> Scan Models
                  </button>
                </div>
                <select
                  className="cyber-select"
                  value={selectedModel}
                  onChange={(e) => onSelectModel(e.target.value)}
                >
                  {availableModels.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name} ({m.details?.parameter_size || '4.2B'}, {formatBytes(m.size)})
                    </option>
                  ))}
                </select>
              </div>

              {currentModelDetails && (
                <div className="model-quick-meta">
                  <span>Disk: {formatBytes(currentModelDetails.size)}</span>
                  <span>Quant: {currentModelDetails.details?.quantization_level || 'Q4_K_M'}</span>
                  <span>Version: v{ollamaVersion || '0.40.13'}</span>
                </div>
              )}

              <div className="toggle-row" style={{ marginTop: '14px' }}>
                <div>
                  <span className="toggle-label">Enable Orchestration</span>
                  <p className="toggle-desc">
                    Route eligible screen, desktop-context, research, and multi-step requests through MasterOrchestrator (disabled by default).
                  </p>
                  {orchestratorToggleError && <div className="error-text">{orchestratorToggleError}</div>}
                </div>
                <input
                  type="checkbox"
                  aria-label="Enable Orchestration"
                  checked={orchestratorEnabled}
                  disabled={isTogglingOrchestrator}
                  onChange={(e) => handleToggleOrchestration(e.target.checked)}
                  className="checkbox-custom"
                />
              </div>

              <div className="setting-field" style={{ marginTop: '12px' }}>
                <div className="label-with-action">
                  <label>System Personality Prompt</label>
                  <button className="scan-btn" onClick={handleRestorePrompt}>
                    <RotateCcw size={10} /> Restore Default
                  </button>
                </div>
                <textarea
                  className="cyber-textarea font-mono"
                  rows={5}
                  value={systemPromptInput}
                  onChange={(e) => setSystemPromptInput(e.target.value)}
                />
              </div>

              <div className="pane-actions" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  className="save-action-btn"
                  onClick={handleSaveAISettings}
                  disabled={isSavingAI}
                >
                  {aiSaveSuccess ? <><Check size={13} /> Saved</> : isSavingAI ? 'Saving...' : 'Save AI Configuration'}
                </button>
                <button
                  type="button"
                  className="scan-btn"
                  disabled={isCheckingReadiness}
                  onClick={async () => {
                    if (!window.electronAPI?.modelCheckReadiness) return;
                    setIsCheckingReadiness(true);
                    try {
                      const rep = await window.electronAPI.modelCheckReadiness();
                      setReadinessReport(rep);
                      await onRefreshConnection();
                      await onRefreshModels();
                    } finally {
                      setIsCheckingReadiness(false);
                    }
                  }}
                >
                  <RefreshCw size={12} className={isCheckingReadiness ? 'spinning' : ''} /> Recheck Ollama &amp; Models
                </button>
                {onReopenOnboarding && (
                  <button
                    type="button"
                    className="scan-btn"
                    onClick={onReopenOnboarding}
                  >
                    <Sparkles size={12} /> Reopen Setup Wizard
                  </button>
                )}
              </div>

              {readinessReport && (
                <div className="setting-field" style={{ marginTop: '14px' }}>
                  <label>Ollama Environment &amp; Required Models Readiness</label>
                  <div className="voice-status-summary" style={{ marginBottom: '8px' }}>
                    <div>Service: {readinessReport.reachable ? `Online (v${readinessReport.ollamaVersion || 'Unknown'})` : readinessReport.installState === 'service_not_running' ? 'Installed (Not Running)' : 'Not Responding'}</div>
                    <div>Readiness: {readinessReport.fullyReady ? 'Fully Ready' : readinessReport.chatReady ? 'Chat Ready (Vision Model Missing)' : 'Setup Needed'}</div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {readinessReport.requiredModels.map((m) => (
                      <div key={m.name} className="app-list-row" style={{ padding: '6px 10px' }}>
                        <div className="app-info-left">
                          <span className="app-name">{m.name}</span>
                          <span className="app-type">
                            ({m.role} — {m.installed ? 'Installed' : `Missing: ${m.pullCommand}`})
                          </span>
                        </div>
                        {!m.installed && (
                          <button
                            type="button"
                            className="scan-btn"
                            onClick={() => {
                              navigator.clipboard?.writeText(m.pullCommand);
                              setCopiedPullCmd(m.name);
                              setTimeout(() => setCopiedPullCmd(null), 2000);
                            }}
                          >
                            <Copy size={10} /> {copiedPullCmd === m.name ? 'Copied' : 'Copy Pull'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Voice Tab */}
        {activeTab === 'voice' && (
          <div className="tab-pane">
            <div className="settings-card">
              <h3 className="pane-section-title">
                <Volume2 size={14} className="text-accent" /> VOICE PIPELINE & SYNTHESIS
              </h3>
              <div className="toggle-row">
                <div>
                  <span className="toggle-label">Auto-Spoken Responses</span>
                  <p className="toggle-desc">Automatically read concise response summaries aloud via Piper TTS.</p>
                </div>
                <input
                  type="checkbox"
                  checked={autoSpoken}
                  onChange={(e) => handleToggleAutoSpoken(e.target.checked)}
                  className="checkbox-custom"
                />
              </div>

              <div className="voice-status-summary">
                <div>TTS Engine: {voiceStatus?.available ? 'Piper (en_US-lessac-medium)' : 'Offline'}</div>
                <div>STT Engine: {voiceStatus?.available ? 'faster-whisper (small INT8)' : 'Offline'}</div>
              </div>

              <div className="setting-field" style={{ marginTop: '12px' }}>
                <label>Speech-to-Text Language (faster-whisper)</label>
                <select
                  className="cyber-select"
                  value={sttLanguage}
                  onChange={(e) => {
                    const nextLang = e.target.value as 'en' | 'hi' | 'auto';
                    setSttLanguage(nextLang);
                    VoiceService.getInstance().setSttLanguage(nextLang);
                  }}
                >
                  <option value="en">English (en)</option>
                  <option value="hi">Hindi (hi)</option>
                  <option value="auto">Auto-detect (English / Hindi / Multilingual)</option>
                </select>
              </div>

              <div className="voice-test-cluster">
                <button
                  className="voice-test-btn"
                  onClick={handleTestVoice}
                  disabled={isTestingVoice}
                >
                  {isTestingVoice ? (
                    <><Loader2 size={13} className="spinning" /> Synthesizing audio...</>
                  ) : testVoiceSuccess ? (
                    <><Check size={13} /> Voice Output Verified</>
                  ) : (
                    <><Volume2 size={13} /> Run Voice Diagnostic</>
                  )}
                </button>

                <button
                  className="system-player-btn"
                  disabled={isSettingUpVoice}
                  onClick={async () => {
                    if (!window.electronAPI?.voiceSetupRuntime) return;
                    setIsSettingUpVoice(true);
                    setVoiceSetupMessage(null);
                    try {
                      const res = await window.electronAPI.voiceSetupRuntime();
                      setVoiceSetupMessage(res.message);
                      const freshStatus = await VoiceService.getInstance().getStatus();
                      setVoiceStatus(freshStatus);
                    } catch (err: any) {
                      setVoiceSetupMessage(err?.message || 'Voice setup failed.');
                    } finally {
                      setIsSettingUpVoice(false);
                    }
                  }}
                >
                  {isSettingUpVoice ? (
                    <><Loader2 size={12} className="spinning" /> Provisioning Voice Runtime...</>
                  ) : (
                    <><RotateCcw size={12} /> Setup / Verify Local Voice Runtime</>
                  )}
                </button>

                {diagnosticState?.lastAudioBase64 && (
                  <button
                    className="system-player-btn"
                    onClick={handleOpenInSystemPlayer}
                    disabled={isOpeningPlayer}
                  >
                    <ExternalLink size={12} /> Play in Windows Media Player
                  </button>
                )}
              </div>

              {voiceSetupMessage && (
                <div className="app-op-notice" style={{ marginTop: '8px' }}>
                  {voiceSetupMessage}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Applications Tab */}
        {activeTab === 'applications' && (
          <div className="tab-pane">
            <div className="settings-card">
              <div className="pane-header-with-btn">
                <div>
                  <h3 className="pane-section-title">
                    <AppWindow size={14} className="text-accent" /> INSTALLED WINDOWS APPLICATIONS
                  </h3>
                  <p className="pane-section-desc">
                    {discoveredApps.length} applications indexed from Start Menu & Desktop.
                  </p>
                </div>
                <button
                  className="scan-btn"
                  onClick={handleRefreshApps}
                  disabled={isRefreshingApps}
                >
                  <RotateCcw size={11} className={isRefreshingApps ? 'spinning' : ''} /> Rescan
                </button>
              </div>

              <input
                type="text"
                className="cyber-field"
                placeholder="Filter applications (e.g. Spotify, Chrome, Code)..."
                value={appSearch}
                onChange={(e) => setAppSearch(e.target.value)}
                style={{ marginBottom: '10px' }}
              />

              <div className="apps-scroll-list">
                {discoveredApps
                  .filter((a) => {
                    const q = appSearch.toLowerCase().trim();
                    if (!q) return true;
                    return (
                      a.displayName.toLowerCase().includes(q) ||
                      a.aliases.some((al) => al.toLowerCase().includes(q))
                    );
                  })
                  .slice(0, 50)
                  .map((app) => (
                    <div key={app.id} className="app-list-row">
                      <div className="app-info-left">
                        <span className="app-name">{app.displayName}</span>
                        <span className="app-type">({app.locationType})</span>
                      </div>
                      <div className="app-actions-right">
                        <button
                          className="app-ctrl-btn open"
                          onClick={() => handleLaunchApp(app.id, app.displayName)}
                        >
                          <ExternalLink size={10} /> Open
                        </button>
                        {Boolean(app.supportsGracefulClose) && (
                          <button
                            className="app-ctrl-btn close"
                            onClick={() => handleCloseApp(app.id, app.displayName)}
                          >
                            <XCircle size={10} /> Close
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>

              {appOpMsg && <div className="app-op-notice">{appOpMsg}</div>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

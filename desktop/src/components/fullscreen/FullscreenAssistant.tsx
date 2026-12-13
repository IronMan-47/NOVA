import React, { useState, useEffect, useMemo } from 'react';
import { NovaOrb3D, type OrbExtendedState } from '../orb/NovaOrb3D';
import { ChatInput } from '../chat/ChatInput';
import { FocusConversationView } from './FocusConversationView';
import { ConversationsView } from './ConversationsView';
import { IntegrationsView } from './IntegrationsView';
import { SystemHealthView } from './SystemHealthView';
import { PersonalContextView } from './PersonalContextView';
import { SettingsView } from './SettingsView';
import { Message, AssistantState } from '../../services/chat/types';
import type { OllamaStatus, OllamaModel } from '../../services/ollama/types';
import { PersonalContextService } from '../../services/personal/personalContextService';
import { useTheme } from '../../services/theme/useTheme';
import {
  MessageSquare,
  History,
  Layers,
  Activity,
  Settings,
  User,
  Minimize2,
  X,
  Cpu,
  Sparkles,
  Command,
} from 'lucide-react';
import './FullscreenAssistant.css';

interface FullscreenAssistantProps {
  messages: Message[];
  state: AssistantState;
  orbState?: OrbExtendedState;
  backendStatus: OllamaStatus;
  selectedModel: string;
  availableModels: OllamaModel[];
  ollamaVersion: string;
  onSendMessage: (
    content: string,
    options?: { captureId?: string; previewDataUrl?: string }
  ) => void;
  onStopGeneration: () => void;
  onSelectModel: (modelName: string) => void;
  onRefreshModels: () => Promise<void>;
  onRefreshConnection: () => Promise<void>;
  onCollapseCompact: () => void;
  onCollapseWidget: () => void;
  onClose: () => void;
  onReopenOnboarding?: () => void;
}

export type FullscreenNav =
  | 'chat'
  | 'conversations'
  | 'integrations'
  | 'context'
  | 'monitor'
  | 'settings';

export const FullscreenAssistant: React.FC<FullscreenAssistantProps> = ({
  messages,
  state,
  orbState,
  backendStatus,
  selectedModel,
  availableModels,
  ollamaVersion,
  onSendMessage,
  onStopGeneration,
  onSelectModel,
  onRefreshModels,
  onRefreshConnection,
  onCollapseCompact,
  onCollapseWidget,
  onClose,
  onReopenOnboarding,
}) => {
  const [activeNav, setActiveNav] = useState<FullscreenNav>('chat');
  const [profile, setProfile] = useState(PersonalContextService.getInstance().getProfile());
  const { theme, cursorMode } = useTheme();

  useEffect(() => {
    const unsub = PersonalContextService.getInstance().subscribe((p) => {
      setProfile(p);
    });
    return unsub;
  }, []);

  const rawProfileName = (profile.name || '').trim();
  const profileName = rawProfileName || 'Local User';

  // Deterministic greetings based on time of day / session
  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (!rawProfileName) {
      if (hour < 12) return 'Good morning.';
      if (hour < 17) return 'Ready when you are.';
      if (hour < 21) return 'Good evening.';
      return 'What are we working on tonight?';
    }
    if (hour < 12) return `Good morning, ${rawProfileName}.`;
    if (hour < 17) return `Back at it, ${rawProfileName}.`;
    if (hour < 21) return `Good evening, ${rawProfileName}.`;
    return `Hi ${rawProfileName}. What are we working on tonight?`;
  }, [rawProfileName]);

  const quickDirectives = [
    'Open Spotify',
    'Close Spotify',
    'Launch Visual Studio Code',
    'Check my system status',
    'Search my unread emails',
  ];

  const getStatusText = () => {
    if (state === 'thinking') return 'Processing Directive';
    if (state === 'responding') return 'Transmitting Stream';
    if (state === 'speaking') return 'Synthesizing Audio';
    if (state === 'listening') return 'Listening to Operator';

    switch (backendStatus) {
      case 'CONNECTING':
        return 'Connecting...';
      case 'CONNECTED':
        return 'Ready & Online';
      case 'DISCONNECTED':
        return 'Ollama Offline';
      case 'GENERATING':
        return 'Generating...';
      case 'ERROR':
        return 'Connection Error';
      case 'MODEL NOT AVAILABLE':
        return 'Model Missing';
      default:
        return 'Standby';
    }
  };

  const handleRefreshAll = async () => {
    await onRefreshConnection();
    await onRefreshModels();
  };

  // Determine if we should show the central hero orb (empty or initial welcome only)
  const isChatHome =
    messages.length <= 1 &&
    (!messages[0] || messages[0].role === 'assistant');

  return (
    <div className="fullscreen-assistant-shell">
      {/* Top Glassmorphic Header Bar */}
      <header className="fullscreen-header-bar drag-region">
        {/* Brand & Mark */}
        <div className="header-brand-cluster">
          <div className="header-mini-orb">
            <NovaOrb3D size="mini" state={orbState ?? state} interactive={false} />
          </div>
          <div className="header-titles">
            <span className="brand-wordmark">NOVA</span>
            <span className="brand-subtitle">Neural Orchestration and Virtual Assistant</span>
          </div>
        </div>

        {/* Center Indicators */}
        <div className="header-status-center no-drag">
          <div className="status-badge-capsule">
            <span
              className={`status-jewel-dot ${state} status-${backendStatus
                .toLowerCase()
                .replace(/\s+/g, '-')}`}
            />
            <span className="status-caption">{getStatusText()}</span>
          </div>
          <div className="engine-badge-capsule">
            <Cpu size={12} className="text-accent" />
            <span className="engine-name">{selectedModel || 'No Model Selected'}</span>
          </div>
        </div>

        {/* Window Controls */}
        <div className="header-window-actions no-drag">
          <button
            className="header-ctrl-btn"
            onClick={onCollapseCompact}
            title="Compact HUD Mode (Esc)"
          >
            <Minimize2 size={13} />
            <span>Compact</span>
          </button>
          <button
            className="header-ctrl-btn close-action"
            onClick={onCollapseWidget}
            title="Collapse to Desktop Orb"
          >
            <X size={14} />
          </button>
        </div>
      </header>

      {/* Main Two-Column Layout */}
      <div className="fullscreen-main-content">
        {/* Left Minimal Navigation Rail */}
        <aside className="assistant-nav-rail no-drag">
          <div className="nav-items-group">
            <button
              className={`nav-rail-btn ${activeNav === 'chat' ? 'active' : ''}`}
              onClick={() => setActiveNav('chat')}
              title="Assistant Conversation"
            >
              <MessageSquare size={18} strokeWidth={1.8} />
              <span>Assistant</span>
            </button>
            <button
              className={`nav-rail-btn ${activeNav === 'conversations' ? 'active' : ''}`}
              onClick={() => setActiveNav('conversations')}
              title="Conversation Archive"
            >
              <History size={18} strokeWidth={1.8} />
              <span>Sessions</span>
            </button>
            <button
              className={`nav-rail-btn ${activeNav === 'context' ? 'active' : ''}`}
              onClick={() => setActiveNav('context')}
              title="Personal Context Profile"
            >
              <User size={18} strokeWidth={1.8} />
              <span>Profile</span>
            </button>
            <button
              className={`nav-rail-btn ${activeNav === 'integrations' ? 'active' : ''}`}
              onClick={() => setActiveNav('integrations')}
              title="Model Context Protocol (MCP) Integrations"
            >
              <Layers size={18} strokeWidth={1.8} />
              <span>Integrations</span>
            </button>
            <button
              className={`nav-rail-btn ${activeNav === 'monitor' ? 'active' : ''}`}
              onClick={() => setActiveNav('monitor')}
              title="System Diagnostics & Health"
            >
              <Activity size={18} strokeWidth={1.8} />
              <span>Diagnostics</span>
            </button>
            <button
              className={`nav-rail-btn ${activeNav === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveNav('settings')}
              title="Assistant Settings & Themes"
            >
              <Settings size={18} strokeWidth={1.8} />
              <span>Settings</span>
            </button>
          </div>

          {/* Bottom user badge */}
          <div className="rail-user-badge" onClick={() => setActiveNav('context')}>
            <span className="user-initial">{profileName[0]}</span>
            <div className="user-text-meta">
              <span className="user-display-name">{profileName}</span>
              <span className="user-status-text">
                {profile.personalizationEnabled ? 'Personalized' : 'Generic'}
              </span>
            </div>
          </div>
        </aside>

        {/* Main Work Area */}
        <main className="assistant-workspace-area">
          {activeNav === 'chat' && (
            <div className="chat-workspace-shell">
              {isChatHome ? (
                /* Central Holographic NOVA 3D Orb Home View */
                <div className="chat-home-hero">
                  <div className="hero-orb-wrap">
                    <NovaOrb3D
                      size="large"
                      fillContainer
                      state={orbState ?? state}
                      cursorMode={cursorMode}
                      interactive={false}
                    />
                  </div>

                  <div className="hero-greeting-block">
                    <h1 className="hero-greeting-text">{greeting}</h1>
                    <p className="hero-subgreeting-text">
                      NOVA (Neural Orchestration and Virtual Assistant) is on standby. How may I assist your engineering workflow?
                    </p>
                  </div>

                  {/* Quick Directive Pills */}
                  <div className="hero-directives-grid">
                    {quickDirectives.map((prompt, idx) => (
                      <button
                        key={idx}
                        className="directive-pill-btn"
                        onClick={() => onSendMessage(prompt)}
                      >
                        <Sparkles size={11} className="text-accent" />
                        <span>{prompt}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                /* Active Conversation Stream with Focus Mode */
                <div className="chat-stream-scroll">
                  <FocusConversationView
                    messages={messages}
                    state={state}
                    onRetryVisionCapture={onSendMessage}
                  />
                </div>
              )}

              {/* Bottom Anchored Composer */}
              <div className="chat-composer-dock">
                <ChatInput
                  onSendMessage={onSendMessage}
                  onStopGeneration={onStopGeneration}
                  state={state}
                  placeholder={`Send directive to NOVA (${selectedModel})...`}
                  quickPrompts={isChatHome ? undefined : quickDirectives}
                />
              </div>
            </div>
          )}

          {activeNav === 'conversations' && (
            <ConversationsView onSelectConversation={() => setActiveNav('chat')} />
          )}

          {activeNav === 'context' && (
            <PersonalContextView onReopenOnboarding={onReopenOnboarding} />
          )}

          {activeNav === 'integrations' && <IntegrationsView />}

          {activeNav === 'monitor' && (
            <SystemHealthView
              backendStatus={backendStatus}
              selectedModel={selectedModel}
              availableModels={availableModels}
              ollamaVersion={ollamaVersion}
              onRefreshAll={handleRefreshAll}
            />
          )}

          {activeNav === 'settings' && (
            <SettingsView
              backendStatus={backendStatus}
              selectedModel={selectedModel}
              availableModels={availableModels}
              ollamaVersion={ollamaVersion}
              onSelectModel={onSelectModel}
              onRefreshModels={onRefreshModels}
              onRefreshConnection={onRefreshConnection}
              onReopenOnboarding={onReopenOnboarding}
            />
          )}
        </main>
      </div>
    </div>
  );
};

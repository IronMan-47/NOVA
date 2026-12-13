import React from 'react';
import { NovaOrb3D, type OrbExtendedState } from '../orb/NovaOrb3D';
import { ChatHistory } from '../chat/ChatHistory';
import { ChatInput } from '../chat/ChatInput';
import { Message, AssistantState } from '../../services/chat/types';
import type { OllamaStatus } from '../../services/ollama/types';
import { useTheme } from '../../services/theme/useTheme';
import { Minus, Maximize2, X, Cpu, Palette } from 'lucide-react';
import './CompactAssistant.css';

interface CompactAssistantProps {
  messages: Message[];
  state: AssistantState;
  orbState?: OrbExtendedState;
  backendStatus: OllamaStatus;
  selectedModel: string;
  onSendMessage: (
    content: string,
    options?: { captureId?: string; previewDataUrl?: string }
  ) => void;
  onStopGeneration: () => void;
  onMinimize: () => void;
  onExpandFullscreen: () => void;
  onClose: () => void;
}

export const CompactAssistant: React.FC<CompactAssistantProps> = ({
  messages,
  state,
  orbState,
  backendStatus,
  selectedModel,
  onSendMessage,
  onStopGeneration,
  onMinimize,
  onExpandFullscreen,
  onClose,
}) => {
  const { themeId, themes, setTheme } = useTheme();

  const getStatusLabel = () => {
    if (state === 'thinking') return 'Processing...';
    if (state === 'responding') return 'Streaming...';
    if (state === 'speaking') return 'Speaking...';
    if (state === 'listening') return 'Listening...';

    switch (backendStatus) {
      case 'CONNECTING':
        return 'Connecting...';
      case 'CONNECTED':
        return 'Ready • Online';
      case 'DISCONNECTED':
        return 'Disconnected';
      case 'GENERATING':
        return 'Generating...';
      case 'ERROR':
        return 'Connection Error';
      case 'MODEL NOT AVAILABLE':
        return 'Model Missing';
      default:
        return 'Ready';
    }
  };

  const cycleTheme = () => {
    const currentIndex = themes.findIndex((t) => t.id === themeId);
    const nextIndex = (currentIndex + 1) % themes.length;
    setTheme(themes[nextIndex].id);
  };

  const quickPrompts = [
    'Open Spotify',
    'Launch Visual Studio Code',
    'Check my system status',
  ];

  return (
    <div className="compact-assistant-shell">
      {/* Top Glassmorphic HUD Bar */}
      <div className="compact-top-bar drag-region">
        <div className="bar-identity-left">
          <div className="compact-orb-embed">
            <NovaOrb3D size="mini" state={orbState ?? state} interactive={false} />
          </div>
          <div className="identity-text-cluster">
            <div className="name-model-row">
              <span className="assistant-app-name">NOVA</span>
              <span className="active-model-tag" title={`Active Model: ${selectedModel}`}>
                <Cpu size={10} className="tag-icon" />
                {selectedModel}
              </span>
            </div>
            <div className="assistant-status-row">
              <span
                className={`status-indicator-dot ${state} status-${backendStatus
                  .toLowerCase()
                  .replace(/\s+/g, '-')}`}
              />
              <span className="status-label-text">{getStatusLabel()}</span>
            </div>
          </div>
        </div>

        {/* Window Controls */}
        <div className="bar-controls-right no-drag">
          <button
            className="window-action-btn theme-toggle-btn"
            onClick={cycleTheme}
            title={`Current Theme: ${themes.find((t) => t.id === themeId)?.name}. Click to switch.`}
          >
            <Palette size={13} />
          </button>
          <button
            className="window-action-btn"
            onClick={onMinimize}
            title="Collapse to Desktop Orb"
          >
            <Minus size={14} />
          </button>
          <button
            className="window-action-btn"
            onClick={onExpandFullscreen}
            title="Expand to Fullscreen (Esc)"
          >
            <Maximize2 size={13} />
          </button>
          <button
            className="window-action-btn close-btn"
            onClick={onClose}
            title="Close Assistant"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Chat Conversation Stream with Acrylic Blur */}
      <div className="compact-conversation-area">
        <ChatHistory messages={messages} onRetryVisionCapture={onSendMessage} />
      </div>

      {/* Floating Bottom Prompt Composer */}
      <div className="compact-composer-area">
        <ChatInput
          onSendMessage={onSendMessage}
          onStopGeneration={onStopGeneration}
          state={state}
          quickPrompts={quickPrompts}
          placeholder="Ask NOVA..."
        />
      </div>
    </div>
  );
};

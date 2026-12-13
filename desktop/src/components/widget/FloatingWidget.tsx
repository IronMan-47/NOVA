import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Maximize2,
  Move,
  MessageSquare,
  Minimize2,
  Send,
  Mic,
  MicOff,
  Square,
  ChevronDown,
} from 'lucide-react';
import {
  NovaOrb3D,
  getNovaOrbStateLabel,
  type OrbExtendedState,
} from '../orb/NovaOrb3D';
import type { AssistantState } from '../../services/chat/types';
import type { OllamaStatus } from '../../services/ollama/types';
import type { VoiceRecordingState } from '../../types/voice';
import { VoiceService } from '../../services/voice/voiceService';
import './FloatingWidget.css';

interface FloatingWidgetProps {
  state: OrbExtendedState;
  assistantState?: AssistantState;
  backendStatus?: OllamaStatus;
  selectedModel?: string;
  onSendMessage?: (content: string) => void;
  onStopGeneration?: () => void;
  onExpand: () => void;
  onExpandFullscreen?: () => void;
}

const COMPACT_WIDGET_WIDTH = 176;
const COMPACT_WIDGET_HEIGHT = 188;
const EXPANDED_WIDGET_WIDTH = 336;
const EXPANDED_WIDGET_HEIGHT = 198;

const CORNERS = ['bottom-right', 'bottom-left', 'top-left', 'top-right'] as const;

export const FloatingWidget: React.FC<FloatingWidgetProps> = ({
  state,
  assistantState = 'idle',
  backendStatus,
  selectedModel,
  onSendMessage,
  onStopGeneration,
  onExpand,
  onExpandFullscreen,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [cornerIdx, setCornerIdx] = useState(0);
  const [quickPrompt, setQuickPrompt] = useState('');
  const [recordingState, setRecordingState] = useState<VoiceRecordingState>('idle');
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);

  const isDraggingRef = useRef(false);
  const dragStartScreenRef = useRef({ x: 0, y: 0 });
  const dragStartWinRef = useRef({ x: 0, y: 0 });
  const dragMovedRef = useRef(false);
  const quickInputRef = useRef<HTMLInputElement | null>(null);

  const activeOrbState: OrbExtendedState =
    recordingState === 'listening'
      ? 'listening'
      : recordingState === 'transcribing'
      ? 'transcribing'
      : state;

  const isBusy =
    assistantState !== 'idle' &&
    assistantState !== 'listening' &&
    assistantState !== 'transcribing' &&
    assistantState !== 'speaking';

  const statusLabel =
    recordingState === 'listening'
      ? 'Listening...'
      : recordingState === 'transcribing'
      ? 'Transcribing...'
      : getNovaOrbStateLabel(activeOrbState);

  useEffect(() => {
    const voice = VoiceService.getInstance();
    const unsub = voice.onRecordingStateChange((next) => {
      setRecordingState(next);
      if (next === 'listening') {
        setVoiceFeedback('Listening locally... click mic to stop');
      } else if (next === 'transcribing') {
        setVoiceFeedback('Transcribing with faster-whisper...');
      } else if (next === 'permission_denied') {
        setVoiceFeedback(voice.getLastRecordingError() || 'Microphone permission denied.');
      } else if (next === 'error') {
        setVoiceFeedback(voice.getLastRecordingError() || 'Voice transcription unavailable.');
      } else if (next === 'cancelled') {
        setVoiceFeedback(null);
      } else if (next === 'transcript_ready') {
        setVoiceFeedback(null);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!window.electronAPI?.setWidgetSize) return;
    if (isExpanded) {
      window.electronAPI.setWidgetSize({
        width: EXPANDED_WIDGET_WIDTH,
        height: EXPANDED_WIDGET_HEIGHT,
      });
      setTimeout(() => quickInputRef.current?.focus(), 80);
    } else {
      window.electronAPI.setWidgetSize({
        width: COMPACT_WIDGET_WIDTH,
        height: COMPACT_WIDGET_HEIGHT,
      });
    }
  }, [isExpanded]);

  // Restore compact size & transparent forwarding if widget unmounts
  useEffect(() => {
    return () => {
      window.electronAPI?.setWidgetSize?.({
        width: COMPACT_WIDGET_WIDTH,
        height: COMPACT_WIDGET_HEIGHT,
      });
      window.electronAPI?.setIgnoreMouseEvents?.(false);
    };
  }, []);

  const handleMouseEnter = () => {
    setIsHovered(true);
    window.electronAPI?.setIgnoreMouseEvents?.(false);
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
    if (!isDraggingRef.current && !isExpanded) {
      window.electronAPI?.setIgnoreMouseEvents?.(true, true);
    }
  };

  const startDrag = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-no-drag="true"]') || target.closest('input') || target.closest('button.widget-action-btn')) {
      return;
    }

    isDraggingRef.current = true;
    dragMovedRef.current = false;
    dragStartScreenRef.current = { x: e.screenX, y: e.screenY };
    dragStartWinRef.current = {
      x: window.screenX ?? 0,
      y: window.screenY ?? 0,
    };

    window.electronAPI?.setIgnoreMouseEvents?.(false);
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDraggingRef.current) return;

      const dx = e.screenX - dragStartScreenRef.current.x;
      const dy = e.screenY - dragStartScreenRef.current.y;

      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        dragMovedRef.current = true;
      }

      if (dragMovedRef.current && window.electronAPI?.setWindowPosition) {
        window.electronAPI.setWindowPosition(
          dragStartWinRef.current.x + dx,
          dragStartWinRef.current.y + dy
        );
      }
    };

    const handleMouseUp = () => {
      if (!isDraggingRef.current) return;
      isDraggingRef.current = false;

      if (!isHovered && !isExpanded) {
        window.electronAPI?.setIgnoreMouseEvents?.(true, true);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isHovered, isExpanded]);

  const handleSnapCorner = (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextIdx = (cornerIdx + 1) % CORNERS.length;
    setCornerIdx(nextIdx);
    window.electronAPI?.snapWidgetCorner?.(CORNERS[nextIdx]);
  };

  const handleCompactOrbClick = () => {
    if (dragMovedRef.current) return;
    setIsExpanded(true);
  };

  const handleCollapseWidget = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsExpanded(false);
  };

  const handleQuickSend = () => {
    const trimmed = quickPrompt.trim();
    if (!trimmed || isBusy || !onSendMessage) return;
    onSendMessage(trimmed);
    setQuickPrompt('');
    onExpand();
  };

  const handleMicToggle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const voice = VoiceService.getInstance();
    if (recordingState === 'listening') {
      try {
        const transcript = await voice.stopRecording();
        if (transcript && transcript.trim()) {
          setQuickPrompt((prev) =>
            prev ? `${prev.trim()} ${transcript.trim()}` : transcript.trim()
          );
          quickInputRef.current?.focus();
        } else {
          setVoiceFeedback('No clear speech detected.');
          setTimeout(() => setVoiceFeedback(null), 2500);
        }
      } catch (err: any) {
        setVoiceFeedback(err?.message || 'Speech transcription failed.');
      }
    } else if (recordingState !== 'transcribing') {
      try {
        setVoiceFeedback(null);
        await voice.startRecording();
      } catch (err: any) {
        setVoiceFeedback(err?.message || 'Microphone access unavailable.');
      }
    }
  };

  const backendBadgeClass =
    backendStatus === 'CONNECTED'
      ? 'status-connected'
      : backendStatus === 'DISCONNECTED' || backendStatus === 'ERROR'
      ? 'status-offline'
      : 'status-standby';

  const backendStatusText =
    backendStatus === 'CONNECTED'
      ? selectedModel || 'Online'
      : backendStatus === 'CONNECTING'
      ? 'Connecting...'
      : backendStatus === 'DISCONNECTED' || backendStatus === 'ERROR'
      ? 'Ollama Offline'
      : selectedModel || 'Standby';

  return (
    <div
      className={`floating-widget-wrapper ${isExpanded ? 'mode-expanded' : 'mode-compact'}`}
      data-widget-mode={isExpanded ? 'expanded' : 'compact'}
    >
      {!isExpanded ? (
        /* Compact Mode: Organic circular floating companion anchored by nova-orb.glb */
        <div
          className={`floating-orb-companion ${isHovered ? 'hovered' : ''}`}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          onMouseDown={startDrag}
          title="Drag to move • Click to open NOVA companion bar"
        >
          <div className="floating-orb-ambient-ring" />

          <button
            type="button"
            className="floating-orb-trigger"
            onClick={handleCompactOrbClick}
            aria-label="Open expanded NOVA floating assistant"
          >
            <NovaOrb3D size={118} state={activeOrbState} interactive={false} />
          </button>

          {/* Subtle curved quick actions visible on hover without rectangular borders */}
          <div className={`floating-orb-hover-arc ${isHovered ? 'visible' : ''}`}>
            <button
              type="button"
              className="floating-arc-btn widget-action-btn"
              data-no-drag="true"
              onClick={handleSnapCorner}
              title={`Dock corner (${CORNERS[cornerIdx]})`}
              aria-label="Dock widget to next screen corner"
            >
              <Move size={11} />
            </button>
            <button
              type="button"
              className="floating-arc-btn widget-action-btn"
              data-no-drag="true"
              onClick={(e) => {
                e.stopPropagation();
                onExpand();
              }}
              title="Open Compact Chat"
              aria-label="Open Compact Chat"
            >
              <MessageSquare size={11} />
            </button>
            {onExpandFullscreen && (
              <button
                type="button"
                className="floating-arc-btn widget-action-btn"
                data-no-drag="true"
                onClick={(e) => {
                  e.stopPropagation();
                  onExpandFullscreen();
                }}
                title="Open Full NOVA Workspace"
                aria-label="Open Full NOVA Workspace"
              >
                <Maximize2 size={11} />
              </button>
            )}
          </div>

          <div className={`floating-orb-status-pill ${activeOrbState !== 'idle' ? 'active' : ''}`}>
            <span className={`floating-status-dot ${activeOrbState}`} />
            <span className="floating-status-label">{statusLabel}</span>
          </div>
        </div>
      ) : (
        /* Expanded Mode: Balanced rounded floating HUD companion bar */
        <div
          className="floating-expanded-panel"
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          onMouseDown={startDrag}
        >
          <div className="expanded-orb-column">
            <div className="expanded-orb-halo">
              <NovaOrb3D
                size={84}
                state={activeOrbState}
                interactive
                onClick={() => (onExpandFullscreen ? onExpandFullscreen() : onExpand())}
              />
            </div>
            <span className={`expanded-orb-state-tag ${activeOrbState}`}>
              {statusLabel}
            </span>
          </div>

          <div className="expanded-hud-column">
            <div className="expanded-header-row">
              <div className="expanded-identity">
                <span className="expanded-wordmark">NOVA</span>
                <span className={`expanded-backend-chip ${backendBadgeClass}`}>
                  {backendStatusText}
                </span>
              </div>

              <div className="expanded-ctrl-group" data-no-drag="true">
                <button
                  type="button"
                  className="expanded-icon-btn widget-action-btn"
                  onClick={handleSnapCorner}
                  title={`Dock corner (${CORNERS[cornerIdx]})`}
                  aria-label="Dock widget to next corner"
                >
                  <Move size={12} />
                </button>
                <button
                  type="button"
                  className="expanded-icon-btn widget-action-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onExpand();
                  }}
                  title="Compact Chat Window"
                  aria-label="Open Compact Chat Window"
                >
                  <MessageSquare size={12} />
                </button>
                {onExpandFullscreen && (
                  <button
                    type="button"
                    className="expanded-icon-btn widget-action-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onExpandFullscreen();
                    }}
                    title="Full NOVA Workspace"
                    aria-label="Open Full NOVA Workspace"
                  >
                    <Maximize2 size={12} />
                  </button>
                )}
                <button
                  type="button"
                  className="expanded-icon-btn widget-action-btn"
                  onClick={handleCollapseWidget}
                  title="Collapse to Circular Orb"
                  aria-label="Collapse to Circular Orb"
                >
                  <ChevronDown size={13} />
                </button>
              </div>
            </div>

            <p className="expanded-caption">
              {voiceFeedback ||
                'Neural Orchestration and Virtual Assistant ready. Drag bar to reposition.'}
            </p>

            <div className="expanded-quick-bar" data-no-drag="true">
              <input
                ref={quickInputRef}
                type="text"
                className="expanded-quick-input"
                value={quickPrompt}
                onChange={(e) => setQuickPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleQuickSend();
                  }
                }}
                placeholder="Ask NOVA or tap mic..."
                disabled={isBusy}
                aria-label="Quick directive input"
              />

              <button
                type="button"
                className={`expanded-quick-btn widget-action-btn ${
                  recordingState === 'listening' ? 'recording' : ''
                }`}
                onClick={handleMicToggle}
                disabled={recordingState === 'transcribing'}
                title={
                  recordingState === 'listening'
                    ? 'Stop & transcribe speech'
                    : 'Local voice dictation (faster-whisper)'
                }
                aria-label="Toggle local voice dictation"
              >
                {recordingState === 'listening' ? <MicOff size={13} /> : <Mic size={13} />}
              </button>

              {isBusy && onStopGeneration ? (
                <button
                  type="button"
                  className="expanded-quick-btn stop widget-action-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStopGeneration();
                  }}
                  title="Stop generation"
                  aria-label="Stop generation"
                >
                  <Square size={12} />
                </button>
              ) : (
                <button
                  type="button"
                  className="expanded-quick-btn send widget-action-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleQuickSend();
                  }}
                  disabled={!quickPrompt.trim() || !onSendMessage}
                  title="Send directive to NOVA"
                  aria-label="Send directive to NOVA"
                >
                  <Send size={12} />
                </button>
              )}
            </div>

            <div className="expanded-footer-links" data-no-drag="true">
              <button
                type="button"
                className="expanded-text-btn widget-action-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onExpand();
                }}
              >
                <MessageSquare size={11} />
                <span>Open Chat</span>
              </button>
              <button
                type="button"
                className="expanded-text-btn widget-action-btn"
                onClick={handleCollapseWidget}
              >
                <Minimize2 size={11} />
                <span>Compact Orb</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

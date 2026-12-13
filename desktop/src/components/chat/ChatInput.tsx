import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Sparkles,
  Mic,
  MicOff,
  CornerDownLeft,
  Square,
  Monitor,
  X,
  RotateCcw,
  ShieldCheck,
  Loader2,
  Volume2,
} from 'lucide-react';
import { AssistantState } from '../../services/chat/types';
import type { ScreenCaptureResult } from '../../types/screen';
import type { VoiceRecordingState } from '../../types/voice';
import { VoiceService } from '../../services/voice/voiceService';
import './Chat.css';

interface ChatInputProps {
  onSendMessage: (
    content: string,
    options?: { captureId?: string; previewDataUrl?: string }
  ) => void;
  onStopGeneration?: () => void;
  state: AssistantState;
  placeholder?: string;
  quickPrompts?: string[];
}

export const DEFAULT_SCREEN_PROMPT =
  'Describe the applications and important information visible on my screen.';

export const ChatInput: React.FC<ChatInputProps> = ({
  onSendMessage,
  onStopGeneration,
  state,
  placeholder = 'Ask NOVA anything or enter a directive...',
  quickPrompts,
}) => {
  const [input, setInput] = useState('');
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [attachedCapture, setAttachedCapture] = useState<ScreenCaptureResult | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [recordingState, setRecordingState] = useState<VoiceRecordingState>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const isBusy =
    state !== 'idle' &&
    state !== 'listening' &&
    state !== 'transcribing' &&
    state !== 'speaking';

  useEffect(() => {
    const voice = VoiceService.getInstance();
    const unsub = voice.onRecordingStateChange((newState) => {
      setRecordingState(newState);
      if (newState === 'listening') {
        setVoiceError(null);
        setVoiceNotice(null);
      } else if (newState === 'permission_denied') {
        setVoiceError(
          voice.getLastRecordingError() ||
            'Microphone permission denied. Allow microphone access in Windows Settings.'
        );
      } else if (newState === 'error') {
        setVoiceError(
          voice.getLastRecordingError() || 'Microphone error or local transcription failed.'
        );
      } else if (newState === 'cancelled') {
        setVoiceNotice('Voice recording cancelled.');
        setTimeout(() => setVoiceNotice(null), 2000);
      } else if (newState === 'transcript_ready') {
        setVoiceNotice('Transcription inserted below — review, edit, and press Enter to send.');
        setTimeout(() => setVoiceNotice(null), 3500);
      }
    });
    return unsub;
  }, []);

  // Track real elapsed seconds while recording
  useEffect(() => {
    if (recordingState !== 'listening') {
      setRecordingSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [recordingState]);

  // Keyboard support while recording: Escape cancels, Enter stops & transcribes
  useEffect(() => {
    if (recordingState !== 'listening') return;
    const onWindowKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        VoiceService.getInstance().cancelRecording();
      }
    };
    window.addEventListener('keydown', onWindowKey, true);
    return () => window.removeEventListener('keydown', onWindowKey, true);
  }, [recordingState]);

  const stopAndTranscribeRecording = async () => {
    const voice = VoiceService.getInstance();
    try {
      setVoiceError(null);
      const text = await voice.stopRecording();
      if (text && text.trim()) {
        setInput((prev) => (prev ? `${prev.trim()} ${text.trim()}` : text.trim()));
        if (textareaRef.current) {
          textareaRef.current.focus();
        }
      } else if (voice.getRecordingState() !== 'cancelled') {
        setVoiceNotice('No clear speech detected in recording.');
        setTimeout(() => setVoiceNotice(null), 2500);
      }
    } catch (err: any) {
      setVoiceError(err?.message || 'Local faster-whisper transcription failed.');
      setTimeout(() => setVoiceError(null), 4000);
    }
  };

  const handleMicClick = async () => {
    const voice = VoiceService.getInstance();
    if (
      recordingState === 'idle' ||
      recordingState === 'permission_denied' ||
      recordingState === 'error' ||
      recordingState === 'cancelled' ||
      recordingState === 'transcript_ready'
    ) {
      try {
        setVoiceError(null);
        setVoiceNotice(null);
        await voice.startRecording();
      } catch (err: any) {
        setVoiceError(err?.message || 'Microphone access denied or unavailable.');
        setTimeout(() => setVoiceError(null), 4500);
      }
    } else if (recordingState === 'listening') {
      await stopAndTranscribeRecording();
    }
  };

  const handleCancelRecording = () => {
    const voice = VoiceService.getInstance();
    voice.cancelRecording();
  };

  const handleSend = () => {
    const textToSend = input.trim() || (attachedCapture ? DEFAULT_SCREEN_PROMPT : '');
    if (!textToSend || isBusy) return;

    if (attachedCapture) {
      onSendMessage(textToSend, {
        captureId: attachedCapture.captureId,
        previewDataUrl: attachedCapture.previewDataUrl,
      });
      setAttachedCapture(null);
    } else {
      onSendMessage(textToSend);
    }

    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (recordingState === 'listening' && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      stopAndTranscribeRecording();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Perform screen capture via main process
  const executeCapture = async () => {
    setCaptureError(null);
    setIsCapturing(true);

    if (window.electronAPI?.captureScreen) {
      try {
        const result = await window.electronAPI.captureScreen();
        setAttachedCapture(result);
        setShowConfirmModal(false);

        // Autofill default prompt if input is currently empty
        if (!input.trim()) {
          setInput(DEFAULT_SCREEN_PROMPT);
        }
      } catch (err: any) {
        console.error('Screen capture failed:', err);
        setCaptureError(err?.message || 'Screen capture failed.');
      } finally {
        setIsCapturing(false);
      }
    } else {
      // Browser fallback (simulate mock preview for browser test mode)
      setTimeout(() => {
        setAttachedCapture({
          captureId: `cap-mock-${Date.now()}`,
          previewDataUrl:
            'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180"><rect width="320" height="180" fill="%230f172a"/><text x="50%" y="50%" fill="%2300f0ff" text-anchor="middle" font-family="monospace" font-size="12">DESKTOP CAPTURED (MOCK)</text></svg>',
          width: 1920,
          height: 1080,
          createdAt: Date.now(),
          expiresAt: Date.now() + 120000,
        });
        setIsCapturing(false);
        setShowConfirmModal(false);
        if (!input.trim()) {
          setInput(DEFAULT_SCREEN_PROMPT);
        }
      }, 500);
    }
  };

  // Discard attached capture
  const handleDiscardCapture = () => {
    if (attachedCapture && window.electronAPI?.discardCapture) {
      window.electronAPI.discardCapture(attachedCapture.captureId);
    }
    setAttachedCapture(null);
    setCaptureError(null);
  };

  // Auto-resize textarea smoothly up to 120px
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
    }
  }, [input]);

  return (
    <div className="chat-composer-section no-drag" style={{ position: 'relative' }}>
      {/* Screen Capture Confirmation Dialog */}
      {showConfirmModal && (
        <div className="capture-modal-overlay">
          <div className="capture-modal-box">
            <div className="capture-modal-header">
              <Monitor size={16} className="text-cyan" />
              <span>DESKTOP CONTEXT CAPTURE</span>
            </div>

            <div className="capture-modal-body">
              <p>
                NOVA will capture your <strong>Primary Display</strong>. The screenshot will be
                analyzed by your local vision model when you send your message.
              </p>
              <div className="capture-modal-privacy">
                <ShieldCheck size={12} style={{ display: 'inline', marginRight: 4 }} />
                <span>Zero telemetry: Image stays 100% on your device and expires in 2 minutes.</span>
              </div>
              {captureError && (
                <div style={{ color: '#f87171', fontSize: '11px', marginTop: 6 }}>
                  {captureError}
                </div>
              )}
            </div>

            <div className="capture-modal-actions">
              <button
                type="button"
                className="modal-btn cancel"
                onClick={() => {
                  setShowConfirmModal(false);
                  setCaptureError(null);
                }}
                disabled={isCapturing}
              >
                Cancel
              </button>
              <button
                type="button"
                className="modal-btn confirm"
                onClick={executeCapture}
                disabled={isCapturing}
              >
                {isCapturing ? 'Capturing...' : 'Capture Desktop'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Docked Screenshot Preview Card */}
      {attachedCapture && !showConfirmModal && (
        <div className="composer-screenshot-card">
          <div className="screenshot-card-main">
            <div className="card-thumb-wrap">
              <img
                src={attachedCapture.previewDataUrl}
                alt="Desktop Preview"
                className="card-thumb-img"
              />
            </div>
            <div className="card-info">
              <div className="card-title-row">
                <Monitor size={11} className="text-cyan" />
                <span>PRIMARY DISPLAY ATTACHED ({attachedCapture.width}×{attachedCapture.height})</span>
              </div>
              <button
                type="button"
                className="card-suggest-btn"
                onClick={() => setInput(DEFAULT_SCREEN_PROMPT)}
                title="Click to use default screen prompt"
              >
                Suggested: &quot;{DEFAULT_SCREEN_PROMPT}&quot;
              </button>
            </div>
          </div>

          <div className="screenshot-card-actions">
            <button
              type="button"
              className="card-action-icon-btn"
              onClick={executeCapture}
              title="Retake screenshot"
              disabled={isBusy}
            >
              <RotateCcw size={12} />
            </button>
            <button
              type="button"
              className="card-action-icon-btn discard"
              onClick={handleDiscardCapture}
              title="Discard screenshot"
              disabled={isBusy}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Quick Prompts Bar (Hidden while generating or when capture preview is attached) */}
      {!isBusy && !attachedCapture && quickPrompts && quickPrompts.length > 0 && (
        <div className="quick-suggestions-row">
          {quickPrompts.map((prompt, idx) => (
            <button
              key={idx}
              className="suggestion-chip"
              onClick={() => onSendMessage(prompt)}
            >
              <Sparkles size={11} className="chip-sparkle" />
              <span>{prompt}</span>
            </button>
          ))}
        </div>
      )}

      {/* Main Composer Capsule */}
      <div className={`composer-capsule ${isBusy ? 'state-busy' : ''}`}>
        <textarea
          ref={textareaRef}
          className="composer-textarea"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            isBusy
              ? 'NOVA is analyzing desktop...'
              : attachedCapture
              ? 'Ask what is on your screen (e.g. "What song is playing?")...'
              : placeholder
          }
          disabled={isBusy}
          rows={1}
        />

        <div className="composer-actions">
          {/* Milestone 3: Share Screen Button */}
          <button
            type="button"
            className={`composer-btn screen-btn ${attachedCapture ? 'attached' : ''} ${
              isCapturing ? 'capturing' : ''
            }`}
            onClick={() => {
              if (attachedCapture) {
                // If already attached, clicking opens prompt to retake or confirm
                setShowConfirmModal(true);
              } else {
                setShowConfirmModal(true);
              }
            }}
            title={
              attachedCapture
                ? 'Desktop screenshot attached (Click to retake)'
                : 'Share Screen (Capture desktop context for Ollama)'
            }
            disabled={isBusy}
          >
            <Monitor size={15} />
          </button>

          {/* Milestone 4: Voice Input Microphone Button */}
          {recordingState === 'listening' && (
            <button
              type="button"
              className="composer-btn cancel-mic-btn"
              onClick={handleCancelRecording}
              title="Cancel audio recording"
            >
              <X size={14} />
            </button>
          )}

          <button
            type="button"
            className={`composer-btn mic-btn ${
              recordingState === 'listening' ? 'listening-active' : ''
            } ${
              recordingState === 'transcribing' || recordingState === 'requesting_permission'
                ? 'transcribing-active'
                : ''
            } ${recordingState === 'permission_denied' || recordingState === 'error' ? 'mic-error-state' : ''}`}
            onClick={handleMicClick}
            disabled={
              recordingState === 'transcribing' ||
              recordingState === 'requesting_permission' ||
              isBusy
            }
            aria-label={
              recordingState === 'listening'
                ? 'Stop recording and transcribe speech'
                : 'Start local speech-to-text recording'
            }
            aria-pressed={recordingState === 'listening'}
            title={
              recordingState === 'requesting_permission'
                ? 'Requesting microphone permission...'
                : recordingState === 'listening'
                ? 'Stop recording and transcribe locally (faster-whisper)'
                : recordingState === 'transcribing'
                ? 'Processing audio with faster-whisper...'
                : 'Speak to NOVA (Local faster-whisper STT)'
            }
          >
            {recordingState === 'transcribing' || recordingState === 'requesting_permission' ? (
              <Loader2 size={15} className="spinning text-cyan" />
            ) : recordingState === 'listening' ? (
              <div className="mic-recording-pulse">
                <Mic size={15} className="text-red" />
              </div>
            ) : (
              <Mic size={15} />
            )}
          </button>

          {/* Dynamic Action: Send vs Stop Generation */}
          {isBusy ? (
            <button
              type="button"
              className="composer-btn stop-btn active"
              onClick={onStopGeneration}
              title="Stop response generation"
            >
              <Square size={13} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              className={`composer-btn send-btn ${
                input.trim() || attachedCapture ? 'active' : ''
              }`}
              onClick={handleSend}
              disabled={!input.trim() && !attachedCapture}
              title="Send directive (Enter)"
            >
              <Send size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Footer Shortcut Hints */}
      <div className="composer-hints-footer">
        {voiceError ? (
          <span className="hint-item" style={{ color: '#f87171' }} role="status">
            {voiceError}
          </span>
        ) : recordingState === 'requesting_permission' ? (
          <span className="hint-item generating-pulse" style={{ color: '#38bdf8' }} role="status">
            Requesting microphone permission...
          </span>
        ) : recordingState === 'listening' ? (
          <span className="hint-item generating-pulse" style={{ color: '#00f0ff' }} role="status">
            <span className="live-mic-dot" /> Recording ({Math.floor(recordingSeconds / 60)}:
            {String(recordingSeconds % 60).padStart(2, '0')}) — Click mic or Enter to transcribe, Esc to cancel
          </span>
        ) : recordingState === 'transcribing' ? (
          <span className="hint-item generating-pulse" style={{ color: '#c084fc' }} role="status">
            Processing audio locally with faster-whisper (CPU int8)...
          </span>
        ) : voiceNotice ? (
          <span className="hint-item" style={{ color: '#38ef7d' }} role="status">
            {voiceNotice}
          </span>
        ) : isBusy ? (
          <span className="hint-item generating-pulse">
            Processing directive locally... (Click Stop to abort)
          </span>
        ) : attachedCapture ? (
          <span className="hint-item" style={{ color: '#00f0ff' }}>
            <Monitor size={10} className="hint-icon" /> Screen attached • Press Enter to analyze with local vision model
          </span>
        ) : (
          <>
            <span className="hint-item">
              <CornerDownLeft size={10} className="hint-icon" /> Enter to send
            </span>
            <span className="hint-bullet">•</span>
            <span className="hint-item">Shift+Enter for newline</span>
            <span className="hint-bullet">•</span>
            <span className="hint-item">Mic: Local Voice Input</span>
          </>
        )}
      </div>
    </div>
  );
};

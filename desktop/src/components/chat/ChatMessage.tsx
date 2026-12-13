import React, { useState, useEffect } from 'react';
import { Message } from '../../services/chat/types';
import { Copy, Check, User, AlertCircle, Terminal, Monitor, Volume2, Square, Loader2 } from 'lucide-react';
import { SolarSystemMark } from '../common/SolarSystemMark';
import { VoiceService } from '../../services/voice/voiceService';
import { VoiceSummaryService } from '../../services/voice/voiceSummaryService';
import { defaultChatService } from '../../services/chat/chatService';
import { MarkdownContent } from './MarkdownContent';
import { OrchestrationActivity } from './OrchestrationActivity';
import './Chat.css';

interface ChatMessageProps {
  message: Message;
  onRetryVisionCapture?: (
    prompt: string,
    options: { captureId: string; previewDataUrl?: string }
  ) => void;
}

export const ChatMessage: React.FC<ChatMessageProps> = ({ message, onRetryVisionCapture }) => {
  const [copied, setCopied] = useState(false);
  const [isSpeakingThis, setIsSpeakingThis] = useState(false);
  const [isSummarizingThis, setIsSummarizingThis] = useState(false);
  const isAssistant = message.role === 'assistant';
  const isSystem = message.role === 'system';
  const isError = message.status === 'error' || message.content.startsWith('[Ollama');

  useEffect(() => {
    const voice = VoiceService.getInstance();
    const unsubVoice = voice.onPlaybackChange((isPlaying) => {
      if (!isPlaying) {
        setIsSpeakingThis(false);
      }
    });

    const summaryService = VoiceSummaryService.getInstance();
    const unsubSummary = summaryService.onSummarizingChange((isSummarizing, msgId) => {
      if (msgId === message.id) {
        setIsSummarizingThis(isSummarizing);
      } else if (!isSummarizing && isSummarizingThis) {
        setIsSummarizingThis(false);
      }
    });

    return () => {
      unsubVoice();
      unsubSummary();
    };
  }, [message.id, isSummarizingThis]);

  const handleSpeak = async () => {
    const voice = VoiceService.getInstance();
    const summaryService = VoiceSummaryService.getInstance();

    if (isSpeakingThis || isSummarizingThis) {
      voice.stopAudio();
      summaryService.abort();
      setIsSpeakingThis(false);
      setIsSummarizingThis(false);
      return;
    }

    try {
      setIsSummarizingThis(true);
      setIsSpeakingThis(true);
      await summaryService.speakSummaryForMessage(
        message.id,
        message.content,
        message.spokenSummary
      );
    } catch (err) {
      console.warn('[ChatMessage] Summary playback failed:', err);
      setIsSpeakingThis(false);
      setIsSummarizingThis(false);
    } finally {
      setIsSummarizingThis(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const formattedTime = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(message.timestamp));

  if (isSystem) {
    return (
      <div className="system-notice-row">
        <div className="system-notice-badge">
          <Terminal size={12} className="system-notice-icon" />
          <span>{message.content}</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`chat-message-row ${message.role} ${isError ? 'message-is-error' : ''}`}>
      {/* Avatar */}
      <div className="message-avatar-wrap">
        {isAssistant ? (
          <div className={`assistant-solar-avatar ${isError ? 'error-avatar' : ''}`}>
            {isError ? (
              <AlertCircle size={15} className="text-amber" />
            ) : (
              <SolarSystemMark size={24} showGlow={false} />
            )}
          </div>
        ) : (
          <div className="user-icon-avatar">
            <User size={13} />
          </div>
        )}
      </div>

      {/* Message Content Container */}
      <div className="message-bubble-wrapper">
        {/* Header with Sender & Time */}
        <div className="message-meta-header">
          <span className="sender-title">
            {isAssistant ? 'NOVA' : 'You'}
          </span>
          {isError && <span className="error-pill">SYSTEM ALERT</span>}
          <span className="timestamp-text">{formattedTime}</span>
        </div>

        {/* Message Bubble Card */}
        <div className={`message-bubble-card ${isError ? 'error-card' : ''} ${isAssistant && message.content && !isError ? 'has-card-actions' : ''}`}>
          {/* M3.6: Collapsible Orchestration Activity & Vision Guidance */}
          {isAssistant && message.orchestration && (
            <OrchestrationActivity
              orchestration={message.orchestration}
              isLiveRunning={message.status === 'sending'}
              onRetryVisionCapture={
                onRetryVisionCapture ||
                ((prompt, opts) => {
                  defaultChatService.sendMessage(prompt, opts);
                })
              }
            />
          )}

          {/* Milestone 3: Desktop Screenshot Indicator & Thumbnail */}
          {message.hasScreenshot && (
            <div className="message-screenshot-attachment">
              <div className="screenshot-badge">
                <Monitor size={11} className="text-cyan" />
                <span>Primary Desktop Captured</span>
              </div>
              {message.screenshotPreview && (
                <img
                  src={message.screenshotPreview}
                  alt="Desktop Screenshot"
                  className="screenshot-thumb-preview"
                />
              )}
            </div>
          )}

          {message.content ? (
            <MarkdownContent content={message.content} />
          ) : (
            <div className="message-typing-glow">
              <span className="typing-particle" />
              <span className="typing-particle" />
              <span className="typing-particle" />
            </div>
          )}

          {message.status === 'streaming' && (
            <span className="streaming-cursor-caret">▍</span>
          )}

          {/* Milestone 4.3: Response Performance Metrics */}
          {isAssistant && message.metrics && (
            <div className="message-metrics-badge">
              {message.metrics.firstTokenMs !== undefined && (
                <span>TTFT: {message.metrics.firstTokenMs}ms</span>
              )}
              {message.metrics.spokenReadyMs !== undefined && (
                <span>• Spoken: {message.metrics.spokenReadyMs}ms</span>
              )}
              {message.metrics.totalDurationMs !== undefined && (
                <span>• Total: {message.metrics.totalDurationMs}ms</span>
              )}
              <span>• {message.metrics.ollamaRequestCount ?? 1} LLM Request{(message.metrics.ollamaRequestCount ?? 1) === 1 ? '' : 's'}</span>
            </div>
          )}

          {/* Actions: Text-to-Speech & Copy */}
          {message.content && !isError && (
            <div className="message-card-actions no-drag">
              {isAssistant && message.status === 'complete' && (
                <button
                  className={`message-action-btn ${isSpeakingThis ? 'speaking-active' : ''} ${
                    isSummarizingThis ? 'summarizing-active' : ''
                  }`}
                  onClick={handleSpeak}
                  title={
                    isSpeakingThis
                      ? 'Stop playback'
                      : isSummarizingThis
                      ? 'Preparing spoken summary...'
                      : 'Speak summary'
                  }
                >
                  {isSummarizingThis ? (
                    <Loader2 size={12} className="spinning text-cyan" />
                  ) : isSpeakingThis ? (
                    <Square size={11} fill="currentColor" className="text-cyan" />
                  ) : (
                    <Volume2 size={12} />
                  )}
                </button>
              )}
              <button
                className="message-action-btn"
                onClick={handleCopy}
                title="Copy message"
              >
                {copied ? <Check size={12} className="text-cyan" /> : <Copy size={12} />}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

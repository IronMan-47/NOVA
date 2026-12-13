import React, { useState } from 'react';
import { Message, AssistantState } from '../../services/chat/types';
import { ChatMessage } from '../chat/ChatMessage';
import { ChevronDown, ChevronUp, Layers, Eye, Sparkles } from 'lucide-react';
import './FocusConversationView.css';

interface FocusConversationViewProps {
  messages: Message[];
  state: AssistantState;
  onRetryVisionCapture?: (
    prompt: string,
    options: { captureId: string; previewDataUrl?: string }
  ) => void;
  onDraftConfirm?: (confirmed: boolean) => void;
  draftPending?: {
    to: string;
    subject: string;
    body: string;
  } | null;
}

export const FocusConversationView: React.FC<FocusConversationViewProps> = ({
  messages,
  state,
  onRetryVisionCapture,
  onDraftConfirm,
  draftPending,
}) => {
  const [showOlderExchanges, setShowOlderExchanges] = useState(false);
  const [focusModeEnabled, setFocusModeEnabled] = useState(true);

  // Filter valid visible messages
  const visibleMessages = messages.filter((m) => m.content.trim() || m.status === 'sending');

  if (visibleMessages.length <= 2 || !focusModeEnabled) {
    // Standard stream if only 1 exchange exists or focus mode is toggled off
    return (
      <div className="focus-conversation-container">
        {visibleMessages.length > 2 && (
          <div className="focus-mode-toggle-bar">
            <button
              className="focus-toggle-btn active"
              onClick={() => setFocusModeEnabled(true)}
            >
              <Eye size={12} /> Enable Focus Conversation Mode
            </button>
          </div>
        )}
        <div className="focus-messages-stream">
          {visibleMessages.map((msg) => (
            <ChatMessage
              key={msg.id}
              message={msg}
              onRetryVisionCapture={onRetryVisionCapture}
            />
          ))}
        </div>
      </div>
    );
  }

  // Focus Mode: Split into historical exchanges and the latest active exchange
  const olderMessages = visibleMessages.slice(0, visibleMessages.length - 2);
  const latestExchange = visibleMessages.slice(visibleMessages.length - 2);

  return (
    <div className="focus-conversation-container">
      {/* Top Focus Mode Toolbar */}
      <div className="focus-mode-toggle-bar">
        <span className="focus-badge">
          <Sparkles size={11} className="text-accent" /> FOCUS CONVERSATION MODE
        </span>
        <button
          className="focus-toggle-btn"
          onClick={() => setFocusModeEnabled(false)}
          title="Switch to full continuous message stream"
        >
          <Eye size={12} /> Show Full Stream
        </button>
      </div>

      {/* Collapsed Prior Exchanges Section */}
      <div className="prior-exchanges-collapsible">
        <button
          className="prior-exchanges-toggle-header"
          onClick={() => setShowOlderExchanges(!showOlderExchanges)}
        >
          <div className="header-left">
            <Layers size={13} className="text-accent" />
            <span>Prior Exchanges ({olderMessages.length} messages)</span>
          </div>
          <div className="header-right">
            <span className="collapse-hint">
              {showOlderExchanges ? 'Collapse timeline' : 'Expand history'}
            </span>
            {showOlderExchanges ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </div>
        </button>

        {showOlderExchanges && (
          <div className="prior-messages-drawer">
            {olderMessages.map((msg) => (
              <div key={msg.id} className="prior-message-row">
                <ChatMessage
                  message={msg}
                  onRetryVisionCapture={onRetryVisionCapture}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Latest Active Exchange (Visually Prioritized) */}
      <div className="latest-exchange-spotlight">
        <div className="spotlight-header">
          <div className="spotlight-indicator" />
          <span className="spotlight-title">CURRENT DIRECTIVE</span>
        </div>
        <div className="spotlight-messages">
          {latestExchange.map((msg) => (
            <ChatMessage
              key={msg.id}
              message={msg}
              onRetryVisionCapture={onRetryVisionCapture}
            />
          ))}
        </div>
      </div>

      {/* Draft Human-Confirmation Modal/Preview Card */}
      {draftPending && (
        <div className="draft-confirmation-card">
          <div className="draft-card-header">
            <Sparkles size={14} className="text-accent" />
            <span>CONFIRM GMAIL DRAFT CREATION</span>
          </div>
          <div className="draft-preview-meta">
            <div>
              <span className="meta-label">To:</span> {draftPending.to}
            </div>
            <div>
              <span className="meta-label">Subject:</span> {draftPending.subject}
            </div>
          </div>
          <div className="draft-preview-body">{draftPending.body}</div>
          <div className="draft-card-actions">
            <button
              className="draft-action-btn cancel"
              onClick={() => onDraftConfirm?.(false)}
            >
              Cancel Draft
            </button>
            <button
              className="draft-action-btn confirm"
              onClick={() => onDraftConfirm?.(true)}
            >
              Confirm & Save Draft in Gmail
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

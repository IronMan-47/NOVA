import React, { useEffect, useRef } from 'react';
import { Message } from '../../services/chat/types';
import { ChatMessage } from './ChatMessage';
import { SolarSystemMark } from '../common/SolarSystemMark';
import './Chat.css';

interface ChatHistoryProps {
  messages: Message[];
  className?: string;
  onRetryVisionCapture?: (
    prompt: string,
    options: { captureId: string; previewDataUrl?: string }
  ) => void;
}

export const ChatHistory: React.FC<ChatHistoryProps> = ({
  messages,
  className = '',
  onRetryVisionCapture,
}) => {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, messages[messages.length - 1]?.content]);

  return (
    <div className={`chat-history-scroll-panel ${className}`}>
      {messages.length === 0 ? (
        <div className="chat-empty-state-card">
          <div className="empty-solar-wrap">
            <SolarSystemMark size={56} showGlow={true} />
          </div>
          <h3 className="empty-headline">NOVA ASSISTANT</h3>
          <p className="empty-subtext">Neural Orchestration and Virtual Assistant — How can I assist your workflow today?</p>
        </div>
      ) : (
        <div className="chat-message-stream">
          {messages.map((msg) => (
            <ChatMessage
              key={msg.id}
              message={msg}
              onRetryVisionCapture={onRetryVisionCapture}
            />
          ))}
          <div ref={bottomRef} className="scroll-anchor-element" />
        </div>
      )}
    </div>
  );
};

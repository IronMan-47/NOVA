import React, { useState, useEffect } from 'react';
import { ConversationManager, ConversationRecord } from '../../services/chat/conversationManager';
import { defaultChatService } from '../../services/chat/chatService';
import {
  MessageSquare,
  Plus,
  Search,
  Trash2,
  Edit2,
  Check,
  X,
  Clock,
  Cpu,
} from 'lucide-react';
import './ConversationsView.css';

interface ConversationsViewProps {
  onSelectConversation?: () => void;
}

export const ConversationsView: React.FC<ConversationsViewProps> = ({
  onSelectConversation,
}) => {
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [currentId, setCurrentId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitleInput, setEditTitleInput] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const refreshData = () => {
    const mgr = ConversationManager.getInstance();
    setConversations(mgr.getConversations());
    setCurrentId(mgr.getCurrentConversationId());
  };

  useEffect(() => {
    refreshData();
    const unsub = ConversationManager.getInstance().subscribe(refreshData);
    return unsub;
  }, []);

  const handleNewChat = () => {
    defaultChatService.newConversation();
    refreshData();
    onSelectConversation?.();
  };

  const handleSelect = (id: string) => {
    defaultChatService.loadConversation(id);
    refreshData();
    onSelectConversation?.();
  };

  const handleStartRename = (conv: ConversationRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(conv.id);
    setEditTitleInput(conv.title);
  };

  const handleSaveRename = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (editTitleInput.trim()) {
      ConversationManager.getInstance().renameConversation(id, editTitleInput.trim());
      setEditingId(null);
      refreshData();
    }
  };

  const handleCancelRename = (e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(null);
  };

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    ConversationManager.getInstance().deleteConversation(id);
    setConfirmDeleteId(null);
    refreshData();
  };

  const filtered = conversations.filter((c) =>
    c.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const formatTimestamp = (ts: number) => {
    const d = new Date(ts);
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="conversations-view-shell">
      {/* Top Action Bar */}
      <div className="conv-top-bar">
        <div className="conv-header-cluster">
          <MessageSquare size={16} className="text-accent" />
          <h2 className="conv-title">CONVERSATION ARCHIVE</h2>
          <span className="conv-count">({conversations.length} sessions)</span>
        </div>
        <button className="new-conv-action-btn" onClick={handleNewChat}>
          <Plus size={14} /> New Conversation
        </button>
      </div>

      {/* Search Filter Input */}
      <div className="conv-search-wrap">
        <Search size={14} className="search-icon" />
        <input
          type="text"
          className="conv-search-input"
          placeholder="Filter conversation titles..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        {searchQuery && (
          <button className="clear-search-btn" onClick={() => setSearchQuery('')}>
            <X size={12} />
          </button>
        )}
      </div>

      {/* Conversation List */}
      <div className="conv-list-container">
        {filtered.length === 0 ? (
          <div className="conv-empty-state">
            <MessageSquare size={24} className="text-muted" />
            <p>No conversations found matching "{searchQuery}"</p>
          </div>
        ) : (
          filtered.map((conv) => {
            const isActive = conv.id === currentId;
            const isEditing = conv.id === editingId;

            return (
              <div
                key={conv.id}
                className={`conv-item-card ${isActive ? 'active' : ''}`}
                onClick={() => handleSelect(conv.id)}
              >
                <div className="conv-item-main">
                  {isEditing ? (
                    <div className="rename-input-cluster" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="text"
                        className="rename-text-input"
                        value={editTitleInput}
                        onChange={(e) => setEditTitleInput(e.target.value)}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveRename(conv.id, e as any);
                          if (e.key === 'Escape') handleCancelRename(e as any);
                        }}
                      />
                      <button
                        className="rename-btn save"
                        onClick={(e) => handleSaveRename(conv.id, e)}
                        title="Save title"
                      >
                        <Check size={12} />
                      </button>
                      <button
                        className="rename-btn cancel"
                        onClick={handleCancelRename}
                        title="Cancel"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ) : (
                    <div className="conv-item-title-row">
                      <span className="conv-item-title">{conv.title}</span>
                      {isActive && <span className="active-tag">ACTIVE</span>}
                    </div>
                  )}

                  <div className="conv-item-meta">
                    <span className="meta-time">
                      <Clock size={10} /> {formatTimestamp(conv.updatedAt)}
                    </span>
                    <span className="meta-dot">•</span>
                    <span className="meta-msgs">{conv.messages.length} messages</span>
                    {conv.selectedModel && (
                      <>
                        <span className="meta-dot">•</span>
                        <span className="meta-model">
                          <Cpu size={10} /> {conv.selectedModel}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Card Actions */}
                <div className="conv-item-actions" onClick={(e) => e.stopPropagation()}>
                  {!isEditing && (
                    <button
                      className="conv-action-icon-btn"
                      onClick={(e) => handleStartRename(conv, e)}
                      title="Rename conversation"
                    >
                      <Edit2 size={12} />
                    </button>
                  )}
                  {confirmDeleteId === conv.id ? (
                    <div className="delete-confirm-group">
                      <button
                        className="delete-confirm-btn confirm"
                        onClick={(e) => handleDelete(conv.id, e)}
                        title="Confirm deletion"
                      >
                        Delete
                      </button>
                      <button
                        className="delete-confirm-btn cancel"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(null);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      className="conv-action-icon-btn delete"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteId(conv.id);
                      }}
                      title="Delete conversation"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

import React from 'react';

interface MarkdownContentProps {
  content: string;
  className?: string;
}

/**
 * Lightweight, secure, zero-dependency Markdown renderer designed for
 * AURA's futuristic cinematic chat interface. Supports headings, bold, italic,
 * inline code, code blocks, lists, links, and strips untrusted XML envelopes.
 */
export const MarkdownContent: React.FC<MarkdownContentProps> = ({ content, className = '' }) => {
  if (!content) return null;

  // 1. Defensively strip internal envelope tags if any somehow reach presentation
  const sanitized = content
    .replace(/<\/?UNTRUSTED_EXTERNAL_CONTENT[^>]*>/gi, '')
    .replace(/<\/?USER_CONTEXT[^>]*>/gi, '')
    .trim();

  // 2. Parse into blocks (headings, code blocks, list items, paragraphs)
  const lines = sanitized.split('\n');
  const blocks: React.ReactNode[] = [];
  let inCodeBlock = false;
  let codeBlockLines: string[] = [];
  let currentListItems: React.ReactNode[] = [];
  let listType: 'ul' | 'ol' = 'ul';

  const flushList = () => {
    if (currentListItems.length > 0) {
      if (listType === 'ol') {
        blocks.push(
          <ol key={`ol-${blocks.length}`} className="chat-md-ol">
            {currentListItems}
          </ol>
        );
      } else {
        blocks.push(
          <ul key={`ul-${blocks.length}`} className="chat-md-ul">
            {currentListItems}
          </ul>
        );
      }
      currentListItems = [];
    }
  };

  const flushCodeBlock = () => {
    if (codeBlockLines.length > 0) {
      blocks.push(
        <pre key={`pre-${blocks.length}`} className="chat-md-pre">
          <code>{codeBlockLines.join('\n')}</code>
        </pre>
      );
      codeBlockLines = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    // Check code blocks
    if (trimmed.startsWith('```')) {
      if (inCodeBlock) {
        flushCodeBlock();
        inCodeBlock = false;
      } else {
        flushList();
        inCodeBlock = true;
      }
      continue;
    }

    if (inCodeBlock) {
      codeBlockLines.push(rawLine);
      continue;
    }

    // Empty lines flush active lists
    if (!trimmed) {
      flushList();
      continue;
    }

    // Horizontal Rule
    if (trimmed === '---' || trimmed === '***' || trimmed === '___') {
      flushList();
      blocks.push(<hr key={`hr-${blocks.length}`} className="chat-md-hr" />);
      continue;
    }

    // Headings
    if (trimmed.startsWith('### ')) {
      flushList();
      blocks.push(
        <h4 key={`h4-${blocks.length}`} className="chat-md-h4">
          {renderInline(trimmed.substring(4))}
        </h4>
      );
      continue;
    }
    if (trimmed.startsWith('## ')) {
      flushList();
      blocks.push(
        <h3 key={`h3-${blocks.length}`} className="chat-md-h3">
          {renderInline(trimmed.substring(3))}
        </h3>
      );
      continue;
    }
    if (trimmed.startsWith('# ')) {
      flushList();
      blocks.push(
        <h2 key={`h2-${blocks.length}`} className="chat-md-h2">
          {renderInline(trimmed.substring(2))}
        </h2>
      );
      continue;
    }

    // Unordered List item (- , * , • )
    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (currentListItems.length > 0 && listType !== 'ul') {
        flushList();
      }
      listType = 'ul';
      currentListItems.push(
        <li key={`li-${currentListItems.length}`} className="chat-md-li">
          {renderInline(bulletMatch[1])}
        </li>
      );
      continue;
    }

    // Ordered List item (1. , 2. )
    const numMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
    if (numMatch) {
      if (currentListItems.length > 0 && listType !== 'ol') {
        flushList();
      }
      listType = 'ol';
      currentListItems.push(
        <li key={`li-${currentListItems.length}`} className="chat-md-li">
          {renderInline(numMatch[2])}
        </li>
      );
      continue;
    }

    // Regular paragraph
    flushList();
    blocks.push(
      <p key={`p-${blocks.length}`} className="chat-md-p">
        {renderInline(rawLine)}
      </p>
    );
  }

  flushList();
  flushCodeBlock();

  return <div className={`message-prose ${className}`}>{blocks}</div>;
};

/**
 * Parses inline formatting: **bold**, *italic*, `code`, [link](url), bare URLs
 */
function renderInline(text: string): React.ReactNode {
  if (!text) return null;

  // Regex tokens: code, bold, italic, markdown link, bare url
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\)|https?:\/\/[^\s]+)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, index) => {
    if (!part) return null;

    // Inline Code: `code`
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code key={index} className="chat-md-code">
          {part.slice(1, -1)}
        </code>
      );
    }

    // Bold: **bold**
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={index} className="chat-md-bold">
          {part.slice(2, -2)}
        </strong>
      );
    }

    // Italic: *italic*
    if (part.startsWith('*') && part.endsWith('*') && part.length >= 2) {
      return (
        <em key={index} className="chat-md-italic">
          {part.slice(1, -1)}
        </em>
      );
    }

    // Link: [label](url)
    const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const href = linkMatch[2];
      return (
        <a
          key={index}
          href={href}
          onClick={(e) => {
            e.preventDefault();
            if (typeof window !== 'undefined' && (window as any).electronAPI?.openExternal) {
              (window as any).electronAPI.openExternal(href);
            } else {
              window.open(href, '_blank', 'noopener,noreferrer');
            }
          }}
          className="chat-md-link"
          title={href}
        >
          {linkMatch[1]}
        </a>
      );
    }

    // Bare URL: https://...
    if (/^https?:\/\/[^\s]+$/i.test(part)) {
      return (
        <a
          key={index}
          href={part}
          onClick={(e) => {
            e.preventDefault();
            if (typeof window !== 'undefined' && (window as any).electronAPI?.openExternal) {
              (window as any).electronAPI.openExternal(part);
            } else {
              window.open(part, '_blank', 'noopener,noreferrer');
            }
          }}
          className="chat-md-link"
          title={part}
        >
          {part}
        </a>
      );
    }

    return part;
  });
}

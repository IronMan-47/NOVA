"use client";

import React, { useState } from "react";
import { Check, Copy, Terminal } from "lucide-react";

interface CodeBlockProps {
  children?: React.ReactNode;
  className?: string;
  title?: string;
  rawCode?: string;
}

function extractText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractText).join("");
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return "";
}

export function CodeBlock({ children, className = "", title, rawCode }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const codeElement = React.isValidElement<{ className?: string; children?: React.ReactNode }>(
    children
  )
    ? children
    : null;

  const langClass = codeElement?.props?.className ?? className;
  const language = langClass.replace(/^language-/, "").trim() || "text";
  const textToCopy = (rawCode ?? extractText(codeElement?.props?.children ?? children)).replace(
    /\n$/,
    ""
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div className="group my-5 overflow-hidden rounded-2xl border border-[var(--nova-border)] bg-[#09090b]">
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-4 py-2 text-xs text-zinc-400">
        <span className="inline-flex items-center gap-2 font-mono">
          <Terminal className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
          <span>{title ?? language}</span>
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code to clipboard"
          className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
              <span className="text-[#34D399]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="m-0! overflow-x-auto p-4 font-mono text-[0.875rem] leading-relaxed text-zinc-200">
        <code>{codeElement ? codeElement.props.children : children}</code>
      </pre>
    </div>
  );
}

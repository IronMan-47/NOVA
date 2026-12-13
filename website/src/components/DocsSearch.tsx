"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Search, X } from "lucide-react";
import type { DocSearchItem } from "@/lib/docs";

export function DocsSearch({ items }: { items: DocSearchItem[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 10);

    return items
      .map((item) => {
        const titleHit = item.title.toLowerCase().includes(q) ? 4 : 0;
        const descHit = item.description.toLowerCase().includes(q) ? 2 : 0;
        const sectionHit = item.sectionTitle.toLowerCase().includes(q) ? 1 : 0;
        const bodyHit = item.snippet.toLowerCase().includes(q) ? 1 : 0;
        const score = titleHit + descHit + sectionHit + bodyHit;
        return { item, score };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((entry) => entry.item);
  }, [items, query]);

  const handleSelect = (slug: string) => {
    setOpen(false);
    setQuery("");
    router.push(`/docs/${slug}`);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="nova-glass-pill flex w-full items-center justify-between gap-2 rounded-full px-3.5 py-2 text-left text-xs text-[var(--nova-muted)] hover:border-[var(--nova-border-strong)] hover:text-[var(--nova-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]"
      >
        <span className="inline-flex items-center gap-2">
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Search docs...</span>
        </span>
        <kbd className="rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] px-2 py-0.5 font-mono text-[10px] text-[var(--nova-muted)]">
          Ctrl K
        </kbd>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search N.O.V.A documentation"
          className="fixed inset-0 z-[100] flex items-start justify-center bg-black/75 px-4 pt-20 backdrop-blur-md"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-2xl overflow-hidden rounded-3xl border border-white/15 bg-[#09090b] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-white/10 px-5 py-3.5">
              <Search className="h-4 w-4 text-[#34D399]" aria-hidden="true" />
              <input
                type="search"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search setup guides, Ollama commands, architecture, troubleshooting..."
                className="w-full bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close search"
                className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-96 overflow-y-auto p-2">
              {results.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-zinc-400">
                  No documentation matches &ldquo;{query}&rdquo;.
                </p>
              ) : (
                <ul className="space-y-1">
                  {results.map((item) => (
                    <li key={item.slug}>
                      <button
                        type="button"
                        onClick={() => handleSelect(item.slug)}
                        className="flex w-full items-start gap-3 rounded-2xl px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.06]"
                      >
                        <FileText
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium text-white">
                              {item.title}
                            </span>
                            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-zinc-300">
                              {item.sectionTitle}
                            </span>
                          </div>
                          {item.description && (
                            <p className="mt-0.5 line-clamp-1 text-xs text-zinc-400">
                              {item.description}
                            </p>
                          )}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

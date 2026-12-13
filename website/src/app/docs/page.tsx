import type { Metadata } from "next";
import React from "react";
import Link from "next/link";
import { ArrowRight, BookOpen } from "lucide-react";
import { getDocsNavigation, getDocsSearchIndex } from "@/lib/docs";
import { DocsShell } from "@/components/DocsShell";

export const metadata: Metadata = {
  title: "Documentation",
  description:
    "Official N.O.V.A v2.0 documentation covering Windows installation, Ollama and local model setup, user guides, privacy and security, troubleshooting, and system architecture.",
};

export default function DocsIndexPage() {
  const groups = getDocsNavigation();
  const searchIndex = getDocsSearchIndex();

  return (
    <DocsShell groups={groups} searchIndex={searchIndex}>
      <div className="max-w-4xl space-y-10">
        <div className="border-b border-[var(--nova-border)] pb-8">
          <div className="nova-glass-pill inline-flex items-center gap-2 rounded-full px-3.5 py-1.5">
            <BookOpen className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
            <span className="nova-micro-label text-[var(--nova-text)]">
              N.O.V.A v2.0 Documentation
            </span>
          </div>
          <h1 className="mt-4 text-3xl font-semibold text-[var(--nova-text)] sm:text-5xl">
            Documentation Hub
          </h1>
          <p className="mt-4 text-base font-light leading-relaxed text-[var(--nova-muted)]">
            Complete guides for installing N.O.V.A on Windows, configuring Ollama and local models (
            <code>qwen3.5:4b</code> and <code>qwen3-vl:8b</code>), inspecting the 5-layer
            architecture, and verifying security boundaries.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          {groups.map((group) => {
            const firstDoc = group.items[0];
            return (
              <section
                key={group.section.id}
                className="nova-card-surface flex flex-col justify-between rounded-3xl p-6"
              >
                <div>
                  <h2 className="text-xl font-semibold text-[var(--nova-text)]">
                    {group.section.title}
                  </h2>
                  <p className="mt-2 text-sm font-light text-[var(--nova-muted)]">
                    {group.section.description}
                  </p>
                  <ul className="mt-4 space-y-1.5 text-sm">
                    {group.items.slice(0, 5).map((item) => (
                      <li key={item.slug}>
                        <Link
                          href={`/docs/${item.slug}`}
                          className="text-[var(--nova-text-secondary)] transition-colors hover:text-[#34D399]"
                        >
                          {item.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>

                {firstDoc && (
                  <div className="mt-5 border-t border-[var(--nova-border)] pt-3.5">
                    <Link
                      href={`/docs/${firstDoc.slug}`}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#34D399] transition-opacity hover:opacity-80"
                    >
                      <span>
                        Browse all {group.items.length} articles in {group.section.title}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </DocsShell>
  );
}

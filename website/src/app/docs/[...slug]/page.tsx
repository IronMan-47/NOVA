import type { Metadata } from "next";
import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, ChevronRight } from "lucide-react";
import {
  getAllDocs,
  getDocBySlug,
  getDocsNavigation,
  getDocsSearchIndex,
} from "@/lib/docs";
import { DocsShell } from "@/components/DocsShell";
import { MdxRenderer } from "@/components/MdxRenderer";
import { StatusBadge, StatusKind } from "@/components/StatusBadge";

interface DocPageProps {
  params: Promise<{ slug: string[] }>;
}

export async function generateStaticParams() {
  return getAllDocs().map((doc) => ({
    slug: doc.slug.split("/"),
  }));
}

export async function generateMetadata({ params }: DocPageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = getDocBySlug(slug);
  if (!result) {
    return { title: "Documentation Not Found" };
  }
  return {
    title: `${result.doc.title} — Docs`,
    description: result.doc.description || `N.O.V.A documentation: ${result.doc.title}`,
  };
}

function mapBadgeStatus(status: string | undefined): { kind: StatusKind; label?: string } | null {
  if (!status) return null;
  if (status === "approved") return { kind: "approved" };
  if (status === "implemented") return { kind: "implemented" };
  if (status === "preview") return { kind: "preview" };
  if (status === "planned") return { kind: "planned" };
  if (status === "stable") return { kind: "approved", label: "v2.0 Guide" };
  return null;
}

export default async function DocArticlePage({ params }: DocPageProps) {
  const { slug } = await params;
  const result = getDocBySlug(slug);
  if (!result) {
    notFound();
  }

  const { doc, prev, next } = result;
  const groups = getDocsNavigation();
  const searchIndex = getDocsSearchIndex();
  const badge = mapBadgeStatus(doc.status);

  return (
    <DocsShell groups={groups} searchIndex={searchIndex}>
      <div className="flex gap-10">
        <article className="min-w-0 max-w-3xl flex-1">
          {/* Breadcrumbs */}
          <nav
            aria-label="Breadcrumb"
            className="mb-5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--nova-muted)]"
          >
            <Link href="/docs" className="hover:text-[var(--nova-text)]">
              Documentation
            </Link>
            <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
            <span className="text-[var(--nova-text-secondary)]">{doc.sectionTitle}</span>
            <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
            <span className="font-medium text-[#34D399]">{doc.title}</span>
          </nav>

          {/* Header */}
          <header className="border-b border-[var(--nova-border)] pb-6">
            <div className="flex flex-wrap items-center gap-2.5">
              {badge && <StatusBadge status={badge.kind} customLabel={badge.label} />}
              {doc.version && (
                <span className="rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] px-3 py-0.5 font-mono text-[11px] text-[var(--nova-muted)]">
                  {doc.version}
                </span>
              )}
            </div>
            <h1 className="mt-4 text-3xl font-semibold text-[var(--nova-text)] sm:text-4xl">
              {doc.title}
            </h1>
            {doc.description && (
              <p className="mt-3 text-base font-light leading-relaxed text-[var(--nova-muted)]">
                {doc.description}
              </p>
            )}
          </header>

          {/* MDX Content */}
          <div className="py-8">
            <MdxRenderer source={doc.content} />
          </div>

          {/* Prev / Next Navigation */}
          <nav
            aria-label="Article pagination"
            className="mt-8 grid grid-cols-1 gap-4 border-t border-[var(--nova-border)] pt-8 sm:grid-cols-2"
          >
            {prev ? (
              <Link
                href={`/docs/${prev.slug}`}
                className="nova-card-surface group flex flex-col rounded-2xl p-4"
              >
                <span className="inline-flex items-center gap-1.5 text-xs text-[var(--nova-muted)]">
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Previous</span>
                </span>
                <span className="mt-1 font-medium text-[var(--nova-text)] group-hover:text-[#34D399]">
                  {prev.title}
                </span>
              </Link>
            ) : (
              <div />
            )}

            {next ? (
              <Link
                href={`/docs/${next.slug}`}
                className="nova-card-surface group flex flex-col items-end rounded-2xl p-4 text-right"
              >
                <span className="inline-flex items-center gap-1.5 text-xs text-[var(--nova-muted)]">
                  <span>Next</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span className="mt-1 font-medium text-[var(--nova-text)] group-hover:text-[#34D399]">
                  {next.title}
                </span>
              </Link>
            ) : (
              <div />
            )}
          </nav>
        </article>

        {/* On-this-page TOC */}
        {doc.headings.length > 0 && (
          <aside className="hidden w-56 shrink-0 xl:block">
            <div className="sticky top-24">
              <h2 className="nova-micro-label text-[var(--nova-text)]">On this page</h2>
              <ul className="mt-3 space-y-2 border-l border-[var(--nova-border)] pl-3 text-xs">
                {doc.headings.map((h) => (
                  <li key={h.id} className={h.depth === 3 ? "pl-3" : ""}>
                    <a
                      href={`#${h.id}`}
                      className="block text-[var(--nova-muted)] transition-colors hover:text-[#34D399]"
                    >
                      {h.text}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        )}
      </div>
    </DocsShell>
  );
}

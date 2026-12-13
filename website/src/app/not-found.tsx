import React from "react";
import Link from "next/link";
import { ArrowLeft, BookOpen } from "lucide-react";

export default function NotFound() {
  return (
    <section className="mx-auto flex max-w-2xl flex-col items-center justify-center px-4 py-28 text-center">
      <span className="nova-micro-label rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] px-3.5 py-1.5 text-[#34D399]">
        404 · Page Not Found
      </span>
      <h1 className="mt-5 text-3xl font-semibold text-[var(--nova-text)] sm:text-5xl">
        This page doesn&apos;t exist
      </h1>
      <p className="mt-3 text-base font-light text-[var(--nova-muted)]">
        The requested route or documentation page could not be found.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/"
          className="nova-interactive-pill inline-flex items-center gap-2 rounded-full bg-[var(--nova-solid-bg)] px-5 py-2.5 text-xs font-semibold text-[var(--nova-solid-text)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Home</span>
        </Link>
        <Link
          href="/docs"
          className="nova-glass-pill nova-interactive-pill inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-medium text-[var(--nova-text)]"
        >
          <BookOpen className="h-4 w-4 text-[#34D399]" aria-hidden="true" />
          <span>Browse Documentation</span>
        </Link>
      </div>
    </section>
  );
}

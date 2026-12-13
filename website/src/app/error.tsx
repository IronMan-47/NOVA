"use client";

import React from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section className="mx-auto flex max-w-xl flex-col items-center justify-center px-4 py-24 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-400">
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      </div>
      <h1 className="mt-5 text-2xl font-semibold text-[var(--nova-text)]">Something went wrong</h1>
      <p className="mt-2 text-sm font-light text-[var(--nova-muted)]">
        {error.message || "An unexpected error occurred while rendering this page."}
      </p>
      <div className="mt-6 flex items-center gap-3">
        <button
          type="button"
          onClick={reset}
          className="nova-interactive-pill inline-flex items-center gap-2 rounded-full bg-[var(--nova-solid-bg)] px-5 py-2.5 text-xs font-semibold text-[var(--nova-solid-text)]"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>Try Again</span>
        </button>
        <Link
          href="/"
          className="nova-glass-pill rounded-full px-5 py-2.5 text-xs font-medium text-[var(--nova-text)]"
        >
          Return Home
        </Link>
      </div>
    </section>
  );
}

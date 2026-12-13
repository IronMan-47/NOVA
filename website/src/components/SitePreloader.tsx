"use client";

import React, { useEffect, useState } from "react";
import { NovaCompass3D } from "./NovaCompass3D";

const BOOT_STEPS = [
  "Initializing local inference workspace...",
  "Verifying loopback boundary & 5-layer stack...",
  "Preparing N.O.V.A v2.0 surface...",
];

export function SitePreloader() {
  const [progress, setProgress] = useState(0);
  const [fadingOut, setFadingOut] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const durationMs = prefersReduced ? 120 : 1550;
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const ratio = Math.min(1, elapsed / durationMs);
      // Cubic ease-out curve for natural boot pacing
      const eased = 1 - Math.pow(1 - ratio, 3);
      const nextValue = Math.min(100, Math.round(eased * 100));
      setProgress(nextValue);

      if (ratio < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        window.setTimeout(() => {
          setFadingOut(true);
          window.setTimeout(() => setDismissed(true), prefersReduced ? 150 : 420);
        }, prefersReduced ? 60 : 220);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  if (dismissed) return null;

  const stepIndex = progress < 40 ? 0 : progress < 82 ? 1 : 2;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading N.O.V.A website"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[var(--nova-bg)] px-6 transition-all duration-500 ease-out ${
        fadingOut ? "pointer-events-none scale-[1.015] opacity-0" : "opacity-100"
      }`}
    >
      {/* Subtle atmospheric glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-80 w-80 rounded-full opacity-25 blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(52, 211, 153, 0.35) 0%, rgba(109, 40, 217, 0.14) 55%, transparent 75%)",
        }}
      />

      <div className="nova-glass-panel relative z-10 flex w-full max-w-sm flex-col items-center rounded-[2.5rem] px-8 py-10 text-center shadow-2xl">
        <div className="relative flex h-24 w-24 items-center justify-center rounded-full border border-[var(--nova-emerald)]/30 bg-[var(--nova-emerald-soft)]">
          <NovaCompass3D size={64} />
        </div>

        <span className="nova-micro-label mt-6 text-[var(--nova-emerald)]">
          Local-First Desktop AI · v2.0
        </span>

        <h2 className="mt-2 text-2xl font-semibold tracking-[-0.05em] text-[var(--nova-text)]">
          N.O.V.A
        </h2>

        <p className="mt-1.5 min-h-[1.25rem] text-xs font-light text-[var(--nova-muted)]">
          {BOOT_STEPS[stepIndex]}
        </p>

        {/* Progress Bar */}
        <div className="mt-6 w-full">
          <div className="mb-2 flex items-center justify-between font-mono text-[11px]">
            <span className="text-[var(--nova-muted)]">Loading workspace</span>
            <span className="font-semibold text-[var(--nova-emerald)]">{progress}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--nova-border)]">
            <div
              className="h-full rounded-full bg-[var(--nova-emerald)] transition-[width] duration-75"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setFadingOut(true);
            window.setTimeout(() => setDismissed(true), 220);
          }}
          className="mt-6 rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] px-4 py-1 text-[11px] font-medium text-[var(--nova-muted)] transition-colors hover:bg-[var(--nova-glass-hover)] hover:text-[var(--nova-text)]"
        >
          Skip intro
        </button>
      </div>
    </div>
  );
}

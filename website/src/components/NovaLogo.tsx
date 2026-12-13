"use client";

import React from "react";
import { NovaCompass3D } from "./NovaCompass3D";

interface NovaLogoProps {
  className?: string;
  showWordmark?: boolean;
  showSubtitle?: boolean;
  size?: "sm" | "md" | "lg";
}

export function NovaLogo({
  className = "",
  showWordmark = true,
  showSubtitle = false,
  size = "md",
}: NovaLogoProps) {
  const canvasSize = size === "sm" ? 28 : size === "lg" ? 44 : 34;
  const textSize =
    size === "sm" ? "text-base" : size === "lg" ? "text-xl" : "text-lg";

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <span className="flex items-center justify-center rounded-xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-1">
        <NovaCompass3D size={canvasSize} />
      </span>
      {showWordmark && (
        <span className="flex flex-col leading-none">
          <span
            className={`font-semibold tracking-[0.16em] text-[var(--nova-text)] ${textSize}`}
          >
            N.O.V.A
          </span>
          {showSubtitle && (
            <span className="mt-1 text-[10px] font-medium tracking-wider text-[var(--nova-muted)]">
              Neural Orchestration &amp; Virtual Assistant
            </span>
          )}
        </span>
      )}
    </span>
  );
}

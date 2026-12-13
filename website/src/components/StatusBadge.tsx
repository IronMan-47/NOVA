import React from "react";

export type StatusKind =
  | "approved"
  | "implemented"
  | "preview"
  | "planned"
  | "published"
  | "coming-soon";

const STATUS_STYLES: Record<
  StatusKind,
  { label: string; dot: string; wrapper: string }
> = {
  approved: {
    label: "Verified",
    dot: "bg-[var(--nova-emerald)]",
    wrapper: "border-[var(--nova-emerald)]/30 bg-[var(--nova-emerald-soft)] text-[var(--nova-emerald)]",
  },
  implemented: {
    label: "Active",
    dot: "bg-[var(--nova-emerald)]",
    wrapper: "border-[var(--nova-emerald)]/25 bg-[var(--nova-emerald-soft)] text-[var(--nova-emerald)]",
  },
  preview: {
    label: "Preview",
    dot: "bg-amber-500",
    wrapper: "border-amber-500/30 bg-amber-500/10 text-amber-500",
  },
  planned: {
    label: "Compatibility",
    dot: "bg-[var(--nova-muted)]",
    wrapper: "border-[var(--nova-border)] bg-[var(--nova-glass)] text-[var(--nova-muted)]",
  },
  published: {
    label: "Latest Release",
    dot: "bg-[var(--nova-emerald)]",
    wrapper: "border-[var(--nova-emerald)]/30 bg-[var(--nova-emerald-soft)] text-[var(--nova-emerald)]",
  },
  "coming-soon": {
    label: "Direct Release",
    dot: "bg-[var(--nova-muted)]",
    wrapper: "border-[var(--nova-border)] bg-[var(--nova-glass)] text-[var(--nova-muted)]",
  },
};

interface StatusBadgeProps {
  status: StatusKind;
  customLabel?: string;
  className?: string;
}

export function StatusBadge({
  status,
  customLabel,
  className = "",
}: StatusBadgeProps) {
  const style = STATUS_STYLES[status];
  return (
    <span
      className={`nova-micro-label inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${style.wrapper} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
      <span>{customLabel ?? style.label}</span>
    </span>
  );
}

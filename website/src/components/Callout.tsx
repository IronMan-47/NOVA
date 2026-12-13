import React from "react";
import { AlertTriangle, FlaskConical, Info, Lightbulb } from "lucide-react";

type CalloutType = "info" | "warning" | "preview" | "tip";

interface CalloutProps {
  type?: CalloutType;
  title?: string;
  children: React.ReactNode;
}

const CALLOUT_CONFIG: Record<
  CalloutType,
  {
    defaultTitle: string;
    container: string;
    iconColor: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  info: {
    defaultTitle: "Note",
    container: "border-[var(--nova-border)] bg-[var(--nova-glass)]",
    iconColor: "text-[#34D399]",
    Icon: Info,
  },
  warning: {
    defaultTitle: "Important",
    container: "border-rose-500/30 bg-rose-500/[0.06]",
    iconColor: "text-rose-400",
    Icon: AlertTriangle,
  },
  preview: {
    defaultTitle: "Hardware & Runtime Note",
    container: "border-amber-400/30 bg-amber-400/[0.06]",
    iconColor: "text-amber-400",
    Icon: FlaskConical,
  },
  tip: {
    defaultTitle: "Recommendation",
    container: "border-[#34D399]/30 bg-[#34D399]/[0.06]",
    iconColor: "text-[#34D399]",
    Icon: Lightbulb,
  },
};

export function Callout({ type = "info", title, children }: CalloutProps) {
  const cfg = CALLOUT_CONFIG[type];
  const Icon = cfg.Icon;

  return (
    <aside className={`my-5 rounded-2xl border p-4 text-sm leading-relaxed ${cfg.container}`}>
      <div className="flex items-start gap-3">
        <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${cfg.iconColor}`} aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-semibold tracking-tight text-[var(--nova-text)]">
            {title ?? cfg.defaultTitle}
          </p>
          <div className="text-[var(--nova-text-secondary)] [&>p]:my-1">{children}</div>
        </div>
      </div>
    </aside>
  );
}

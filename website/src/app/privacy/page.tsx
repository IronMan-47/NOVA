import type { Metadata } from "next";
import React from "react";
import Link from "next/link";
import { Cpu, Database, Eye, Globe, Lock, ShieldCheck, Sliders } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";

export const metadata: Metadata = {
  title: "Privacy & Security Architecture",
  description:
    "Architectural overview of N.O.V.A v2.0 local Ollama inference, in-memory screen capture, DPAPI credential protection, and external integration boundaries.",
};

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
      <div className="border-b border-[var(--nova-border)] pb-8">
        <span className="nova-micro-label text-[#34D399]">
          Privacy &amp; Architecture Transparency
        </span>
        <h1 className="mt-3 text-3xl font-semibold text-[var(--nova-text)] sm:text-5xl">
          How N.O.V.A handles your data
        </h1>
        <p className="mt-4 text-base font-light leading-relaxed text-[var(--nova-muted)]">
          N.O.V.A v2.0 is architected around local-first inference, volatile in-memory perception,
          and strict OS-level credential boundaries, while transparently disclosing when optional
          external tools communicate over the network.
        </p>
      </div>

      <div className="mt-10 space-y-8">
        {/* Local Model Architecture */}
        <section className="nova-card-surface rounded-3xl p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <Cpu className="h-5 w-5 text-[#34D399]" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-[var(--nova-text)]">
                1. Loopback Model Inference &amp; Local Speech
              </h2>
            </div>
            <StatusBadge status="approved" customLabel="127.0.0.1 Loopback" />
          </div>
          <p className="mt-4 text-sm font-light leading-relaxed text-[var(--nova-muted)]">
            Core reasoning (<code>qwen3.5:4b</code>) and vision analysis (<code>qwen3-vl:8b</code>)
            connect strictly to your locally running{" "}
            <strong className="text-[var(--nova-text)]">Ollama</strong> instance on{" "}
            <code>127.0.0.1:11434</code>. Speech recognition (<code>faster-whisper</code> INT8) and
            neural speech synthesis (<code>Piper TTS</code>) run locally inside an isolated Python
            worker so prompts and voice audio never leave your hardware for core inference.
          </p>
        </section>

        {/* Local Screen Perception & Screenshot Handling */}
        <section className="nova-card-surface rounded-3xl p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <Eye className="h-5 w-5 text-[#34D399]" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-[var(--nova-text)]">
                2. User-Authorized Screen Perception
              </h2>
            </div>
            <StatusBadge status="implemented" customLabel="In-Memory Only" />
          </div>
          <ul className="mt-4 space-y-3 text-sm font-light leading-relaxed text-[var(--nova-muted)]">
            <li>
              <strong className="text-[var(--nova-text)]">Single-use capture tokens:</strong>{" "}
              Screen capture is triggered explicitly by the user rather than continuous silent
              background recording.
            </li>
            <li>
              <strong className="text-[var(--nova-text)]">Volatile memory storage:</strong> Captured
              frames stay in volatile memory for Windows OCR, UI Automation context, and{" "}
              <code>VisionAgent</code> inspection—never written to disk as screenshot files.
            </li>
          </ul>
        </section>

        {/* External Integrations */}
        <section className="nova-card-surface rounded-3xl border-amber-400/25 p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <Globe className="h-5 w-5 text-amber-400" aria-hidden="true" />
              <h2 className="text-xl font-semibold text-[var(--nova-text)]">
                3. Optional External Integrations
              </h2>
            </div>
            <StatusBadge status="preview" customLabel="Opt-In Network" />
          </div>
          <p className="mt-4 text-sm font-light leading-relaxed text-[var(--nova-muted)]">
            While core model inference and voice run locally, optional integrations transmit
            requests externally when configured and explicitly invoked:
          </p>
          <ul className="mt-3 space-y-1.5 text-sm text-[var(--nova-text-secondary)]">
            <li>• Live Web Search queries via ResearchAgent</li>
            <li>• Weather lookups</li>
            <li>• Configured external MCP tool servers</li>
            <li>• Gmail MCP integration (read-only inbox queries + confirmation-gated drafts)</li>
          </ul>
          <p className="mt-4 text-xs leading-relaxed text-amber-400/90">
            When any external integration is enabled and invoked, relevant request parameters leave
            your device to fulfill that specific query.
          </p>
        </section>

        {/* What Users Control & Local Storage */}
        <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="nova-card-surface rounded-3xl p-6">
            <div className="flex items-center gap-2.5">
              <Sliders className="h-5 w-5 text-[#34D399]" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-[var(--nova-text)]">4. Operator Control</h2>
            </div>
            <ul className="mt-4 space-y-2 text-sm font-light leading-relaxed text-[var(--nova-muted)]">
              <li>• Which local Ollama models are pulled and selected</li>
              <li>• When screen capture or perception queries occur</li>
              <li>• Whether local microphone dictation and TTS are active</li>
              <li>• Explicit confirmation before desktop mutations or drafts</li>
            </ul>
          </div>

          <div className="nova-card-surface rounded-3xl p-6">
            <div className="flex items-center gap-2.5">
              <Database className="h-5 w-5 text-[#34D399]" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-[var(--nova-text)]">
                5. Local Storage &amp; DPAPI Vault
              </h2>
            </div>
            <p className="mt-4 text-sm font-light leading-relaxed text-[var(--nova-muted)]">
              Configuration, conversation history, and user profiles are stored locally on Windows.
              Sensitive integration credentials are encrypted via Windows DPAPI{" "}
              <code>safeStorage</code>, and Ollama stores model weights in its local model
              directory.
            </p>
          </div>
        </section>

        {/* Security & Execution Boundaries */}
        <section className="nova-glass-panel rounded-3xl border-[#34D399]/25 p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 text-[#34D399]" aria-hidden="true" />
            <h2 className="text-xl font-semibold text-[var(--nova-text)]">
              6. Execution &amp; IPC Hardening
            </h2>
          </div>
          <ul className="mt-4 space-y-3 text-sm font-light leading-relaxed text-[var(--nova-muted)]">
            <li className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]" aria-hidden="true" />
              <span>
                <strong className="text-[var(--nova-text)]">Context-Isolated IPC:</strong> Renderer
                processes have no direct Node.js or filesystem access; every main-process IPC handler
                validates sender identity and input payloads.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]" aria-hidden="true" />
              <span>
                <strong className="text-[var(--nova-text)]">Fail-Closed App Control:</strong>{" "}
                <code>applicationCloser</code> verifies exact executable identity before closing
                apps, and destructive system commands never execute autonomously.
              </span>
            </li>
          </ul>
          <p className="mt-5 text-sm text-[var(--nova-muted)]">
            Review full technical details in{" "}
            <Link
              href="/docs/privacy-and-security/security-architecture"
              className="text-[#34D399] underline underline-offset-4 hover:opacity-80"
            >
              Security Architecture
            </Link>{" "}
            and{" "}
            <Link
              href="/docs/privacy-and-security/known-limitations"
              className="text-[#34D399] underline underline-offset-4 hover:opacity-80"
            >
              Operational Boundaries
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}

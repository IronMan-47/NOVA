"use client";

import React, { useState } from "react";
import { Cpu, Layers, Mic, ShieldCheck, Workflow } from "lucide-react";
import { StatusBadge } from "./StatusBadge";

type PreviewTab = "orchestration" | "models" | "companion";

export function ProductPreview() {
  const [activeTab, setActiveTab] = useState<PreviewTab>("orchestration");

  return (
    <div className="nova-glass-panel overflow-hidden rounded-[2.5rem]">
      {/* Window Chrome */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--nova-border)] bg-[var(--nova-glass)] px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--nova-border-strong)]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--nova-border-strong)]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--nova-border-strong)]" />
          </div>
          <span className="font-mono text-xs text-[var(--nova-muted)]">
            N.O.V.A Desktop — Electron + React + Three.js Workspace
          </span>
        </div>

        <StatusBadge status="published" customLabel="v2.0 Release" />
      </div>

      {/* Interactive Perspective Tabs */}
      <div
        role="tablist"
        aria-label="N.O.V.A desktop preview perspectives"
        className="flex flex-wrap gap-2 border-b border-[var(--nova-border)] px-6 py-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "orchestration"}
          onClick={() => setActiveTab("orchestration")}
          className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium transition-all duration-300 ${
            activeTab === "orchestration"
              ? "bg-[#34D399]/15 text-[#34D399] ring-1 ring-[#34D399]/40"
              : "text-[var(--nova-muted)] hover:bg-[var(--nova-glass)] hover:text-[var(--nova-text)]"
          }`}
        >
          <Workflow className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Orchestration &amp; Synthesis</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "models"}
          onClick={() => setActiveTab("models")}
          className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium transition-all duration-300 ${
            activeTab === "models"
              ? "bg-[#34D399]/15 text-[#34D399] ring-1 ring-[#34D399]/40"
              : "text-[var(--nova-muted)] hover:bg-[var(--nova-glass)] hover:text-[var(--nova-text)]"
          }`}
        >
          <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Local Models &amp; Voice</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "companion"}
          onClick={() => setActiveTab("companion")}
          className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium transition-all duration-300 ${
            activeTab === "companion"
              ? "bg-[#34D399]/15 text-[#34D399] ring-1 ring-[#34D399]/40"
              : "text-[var(--nova-muted)] hover:bg-[var(--nova-glass)] hover:text-[var(--nova-text)]"
          }`}
        >
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          <span>3D Companion &amp; Onboarding</span>
        </button>
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 gap-6 p-6 lg:grid-cols-12 lg:p-8">
        <div className="rounded-3xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-5 lg:col-span-4">
          <div className="flex items-center justify-between border-b border-[var(--nova-border)] pb-3">
            <span className="nova-micro-label text-[var(--nova-muted)]">Active Subsystems</span>
            <span className="font-mono text-[11px] text-[#34D399]">5 Layers</span>
          </div>
          <ul className="mt-4 space-y-2.5 text-xs">
            <li className="flex items-center justify-between rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] px-3.5 py-2.5">
              <span className="text-[var(--nova-text)]">ModelManager &amp; Ollama</span>
              <StatusBadge status="approved" customLabel="Local" />
            </li>
            <li className="flex items-center justify-between rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] px-3.5 py-2.5">
              <span className="text-[var(--nova-text)]">Perception &amp; Vision</span>
              <StatusBadge status="implemented" customLabel="In-Memory" />
            </li>
            <li className="flex items-center justify-between rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] px-3.5 py-2.5">
              <span className="text-[var(--nova-text)]">MasterOrchestrator</span>
              <StatusBadge status="implemented" customLabel="Sequential" />
            </li>
            <li className="flex items-center justify-between rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] px-3.5 py-2.5">
              <span className="text-[var(--nova-text)]">3D Core, Widget &amp; STT</span>
              <StatusBadge status="approved" customLabel="Active" />
            </li>
          </ul>
          <p className="mt-4 text-[11px] font-light leading-relaxed text-[var(--nova-muted)]">
            Interactive architecture overview mirroring the Windows desktop runtime. Browse actual
            desktop captures in the Showcase Gallery.
          </p>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-6 lg:col-span-8">
          {activeTab === "orchestration" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-lg font-semibold text-[var(--nova-text)]">
                    Validated Task Planning &amp; Specialist Agents
                  </h3>
                  <p className="mt-1 text-xs font-light text-[var(--nova-muted)]">
                    Routes requests through MasterOrchestrator, sequential specialist agents,
                    ResponseSynthesizer, and ConversationManager.
                  </p>
                </div>
                <StatusBadge status="approved" customLabel="Deterministic" />
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-4">
                  <div className="nova-micro-label text-[#34D399]">Active Specialist Agents</div>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--nova-text-secondary)]">
                    <code>VisionAgent</code>, <code>DesktopContextAgent</code>, and{" "}
                    <code>ResearchAgent</code> execute sequentially with partial-result handling and
                    request-scoped cancellation.
                  </p>
                </div>
                <div className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-4">
                  <div className="nova-micro-label text-[var(--nova-muted)]">
                    Explicit Safety Boundaries
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--nova-text-secondary)]">
                    Destructive operations require manual confirmation and never execute
                    autonomously. Execution status and warnings remain transparent at every step.
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === "models" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-lg font-semibold text-[var(--nova-text)]">
                    Local Ollama Models &amp; Voice Pipeline
                  </h3>
                  <p className="mt-1 text-xs font-light text-[var(--nova-muted)]">
                    Loopback intelligence routing on 127.0.0.1:11434 paired with local speech
                    recognition and neural synthesis.
                  </p>
                </div>
                <StatusBadge status="approved" customLabel="Loopback Only" />
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] px-4 py-3 text-xs">
                  <div>
                    <span className="font-mono font-semibold text-[#34D399]">qwen3.5:4b</span>
                    <span className="ml-2 text-[var(--nova-muted)]">
                      Default local reasoning model (Ollama)
                    </span>
                  </div>
                  <StatusBadge status="approved" customLabel="Text" />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] px-4 py-3 text-xs">
                  <div>
                    <span className="font-mono font-semibold text-[var(--nova-text)]">
                      qwen3-vl:8b
                    </span>
                    <span className="ml-2 text-[var(--nova-muted)]">
                      Local vision model (dedicated GPU recommended)
                    </span>
                  </div>
                  <StatusBadge status="implemented" customLabel="Vision" />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] px-4 py-3 text-xs">
                  <div className="flex items-center gap-2">
                    <Mic className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
                    <span className="text-[var(--nova-text-secondary)]">
                      <code>faster-whisper</code> INT8 STT + <code>Piper TTS</code> worker
                    </span>
                  </div>
                  <StatusBadge status="approved" customLabel="Isolated" />
                </div>
              </div>
            </div>
          )}

          {activeTab === "companion" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-lg font-semibold text-[var(--nova-text)]">
                    3D Holographic Core, Floating Widget &amp; Onboarding
                  </h3>
                  <p className="mt-1 text-xs font-light text-[var(--nova-muted)]">
                    Dedicated Windows workspace powered by WebGL nova-orb.glb and local profile
                    calibration.
                  </p>
                </div>
                <StatusBadge status="approved" customLabel="v2.0 UI" />
              </div>

              <div className="rounded-2xl border border-[#34D399]/25 bg-[#34D399]/[0.06] p-4 text-xs leading-relaxed text-[var(--nova-text-secondary)]">
                <div className="flex items-start gap-3">
                  <ShieldCheck
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]"
                    aria-hidden="true"
                  />
                  <div>
                    <strong className="font-semibold text-[var(--nova-text)]">
                      Guided Local Onboarding &amp; Separation:
                    </strong>{" "}
                    First-launch setup walks through local profile creation, Ollama{" "}
                    <code>/api/tags</code> readiness checks, and visual theme selection while
                    keeping host diagnostics and external integrations cleanly separated.
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nova-border)] pt-4 text-[11px] text-[var(--nova-muted)]">
            <span>Context-isolated Electron IPC + DPAPI credential protection</span>
            <span className="font-mono">Windows 10 / 11 (x64)</span>
          </div>
        </div>
      </div>
    </div>
  );
}

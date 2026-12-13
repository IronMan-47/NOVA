"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  Cpu,
  Eye,
  Lock,
  Mail,
  MemoryStick,
  Mic,
  ShieldCheck,
  Terminal,
  Workflow,
} from "lucide-react";

type ScenarioId = "chat" | "vision" | "voice-mcp" | "desktop-control";
type HardwareTierId = "8gb-cpu" | "16gb-gpu";

interface PipelineScenario {
  id: ScenarioId;
  label: string;
  samplePrompt: string;
  routeSteps: string[];
  modelUsed: string;
  ramEstimateGb: number;
  vramNote: string;
  networkScope: string;
  permissionGate: string;
  outputMode: string;
  icon: React.ComponentType<{ className?: string }>;
}

const SCENARIOS: PipelineScenario[] = [
  {
    id: "chat",
    label: "Local Reasoning",
    samplePrompt: "Summarize the trade-offs between sequential and parallel task queues.",
    routeSteps: ["IntentClassifier", "Direct Ollama", "StreamingChannelParser", "Response"],
    modelUsed: "qwen3.5:4b (Loopback)",
    ramEstimateGb: 3.4,
    vramNote: "CPU AVX2 or GPU offload supported",
    networkScope: "0 KB outbound · Loopback 127.0.0.1:11434 only",
    permissionGate: "Automatic local execution (no system mutation)",
    outputMode: "Streaming written text + optional Piper TTS voice summary",
    icon: Terminal,
  },
  {
    id: "vision",
    label: "Screen Analysis",
    samplePrompt: "Inspect the error dialog on my active VS Code window.",
    routeSteps: ["Capture Consent", "Single-Use captureId", "VisionAgent", "qwen3-vl:8b"],
    modelUsed: "qwen3-vl:8b (Vision)",
    ramEstimateGb: 6.0,
    vramNote: "Recommended: 6–8 GB+ NVIDIA VRAM",
    networkScope: "0 KB outbound · In-memory frame cleared after pass",
    permissionGate: "Requires explicit capture trigger & single-use captureId",
    outputMode: "Synthesized diagnostic explanation + warnings",
    icon: Eye,
  },
  {
    id: "voice-mcp",
    label: "Voice + Gmail Draft",
    samplePrompt: "Find threads from client about Thursday's build and draft a reply.",
    routeSteps: ["faster-whisper STT", "MasterOrchestrator", "Gmail MCP", "Draft Gate"],
    modelUsed: "faster-whisper + qwen3.5:4b",
    ramEstimateGb: 4.1,
    vramNote: "INT8 CPU speech + loopback reasoning",
    networkScope: "Explicit Google OAuth read/draft call only",
    permissionGate: "Read-only query + Human Confirmation required to save draft",
    outputMode: "Thread summary + confirmation prompt before creating draft",
    icon: Mail,
  },
  {
    id: "desktop-control",
    label: "App Control",
    samplePrompt: "Open Visual Studio Code and close Notepad safely.",
    routeSteps: ["DesktopRouter", "AppRegistry", "Fail-Closed Guard", "Windows IPC"],
    modelUsed: "Deterministic Router (0 LLM tokens)",
    ramEstimateGb: 0.4,
    vramNote: "Native OS process check (< 50 ms)",
    networkScope: "0 KB outbound · Strictly local OS process API",
    permissionGate: "Close actions verify exact executable identity first",
    outputMode: "Immediate confirmation + unsaved-changes safety preservation",
    icon: Cpu,
  },
];

const HARDWARE_TIERS: Array<{
  id: HardwareTierId;
  label: string;
  totalRamGb: number;
  note: string;
}> = [
  {
    id: "8gb-cpu",
    label: "8 GB RAM · CPU Mode",
    totalRamGb: 8,
    note: "Ideal for qwen3.5:4b chat, voice dictation, and OS control",
  },
  {
    id: "16gb-gpu",
    label: "16 GB RAM · Dedicated GPU",
    totalRamGb: 16,
    note: "Recommended headroom for concurrent vision (qwen3-vl:8b) + multitasking",
  },
];

export function NovaPipelineSimulator() {
  const [scenarioId, setScenarioId] = useState<ScenarioId>("vision");
  const [tierId, setTierId] = useState<HardwareTierId>("16gb-gpu");

  const active = SCENARIOS.find((s) => s.id === scenarioId) ?? SCENARIOS[0];
  const tier = HARDWARE_TIERS.find((t) => t.id === tierId) ?? HARDWARE_TIERS[1];
  const Icon = active.icon;

  const estimatedTotalGb = +(active.ramEstimateGb + 0.9).toFixed(1);
  const utilizationPct = Math.min(94, Math.round((estimatedTotalGb / tier.totalRamGb) * 100));
  const isTightOn8Gb = tier.id === "8gb-cpu" && active.id === "vision";

  return (
    <div className="nova-glass-panel rounded-[2.5rem] p-6 sm:p-8 lg:p-10">
      {/* Control Strip */}
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--nova-border)] pb-6 lg:flex-row lg:items-center">
        <div>
          <span className="nova-micro-label text-[var(--nova-emerald)]">
            Interactive Execution Simulator
          </span>
          <h3 className="mt-1.5 text-2xl font-semibold text-[var(--nova-text)] sm:text-3xl">
            Inspect every hop before running on your PC
          </h3>
        </div>

        {/* Hardware Profile Toggle */}
        <div
          role="group"
          aria-label="Hardware profile selector"
          className="inline-flex flex-wrap rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] p-1"
        >
          {HARDWARE_TIERS.map((hw) => (
            <button
              key={hw.id}
              type="button"
              onClick={() => setTierId(hw.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-300 ${
                tierId === hw.id
                  ? "bg-[var(--nova-solid-bg)] text-[var(--nova-solid-text)] shadow-sm"
                  : "text-[var(--nova-muted)] hover:text-[var(--nova-text)]"
              }`}
            >
              {hw.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scenario Selector Chips */}
      <div
        role="tablist"
        aria-label="Workflow scenario selector"
        className="mt-6 flex flex-wrap gap-2.5"
      >
        {SCENARIOS.map((item) => {
          const ItemIcon = item.icon;
          const selected = item.id === scenarioId;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setScenarioId(item.id)}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-medium transition-all duration-300 ${
                selected
                  ? "border-[var(--nova-emerald)]/50 bg-[var(--nova-emerald-soft)] text-[var(--nova-emerald)]"
                  : "border-[var(--nova-border)] bg-[var(--nova-glass)] text-[var(--nova-muted)] hover:border-[var(--nova-border-strong)] hover:text-[var(--nova-text)]"
              }`}
            >
              <ItemIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Split: Route Transit Ticket + Dark Obsidian Resource Micro-Widget */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Request Route Transit Card */}
        <div className="flex flex-col justify-between rounded-3xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-6 lg:col-span-8">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="nova-micro-label text-[var(--nova-muted)]">
                Simulated Command Path
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nova-emerald)]/30 bg-[var(--nova-emerald-soft)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--nova-emerald)]">
                <Icon className="h-3 w-3" aria-hidden="true" />
                <span>{active.modelUsed}</span>
              </span>
            </div>

            <div className="mt-4 rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-code-bg)] px-4 py-3 font-mono text-xs text-zinc-200">
              <span className="text-[#34D399]">&gt;</span> &ldquo;{active.samplePrompt}&rdquo;
            </div>

            {/* Boarding-Pass Style Sequential Route Hop Strip */}
            <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {active.routeSteps.map((step, idx) => (
                <div
                  key={step}
                  className="relative flex flex-col justify-between rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-surface-card)] p-3.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold text-[var(--nova-emerald)]">
                      0{idx + 1}
                    </span>
                    {idx < active.routeSteps.length - 1 ? (
                      <ArrowRight
                        className="h-3 w-3 text-[var(--nova-muted)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <ShieldCheck
                        className="h-3.5 w-3.5 text-[var(--nova-emerald)]"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <div className="mt-2 text-xs font-semibold text-[var(--nova-text)]">
                    {step}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 border-t border-[var(--nova-border)] pt-5 sm:grid-cols-2">
            <div className="flex items-start gap-2.5 text-xs">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nova-emerald)]" aria-hidden="true" />
              <div>
                <div className="font-medium text-[var(--nova-text)]">Permission Boundary</div>
                <div className="mt-0.5 font-light text-[var(--nova-muted)]">
                  {active.permissionGate}
                </div>
              </div>
            </div>
            <div className="flex items-start gap-2.5 text-xs">
              <Workflow
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nova-emerald)]"
                aria-hidden="true"
              />
              <div>
                <div className="font-medium text-[var(--nova-text)]">Network &amp; Output</div>
                <div className="mt-0.5 font-light text-[var(--nova-muted)]">
                  {active.networkScope}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Dark Obsidian Memory & Thermal Envelope Micro-Widget */}
        <div className="flex flex-col justify-between rounded-3xl border border-white/10 bg-[#09090B] p-6 text-white shadow-xl lg:col-span-4">
          <div>
            <div className="flex items-center justify-between">
              <span className="nova-micro-label text-[#34D399]">Memory Footprint</span>
              <MemoryStick className="h-4 w-4 text-[#34D399]" aria-hidden="true" />
            </div>

            <div className="mt-4 flex items-baseline gap-2">
              <span className="text-4xl font-semibold tracking-[-0.04em] text-white">
                ~{estimatedTotalGb} GB
              </span>
              <span className="font-mono text-xs text-zinc-400">
                / {tier.totalRamGb} GB RAM
              </span>
            </div>

            <p className="mt-2 text-xs font-light leading-relaxed text-zinc-400">
              {active.vramNote}
            </p>

            {/* Allocation Bar */}
            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between font-mono text-[11px] text-zinc-400">
                <span>Est. Active Pressure</span>
                <span className={isTightOn8Gb ? "text-amber-400" : "text-[#34D399]"}>
                  {utilizationPct}% ({isTightOn8Gb ? "Tight on 8 GB" : "Comfortable"})
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    isTightOn8Gb ? "bg-amber-400" : "bg-[#34D399]"
                  }`}
                  style={{ width: `${utilizationPct}%` }}
                />
              </div>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-xs">
            <div className="flex items-center gap-2 font-medium text-zinc-200">
              <Mic className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
              <span>Expected Deliverable</span>
            </div>
            <p className="mt-1.5 font-light leading-relaxed text-zinc-400">
              {active.outputMode}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

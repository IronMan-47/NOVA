"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Cpu,
  Layers,
  Lock,
  Monitor,
  ShieldCheck,
  Workflow,
} from "lucide-react";

interface ArchitectureLayer {
  id: string;
  layerNumber: string;
  title: string;
  tagline: string;
  boundary: string;
  modules: string[];
  details: string;
  docHref: string;
  icon: React.ComponentType<{ className?: string }>;
}

const LAYERS: ArchitectureLayer[] = [
  {
    id: "presentation",
    layerNumber: "LAYER 01",
    title: "Presentation & 3D Surface",
    tagline: "Electron renderer, WebGL nova-orb.glb companion, and floating desktop HUD",
    boundary: "Context-isolated renderer with zero Node.js or raw filesystem access",
    modules: [
      "Electron Renderer",
      "Three.js nova-orb.glb",
      "Floating Companion Widget",
      "Local Onboarding & Profile Setup",
    ],
    details:
      "Renders the full-screen assistant workspace, compact side-by-side mode, and floating desktop orb. Guides first-time users through local profile setup and Ollama readiness verification.",
    docHref: "/docs/developer-documentation/electron-main-and-renderer-architecture",
    icon: Monitor,
  },
  {
    id: "orchestration",
    layerNumber: "LAYER 02",
    title: "Orchestration & Planning Engine",
    tagline: "MasterOrchestrator, TaskPlanner, SequentialPlanExecutor, and ResponseSynthesizer",
    boundary: "Single-queue CPU scheduler with request-scoped AbortController cancellation",
    modules: [
      "MasterOrchestrator",
      "TaskPlanner",
      "SequentialPlanExecutor",
      "ResponseSynthesizer",
    ],
    details:
      "Classifies intent deterministically, validates bounded 1–4 step execution plans, runs specialists sequentially, and merges verified findings into dual-channel spoken and written output.",
    docHref: "/docs/developer-documentation/master-orchestrator-and-planning",
    icon: Workflow,
  },
  {
    id: "specialists",
    layerNumber: "LAYER 03",
    title: "Domain Specialists & Permissions",
    tagline: "DesktopContextAgent, VisionAgent, ResearchAgent, and App Launcher/Closer",
    boundary: "Single-use capture tokens and explicit confirmation gates for mutations",
    modules: [
      "DesktopContextAgent",
      "VisionAgent (Capture Token)",
      "ResearchAgent (Weather & Web)",
      "Windows App Launcher / Closer",
    ],
    details:
      "Each specialist operates within a strict read-only or confirmation-gated scope. Screen frames stay in volatile memory with single-use capture IDs; destructive actions never run autonomously.",
    docHref: "/docs/developer-documentation/specialist-agents",
    icon: Layers,
  },
  {
    id: "intelligence",
    layerNumber: "LAYER 04",
    title: "Local Intelligence & Speech Pipeline",
    tagline: "ModelManager to loopback Ollama plus isolated faster-whisper and Piper TTS",
    boundary: "Loopback 127.0.0.1:11434 enforcement with isolated Python speech worker",
    modules: [
      "ModelManager",
      "Ollama 127.0.0.1:11434",
      "qwen3.5:4b & qwen3-vl:8b",
      "faster-whisper INT8 + Piper TTS",
    ],
    details:
      "Routes text inference to qwen3.5:4b and vision reasoning to qwen3-vl:8b via local Ollama. Speech recognition and neural voice synthesis execute locally inside an isolated Python runtime.",
    docHref: "/docs/developer-documentation/voice-runtime-architecture",
    icon: Cpu,
  },
  {
    id: "security",
    layerNumber: "LAYER 05",
    title: "Security & Credential Boundary",
    tagline: "Context-isolated IPC, fail-closed applicationCloser, DPAPI vault, and Gmail MCP",
    boundary: "Windows DPAPI safeStorage encryption and fail-closed process identity matching",
    modules: [
      "Context-Isolated IPC",
      "Fail-Closed applicationCloser",
      "Windows DPAPI safeStorage",
      "Read-Only Gmail MCP + Drafts",
    ],
    details:
      "Validates every IPC payload at the main-process boundary, rejects fuzzy process termination, encrypts local secrets via Windows DPAPI, and gates email drafts behind explicit user approval.",
    docHref: "/docs/developer-documentation/ipc-security",
    icon: Lock,
  },
];

export function ArchitectureLayers() {
  const [selectedId, setSelectedId] = useState<string>(LAYERS[0].id);
  const active = LAYERS.find((l) => l.id === selectedId) ?? LAYERS[0];
  const ActiveIcon = active.icon;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Interactive Layer Stack */}
      <div className="space-y-3 lg:col-span-5" role="tablist" aria-label="N.O.V.A 5-layer architecture">
        {LAYERS.map((layer) => {
          const Icon = layer.icon;
          const isSelected = layer.id === selectedId;
          return (
            <button
              key={layer.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedId(layer.id)}
              className={`w-full rounded-2xl border p-4 text-left transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399] ${
                isSelected
                  ? "border-[#34D399]/50 bg-[var(--nova-glass-hover)] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                  : "border-[var(--nova-border)] bg-[var(--nova-glass)] hover:border-[var(--nova-border-strong)] hover:bg-[var(--nova-glass-hover)]"
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                      isSelected
                        ? "border-[#34D399]/40 bg-[#34D399]/15 text-[#34D399]"
                        : "border-[var(--nova-border)] bg-[var(--nova-glass)] text-[var(--nova-muted)]"
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <div className="nova-micro-label text-[#34D399]">{layer.layerNumber}</div>
                    <div className="mt-1 text-sm font-semibold text-[var(--nova-text)]">
                      {layer.title}
                    </div>
                  </div>
                </div>
                <span
                  className={`h-2 w-2 rounded-full transition-colors ${
                    isSelected ? "bg-[#34D399]" : "bg-[var(--nova-border-strong)]"
                  }`}
                  aria-hidden="true"
                />
              </div>
            </button>
          );
        })}
      </div>

      {/* Right Selected Layer Detail Panel */}
      <div className="nova-glass-panel flex flex-col justify-between rounded-3xl p-6 sm:p-8 lg:col-span-7">
        <div className="space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--nova-border)] pb-5">
            <div className="flex items-start gap-3.5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#34D399]/35 bg-[#34D399]/10 text-[#34D399]">
                <ActiveIcon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <div className="nova-micro-label text-[#34D399]">{active.layerNumber}</div>
                <h3 className="mt-1.5 text-2xl font-semibold text-[var(--nova-text)]">
                  {active.title}
                </h3>
                <p className="mt-1.5 text-sm font-light text-[var(--nova-muted)]">
                  {active.tagline}
                </p>
              </div>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-[var(--nova-text-secondary)]">
            {active.details}
          </p>

          <div>
            <div className="nova-micro-label mb-3 text-[var(--nova-muted)]">
              Core Components
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {active.modules.map((mod) => (
                <div
                  key={mod}
                  className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] px-3.5 py-2.5 font-mono text-xs text-[var(--nova-text)]"
                >
                  {mod}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[#34D399]/25 bg-[#34D399]/[0.06] p-4">
            <div className="flex items-start gap-2.5">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]"
                aria-hidden="true"
              />
              <div>
                <div className="nova-micro-label text-[#34D399]">Trust Boundary</div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--nova-text-secondary)]">
                  {active.boundary}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between border-t border-[var(--nova-border)] pt-5">
          <span className="nova-micro-label text-[var(--nova-muted)]">
            Local-First Desktop Stack
          </span>
          <Link
            href={active.docHref}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#34D399] transition-opacity hover:opacity-80"
          >
            <span>Inspect Layer Specification</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}

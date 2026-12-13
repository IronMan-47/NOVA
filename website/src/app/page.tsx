import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Cpu,
  Download,
  Eye,
  Globe,
  KeyRound,
  Layers,
  Lock,
  Mic,
  Monitor,
  ShieldCheck,
  Sparkles,
  Workflow,
} from "lucide-react";
import { ArchitectureLayers } from "@/components/ArchitectureLayers";
import { ContactSection } from "@/components/ContactSection";
import { NovaCompass3D } from "@/components/NovaCompass3D";
import { NovaPipelineSimulator } from "@/components/NovaPipelineSimulator";
import { ProductPreview } from "@/components/ProductPreview";
import { StatusBadge } from "@/components/StatusBadge";

const TICKER_ITEMS = [
  { label: "Inference Boundary", detail: "Loopback 127.0.0.1:11434 · Zero cloud prompt telemetry" },
  { label: "Reasoning & Vision", detail: "qwen3.5:4b default chat + qwen3-vl:8b single-use capture" },
  { label: "Local Speech", detail: "faster-whisper INT8 recognition + Piper neural synthesis" },
  { label: "Credential Safety", detail: "Windows DPAPI safeStorage + read-only Gmail MCP drafts" },
  { label: "Engineering HQ", detail: "Built in Bhopal, Madhya Pradesh, India · Direct support" },
];

const ENGINEERING_PRINCIPLES = [
  {
    index: "01",
    tag: "LOCAL SOVEREIGNTY",
    title: "Your machine stays the source of truth",
    description:
      "Prompts, conversation history, personal learning profiles, and screen pixels stay on local disk or volatile memory—never routed to hosted wrappers.",
  },
  {
    index: "02",
    tag: "BOUNDED PLANNING",
    title: "Inspectable sequential orchestration",
    description:
      "Instead of unconstrained agent loops, TaskPlanner builds validated 1–4 step plans executed sequentially with real-time progress and request-scoped cancellation.",
  },
  {
    index: "03",
    tag: "FAIL-CLOSED SAFETY",
    title: "Explicit consent before every external action",
    description:
      "Vision capture requires user initiation, app closing verifies executable identity, and Gmail MCP defaults strictly to read-only access plus human-confirmed drafts.",
  },
];

interface CapabilityItem {
  title: string;
  badge: string;
  description: string;
  bullets: string[];
  icon: React.ComponentType<{ className?: string }>;
  docHref: string;
}

const CAPABILITIES: CapabilityItem[] = [
  {
    title: "Desktop Intelligence & Vision",
    badge: "In-Memory Perception",
    description:
      "Understands user-authorized desktop context through Windows screen capture, WinRT OCR, UI Automation, and local Qwen3-VL vision analysis.",
    bullets: [
      "Single-use capture token triggered explicitly by the user",
      "Windows.Media.Ocr extraction & structured UI Automation tree",
      "Qwen3-VL 8B local vision pipeline via Ollama loopback",
    ],
    icon: Eye,
    docHref: "/docs/user-guide/screen-perception",
  },
  {
    title: "MasterOrchestrator & Specialist Agents",
    badge: "Deterministic Plans",
    description:
      "Classifies intent deterministically, validates bounded task plans, and executes domain specialists sequentially inside ChatService.",
    bullets: [
      "TaskPlanner & SequentialPlanExecutor with AbortController cancellation",
      "VisionAgent, DesktopContextAgent, and ResearchAgent",
      "Deterministic ResponseSynthesizer with transparent fallback",
    ],
    icon: Workflow,
    docHref: "/docs/developer-documentation/master-orchestrator-and-planning",
  },
  {
    title: "3D Core, Floating Companion & Onboarding",
    badge: "Spatial Workspace",
    description:
      "Interactive WebGL nova-orb.glb companion embedded across the main workspace, compact floating orb widget, and first-launch setup.",
    bullets: [
      "Shared nova-orb.glb Three.js core with WebGL resilience",
      "Always-accessible circular desktop orb & expandable quick-action HUD",
      "Local profile calibration & Ollama /api/tags readiness checks",
    ],
    icon: Cpu,
    docHref: "/gallery",
  },
  {
    title: "Local Voice & Dual-Channel Synthesis",
    badge: "Isolated Speech",
    description:
      "Isolated Python faster-whisper STT and Piper TTS runtime wired directly into the chat composer and companion voice bar.",
    bullets: [
      "Composer dictation via faster-whisper INT8 (never auto-sends)",
      "Dual-channel spoken and written synthesis via ResponseSynthesizer",
      "127.0.0.1 loopback Ollama routing (qwen3.5:4b default)",
    ],
    icon: Mic,
    docHref: "/docs/user-guide/voice-interaction",
  },
];

const SECURITY_GUARANTEES = [
  {
    title: "Loopback-Only Local Inference",
    tag: "127.0.0.1:11434",
    description:
      "ModelManager routes reasoning (qwen3.5:4b) and vision (qwen3-vl:8b) strictly to your local Ollama instance without remote LLM telemetry.",
    icon: Lock,
  },
  {
    title: "Volatile In-Memory Perception",
    tag: "Single-Use Token",
    description:
      "Screen frames are captured only on explicit user action, bound to a single-use captureId, and discarded from memory rather than written to disk.",
    icon: Monitor,
  },
  {
    title: "Confirmation-Gated Actions & DPAPI",
    tag: "Fail-Closed IPC",
    description:
      "Context-isolated IPC, fail-closed applicationCloser process matching, Windows DPAPI safeStorage encryption, and user-approved email drafts.",
    icon: KeyRound,
  },
  {
    title: "Explicit External Boundaries",
    tag: "Transparent Network",
    description:
      "Optional tools—Live Web Search, Weather, and read-only Gmail MCP—only communicate externally when configured and explicitly invoked.",
    icon: Globe,
  },
];

export default function HomePage() {
  return (
    <div className="relative pb-12">
      {/* REFERENCE HERO SECTION */}
      <section className="px-3 pt-4 sm:px-6 lg:px-8">
        <div className="nova-hero-container relative mx-auto flex min-h-[84svh] max-w-7xl flex-col justify-between overflow-hidden rounded-[2.5rem] border px-6 py-10 shadow-2xl transition-colors duration-300 sm:px-12 sm:py-14 lg:px-16 lg:py-16">
          {/* Dark Mode Atmospheric Curved Mesh Wave Backdrop */}
          <div
            className="nova-hero-dark-waves pointer-events-none absolute inset-0 overflow-hidden"
            aria-hidden="true"
          >
            <div
              className="absolute -top-24 -left-24 h-[520px] w-[520px] rounded-full opacity-55 blur-3xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(168, 85, 32, 0.55) 0%, rgba(120, 53, 15, 0.18) 55%, transparent 75%)",
              }}
            />
            <div
              className="absolute -top-20 right-[-8%] h-[620px] w-[620px] rounded-full opacity-60 blur-3xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(109, 40, 217, 0.52) 0%, rgba(76, 29, 149, 0.22) 55%, transparent 75%)",
              }}
            />
            <div
              className="absolute -bottom-28 left-[-6%] h-[500px] w-[600px] rounded-full opacity-60 blur-3xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(13, 148, 136, 0.52) 0%, rgba(16, 185, 129, 0.18) 55%, transparent 75%)",
              }}
            />

            <svg
              viewBox="0 0 1440 820"
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full"
            >
              <defs>
                <linearGradient id="novaWaveAmber" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#9A4E1C" stopOpacity="0.48" />
                  <stop offset="55%" stopColor="#5B21B6" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#000000" stopOpacity="0.05" />
                </linearGradient>
                <linearGradient id="novaWaveViolet" x1="100%" y1="0%" x2="10%" y2="100%">
                  <stop offset="0%" stopColor="#6D28D9" stopOpacity="0.52" />
                  <stop offset="55%" stopColor="#31105E" stopOpacity="0.38" />
                  <stop offset="100%" stopColor="#000000" stopOpacity="0.1" />
                </linearGradient>
                <linearGradient id="novaWaveTeal" x1="0%" y1="100%" x2="80%" y2="20%">
                  <stop offset="0%" stopColor="#0F766E" stopOpacity="0.64" />
                  <stop offset="48%" stopColor="#115E59" stopOpacity="0.38" />
                  <stop offset="100%" stopColor="#042F2E" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              <path
                d="M0,210 C280,185 490,340 810,295 C1090,255 1280,120 1440,85 L1440,0 L0,0 Z"
                fill="url(#novaWaveAmber)"
              />
              <path
                d="M0,455 C260,360 520,255 830,335 C1110,405 1280,290 1440,195 L1440,820 L0,820 Z"
                fill="url(#novaWaveViolet)"
              />
              <path
                d="M0,445 C290,320 510,515 785,685 C965,795 1190,820 1440,820 L0,820 Z"
                fill="url(#novaWaveTeal)"
              />
              <path
                d="M0,445 C290,320 510,515 785,685 C965,795 1190,820 1440,820"
                fill="none"
                stroke="rgba(52, 211, 153, 0.14)"
                strokeWidth="1.2"
              />
            </svg>
          </div>

          {/* Light Mode Atmospheric Daylight Mesh Wave Backdrop */}
          <div
            className="nova-hero-light-waves pointer-events-none absolute inset-0 overflow-hidden"
            aria-hidden="true"
          >
            <div
              className="absolute -top-24 -left-24 h-[520px] w-[520px] rounded-full opacity-70 blur-3xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(253, 230, 138, 0.45) 0%, rgba(254, 243, 199, 0.18) 55%, transparent 75%)",
              }}
            />
            <div
              className="absolute -top-20 right-[-8%] h-[620px] w-[620px] rounded-full opacity-65 blur-3xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(196, 181, 253, 0.42) 0%, rgba(221, 214, 254, 0.2) 55%, transparent 75%)",
              }}
            />
            <div
              className="absolute -bottom-28 left-[-6%] h-[500px] w-[600px] rounded-full opacity-65 blur-3xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(110, 231, 183, 0.45) 0%, rgba(167, 243, 208, 0.2) 55%, transparent 75%)",
              }}
            />

            <svg
              viewBox="0 0 1440 820"
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full"
            >
              <defs>
                <linearGradient id="novaLightWaveSand" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.34" />
                  <stop offset="55%" stopColor="#E9D5FF" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.05" />
                </linearGradient>
                <linearGradient id="novaLightWaveLavender" x1="100%" y1="0%" x2="10%" y2="100%">
                  <stop offset="0%" stopColor="#DDD6FE" stopOpacity="0.46" />
                  <stop offset="55%" stopColor="#E4E4E7" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.08" />
                </linearGradient>
                <linearGradient id="novaLightWaveMint" x1="0%" y1="100%" x2="80%" y2="20%">
                  <stop offset="0%" stopColor="#A7F3D0" stopOpacity="0.52" />
                  <stop offset="48%" stopColor="#D1FAE5" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="#F4F4F5" stopOpacity="0.04" />
                </linearGradient>
              </defs>

              <path
                d="M0,210 C280,185 490,340 810,295 C1090,255 1280,120 1440,85 L1440,0 L0,0 Z"
                fill="url(#novaLightWaveSand)"
              />
              <path
                d="M0,455 C260,360 520,255 830,335 C1110,405 1280,290 1440,195 L1440,820 L0,820 Z"
                fill="url(#novaLightWaveLavender)"
              />
              <path
                d="M0,445 C290,320 510,515 785,685 C965,795 1190,820 1440,820 L0,820 Z"
                fill="url(#novaLightWaveMint)"
              />
              <path
                d="M0,445 C290,320 510,515 785,685 C965,795 1190,820 1440,820"
                fill="none"
                stroke="rgba(5, 150, 105, 0.22)"
                strokeWidth="1.4"
              />
            </svg>
          </div>

          {/* Oversized Subtle Background Wordmark */}
          <div
            className="pointer-events-none absolute inset-x-0 top-1/2 flex -translate-y-1/2 items-center justify-center overflow-hidden"
            aria-hidden="true"
          >
            <span
              className="select-none text-[13vw] font-bold tracking-[-0.04em] sm:text-[135px] lg:text-[175px]"
              style={{ color: "var(--nova-hero-watermark)" }}
            >
              INTELLIGENCE
            </span>
          </div>

          {/* Top Spacer to balance vertical composition */}
          <div className="relative z-10 pt-6 sm:pt-10" />

          {/* Main Left-Aligned Hero Foreground */}
          <div className="relative z-10 grid grid-cols-1 items-end gap-10 lg:grid-cols-12">
            <div className="nova-fade-in-up space-y-6 lg:col-span-7">
              <div
                className="inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 backdrop-blur-md"
                style={{
                  backgroundColor: "var(--nova-hero-pill-bg)",
                  borderColor: "var(--nova-hero-pill-border)",
                }}
              >
                <span className="h-2 w-2 rounded-full bg-[var(--nova-emerald)]" aria-hidden="true" />
                <span
                  className="nova-micro-label"
                  style={{ color: "var(--nova-hero-pill-text)" }}
                >
                  V2.0 NOW AVAILABLE
                </span>
              </div>

              <h1
                className="max-w-[14ch] text-5xl font-semibold tracking-[-0.05em] leading-[1.05] sm:text-6xl lg:text-[4.5rem]"
                style={{ color: "var(--nova-hero-heading)" }}
              >
                Intelligence at the speed of{" "}
                <span style={{ color: "var(--nova-hero-heading-muted)" }}>thought.</span>
              </h1>

              <p
                className="max-w-[52ch] text-base font-light leading-relaxed sm:text-lg"
                style={{ color: "var(--nova-hero-body)" }}
              >
                Your local-first AI assistant for Windows. Run private Ollama reasoning,
                user-authorized desktop perception, and isolated voice workflows inside one unified
                workspace.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <Link
                  href="/download"
                  className="nova-interactive-pill inline-flex items-center gap-3 rounded-full bg-[var(--nova-solid-bg)] py-2.5 pl-6 pr-2.5 text-sm font-semibold text-[var(--nova-solid-text)] shadow-lg"
                >
                  <span>Download N.O.V.A</span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--nova-solid-icon-bg)] text-[var(--nova-solid-icon-text)]">
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </Link>

                <Link
                  href="/#architecture"
                  className="nova-interactive-pill inline-flex items-center gap-2 rounded-full border px-6 py-3.5 text-sm font-medium backdrop-blur-md"
                  style={{
                    backgroundColor: "var(--nova-hero-card-bg)",
                    borderColor: "var(--nova-hero-pill-border)",
                    color: "var(--nova-hero-heading)",
                  }}
                >
                  <span>Explore Architecture</span>
                </Link>
              </div>
            </div>

            {/* Bottom-Right Compact Glass Highlight Cards */}
            <div
              className="nova-fade-in-up flex flex-col gap-3.5 sm:flex-row lg:col-span-5 lg:flex-col lg:items-end"
              style={{ animationDelay: "120ms" }}
            >
              <div
                className="w-full max-w-[300px] rounded-2xl border p-5 backdrop-blur-[20px] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-all duration-300"
                style={{
                  backgroundColor: "var(--nova-hero-card-bg)",
                  borderColor: "var(--nova-hero-card-border)",
                }}
              >
                <div className="flex items-start justify-between">
                  <span
                    className="text-3xl font-semibold tracking-[-0.04em]"
                    style={{ color: "var(--nova-hero-heading)" }}
                  >
                    100%
                  </span>
                  <ShieldCheck className="h-4 w-4 text-[var(--nova-emerald)]" aria-hidden="true" />
                </div>
                <p
                  className="mt-2 text-xs font-light leading-relaxed"
                  style={{ color: "var(--nova-hero-body)" }}
                >
                  Local Ollama inference on loopback 127.0.0.1 with zero cloud prompt telemetry.
                </p>
              </div>

              <div
                className="w-full max-w-[300px] rounded-2xl border p-5 backdrop-blur-[20px] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-all duration-300"
                style={{
                  backgroundColor: "var(--nova-hero-card-bg)",
                  borderColor: "var(--nova-hero-card-border)",
                }}
              >
                <div className="flex items-start justify-between">
                  <span
                    className="text-3xl font-semibold tracking-[-0.04em]"
                    style={{ color: "var(--nova-hero-heading)" }}
                  >
                    5 Layers
                  </span>
                  <Layers className="h-4 w-4 text-[var(--nova-emerald)]" aria-hidden="true" />
                </div>
                <p
                  className="mt-2 text-xs font-light leading-relaxed"
                  style={{ color: "var(--nova-hero-body)" }}
                >
                  Deterministic planning, specialist agents, isolated speech, and DPAPI key vault.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SUBTLE RUNTIME TELEMETRY TICKER */}
      <div
        aria-label="Key N.O.V.A runtime specifications"
        className="mx-auto mt-6 max-w-7xl px-3 sm:px-6 lg:px-8"
      >
        <div className="nova-glass-pill overflow-hidden rounded-full py-2.5">
          <div className="nova-ticker-track items-center gap-8 px-6 text-xs">
            {[...TICKER_ITEMS, ...TICKER_ITEMS].map((item, idx) => (
              <div key={`${item.label}-${idx}`} className="flex shrink-0 items-center gap-2.5">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--nova-emerald)]" aria-hidden="true" />
                <span className="font-semibold text-[var(--nova-text)]">{item.label}</span>
                <span className="text-[var(--nova-muted)]">{item.detail}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* EDITORIAL 3-PILLAR ARCHITECTURAL STRIP (01 / 02 / 03) */}
      <section className="mx-auto max-w-7xl px-4 pt-20 sm:px-6 sm:pt-24 lg:px-8">
        <div className="grid grid-cols-1 items-end gap-6 border-b border-[var(--nova-border)] pb-8 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <span className="nova-micro-label text-[var(--nova-emerald)]">Design Philosophy</span>
            <h2 className="mt-3 text-3xl font-semibold text-[var(--nova-text)] sm:text-5xl">
              Built for what stays under your control.
            </h2>
          </div>
          <p className="text-sm font-light leading-relaxed text-[var(--nova-muted)] lg:col-span-5">
            Every layer of N.O.V.A separates user interface rendering from privileged OS actions,
            local inference scheduling, and encrypted Windows credential storage.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
          {ENGINEERING_PRINCIPLES.map((item) => (
            <div
              key={item.index}
              className="nova-card-surface flex flex-col justify-between rounded-3xl p-6 sm:p-7"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-[var(--nova-emerald)]">
                  {item.index}
                </span>
                <span className="nova-micro-label text-[var(--nova-muted)]">{item.tag}</span>
              </div>
              <div className="mt-5">
                <h3 className="text-xl font-semibold text-[var(--nova-text)]">{item.title}</h3>
                <p className="mt-2.5 text-sm font-light leading-relaxed text-[var(--nova-muted)]">
                  {item.description}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* INTERACTIVE 3D COMPASS & WORKSPACE SHOWCASE */}
      <section id="showcase" className="mx-auto max-w-7xl px-4 pt-20 sm:px-6 sm:pt-24 lg:px-8">
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
          <div className="nova-glass-panel rounded-[2.5rem] p-6 sm:p-8 lg:col-span-5">
            <div className="flex items-center justify-between border-b border-[var(--nova-border)] pb-4">
              <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--nova-text)]">
                <span className="h-2 w-2 rounded-full bg-[#34D399]" aria-hidden="true" />
                <span>N.O.V.A Spatial Core</span>
              </span>
              <span className="nova-micro-label text-[var(--nova-muted)]">Drag to orbit</span>
            </div>

            <div className="relative my-6 flex items-center justify-center py-2">
              <div
                className="pointer-events-none absolute h-52 w-52 rounded-full border border-[#34D399]/15"
                aria-hidden="true"
              />
              <div
                className="pointer-events-none absolute h-68 w-68 rounded-full border border-[var(--nova-border)]"
                aria-hidden="true"
              />
              <NovaCompass3D size={210} interactive />
            </div>

            <div className="grid grid-cols-3 gap-2 border-t border-[var(--nova-border)] pt-4 text-center font-mono text-[10px]">
              <div className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] px-2 py-2.5">
                <div className="text-[var(--nova-emerald)]">127.0.0.1</div>
                <div className="mt-0.5 text-[var(--nova-muted)]">Loopback</div>
              </div>
              <div className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] px-2 py-2.5">
                <div className="text-[var(--nova-emerald)]">DPAPI</div>
                <div className="mt-0.5 text-[var(--nova-muted)]">Key Vault</div>
              </div>
              <div className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] px-2 py-2.5">
                <div className="text-[var(--nova-text)]">Single-Use</div>
                <div className="mt-0.5 text-[var(--nova-muted)]">Capture ID</div>
              </div>
            </div>
          </div>

          <div className="space-y-6 lg:col-span-7">
            <span className="nova-micro-label text-[var(--nova-emerald)]">Interactive Product Surface</span>
            <h2 className="text-3xl font-semibold text-[var(--nova-text)] sm:text-5xl">
              Built for focus, transparent by design.
            </h2>
            <p className="max-w-[56ch] text-base font-light leading-relaxed text-[var(--nova-muted)]">
              Switch seamlessly between the full desktop command center, compact split-screen
              companion, and floating 3D orb widget—while inspecting real-time model routing and
              subsystem health.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/gallery"
                className="nova-interactive-pill inline-flex items-center gap-2 rounded-full bg-[var(--nova-solid-bg)] px-6 py-3 text-xs font-semibold text-[var(--nova-solid-text)]"
              >
                <span>Open Live Desktop Gallery</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Link
                href="/docs/user-guide/understanding-the-nova-interface"
                className="nova-glass-pill nova-interactive-pill inline-flex items-center gap-2 rounded-full px-6 py-3 text-xs font-medium text-[var(--nova-text)]"
              >
                <span>Workspace Guide</span>
              </Link>
            </div>
          </div>
        </div>

        <div className="mt-10">
          <ProductPreview />
        </div>
      </section>

      {/* CAPABILITIES SECTION */}
      <section id="capabilities" className="mx-auto max-w-7xl px-4 pt-24 sm:px-6 sm:pt-28 lg:px-8">
        <div className="max-w-2xl">
          <span className="nova-micro-label text-[var(--nova-emerald)]">Core Capabilities</span>
          <h2 className="mt-3 text-3xl font-semibold text-[var(--nova-text)] sm:text-5xl">
            From desktop perception to deterministic execution.
          </h2>
          <p className="mt-4 text-base font-light leading-relaxed text-[var(--nova-muted)]">
            Every subsystem runs cleanly inside N.O.V.A v2.0 with explicit permission gates,
            request-scoped cancellation, and local-first intelligence.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2">
          {CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <article
                key={cap.title}
                className="nova-card-surface flex flex-col justify-between rounded-3xl p-6 sm:p-8"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-[#34D399]/30 bg-[#34D399]/10 text-[var(--nova-emerald)]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <StatusBadge status="approved" customLabel={cap.badge} />
                  </div>

                  <h3 className="mt-6 text-2xl font-semibold text-[var(--nova-text)]">
                    {cap.title}
                  </h3>
                  <p className="mt-2.5 text-sm font-light leading-relaxed text-[var(--nova-muted)]">
                    {cap.description}
                  </p>

                  <ul className="mt-5 space-y-2.5 text-sm text-[var(--nova-text-secondary)]">
                    {cap.bullets.map((bullet) => (
                      <li key={bullet} className="flex items-start gap-2.5">
                        <span
                          className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#34D399]"
                          aria-hidden="true"
                        />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-6 border-t border-[var(--nova-border)] pt-4">
                  <Link
                    href={cap.docHref}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--nova-emerald)] transition-opacity hover:opacity-80"
                  >
                    <span>Read specification</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* 5-LAYER PRODUCT ARCHITECTURE SECTION */}
      <section id="architecture" className="mx-auto max-w-7xl px-4 pt-24 sm:px-6 sm:pt-28 lg:px-8">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <span className="nova-micro-label text-[var(--nova-emerald)]">System Architecture</span>
            <h2 className="mt-3 text-3xl font-semibold text-[var(--nova-text)] sm:text-5xl">
              Five isolated layers from 3D surface to DPAPI vault.
            </h2>
            <p className="mt-4 text-base font-light leading-relaxed text-[var(--nova-muted)]">
              Inspect how N.O.V.A separates presentation, deterministic planning, domain
              specialists, local AI/speech runtimes, and strict OS credential boundaries.
            </p>
          </div>
          <Link
            href="/docs/developer-documentation/project-architecture"
            className="nova-glass-pill nova-interactive-pill inline-flex shrink-0 items-center gap-2 rounded-full px-5 py-2.5 text-xs font-medium text-[var(--nova-text)]"
          >
            <span>Full Architecture Docs</span>
            <ArrowRight className="h-3.5 w-3.5 text-[var(--nova-emerald)]" aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-10">
          <ArchitectureLayers />
        </div>
      </section>

      {/* SECURITY & DEPLOYMENT GUARANTEES SECTION */}
      <section
        id="security-guarantees"
        className="mx-auto max-w-7xl px-4 pt-24 sm:px-6 sm:pt-28 lg:px-8"
      >
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <span className="nova-micro-label text-[var(--nova-emerald)]">
              Security &amp; Deployment Guarantees
            </span>
            <h2 className="mt-3 text-3xl font-semibold text-[var(--nova-text)] sm:text-5xl">
              Local-first privacy without hidden network behavior.
            </h2>
            <p className="mt-4 text-base font-light leading-relaxed text-[var(--nova-muted)]">
              Core reasoning, screen perception, and speech pipelines stay on your machine, while
              external tools disclose network activity clearly and require explicit confirmation
              for mutations.
            </p>
          </div>
          <Link
            href="/privacy"
            className="nova-glass-pill nova-interactive-pill inline-flex shrink-0 items-center gap-2 rounded-full px-5 py-2.5 text-xs font-medium text-[var(--nova-text)]"
          >
            <ShieldCheck className="h-4 w-4 text-[var(--nova-emerald)]" aria-hidden="true" />
            <span>Privacy Architecture</span>
          </Link>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
          {SECURITY_GUARANTEES.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="nova-card-surface flex flex-col justify-between rounded-3xl p-6 sm:p-7"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-2xl border border-[#34D399]/30 bg-[#34D399]/10 text-[var(--nova-emerald)]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span className="rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] px-3 py-1 font-mono text-[11px] text-[var(--nova-muted)]">
                    {item.tag}
                  </span>
                </div>
                <h3 className="mt-5 text-xl font-semibold text-[var(--nova-text)]">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm font-light leading-relaxed text-[var(--nova-muted)]">
                  {item.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* INTERACTIVE PIPELINE & MEMORY SIMULATOR */}
      <section id="pipeline" className="mx-auto max-w-7xl px-4 pt-24 sm:px-6 sm:pt-28 lg:px-8">
        <NovaPipelineSimulator />
      </section>

      <ContactSection />

      {/* BOTTOM CTA */}
      <section className="mx-auto max-w-5xl px-4 pt-24 pb-8 sm:px-6 lg:px-8">
        <div className="nova-glass-panel rounded-[2.5rem] p-8 text-center sm:p-14">
          <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[#34D399]/30 bg-[#34D399]/10 text-[var(--nova-emerald)]">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-6 text-3xl font-semibold text-[var(--nova-text)] sm:text-5xl">
            Deploy N.O.V.A v2.0 on Windows.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-base font-light leading-relaxed text-[var(--nova-muted)]">
            Download the installer or portable build, connect local Ollama models, and run private
            multi-agent assistance directly on your hardware.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/download"
              className="nova-interactive-pill inline-flex items-center gap-2.5 rounded-full bg-[var(--nova-solid-bg)] py-2.5 pl-6 pr-2.5 text-sm font-semibold text-[var(--nova-solid-text)]"
            >
              <span>Download Center</span>
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--nova-solid-icon-bg)] text-[var(--nova-solid-icon-text)]">
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </Link>
            <Link
              href="/docs/getting-started/installing-local-models"
              className="nova-glass-pill nova-interactive-pill inline-flex items-center gap-2 rounded-full px-6 py-3.5 text-sm font-medium text-[var(--nova-text)]"
            >
              <span>Ollama Setup Guide</span>
              <ArrowRight className="h-4 w-4 text-[var(--nova-emerald)]" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

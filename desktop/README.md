# N.O.V.A — Neural Orchestration and Virtual Assistant (`v2.0.0`)

**N.O.V.A** is a local-first Windows desktop AI assistant built with Electron, React, TypeScript, Three.js, local Ollama inference, and an isolated Python speech runtime. It combines contextual desktop perception, deterministic multi-agent orchestration, and a 3D orbital interface without requiring cloud accounts or sending personal telemetry.

> 🌐 **Official Website & Download Portal:** [https://nova-one-bay.vercel.app](https://nova-one-bay.vercel.app)

---

## Core Capabilities

- **3D Interactive Core:** Renders the animated N.O.V.A orbital GLB model (`src/assets/nova-orb.glb`) through Three.js `GLTFLoader`, synchronized across the fullscreen Assistant workspace, compact HUD, onboarding wizard, and circular floating desktop companion.
- **First-Launch Local Setup Wizard:** Registers a local profile tied to the current Windows account, verifies local Ollama health (`127.0.0.1:11434/api/version`), checks exact installed models (`127.0.0.1:11434/api/tags`), and guides missing model pulls cleanly inside the app.
- **Multi-Surface Workspace:** Switches seamlessly between the Compact Floating Orb, expandable HUD capsule (draggable, corner-dockable, push-to-talk dictation), Compact Split Mode (`Ctrl+Shift+Space`), and Fullscreen Workspace (`Assistant`, `Sessions`, `Profile`, `Integrations`, `Diagnostics`, `Settings`).
- **Bounded Orchestration & Vision:** Connects `ModelManager` (`OllamaEngine` & `OpenAICompatibleEngine`), user-authorized screen perception (WinRT OCR, UI Automation, screen diff, `qwen3-vl:8b`), `MasterOrchestrator` (`IntentClassifier`, `TaskPlanner`, `SequentialPlanExecutor`, specialist agents, `ResponseSynthesizer`), safe Windows app launch/close (`WM_CLOSE` only), Gmail MCP (read-only queries & confirmation-gated drafts), Open-Meteo weather, live search grounding (keys encrypted via Windows DPAPI `safeStorage`), and local voice I/O (`faster-whisper` EN/HI/Auto STT + `Piper` TTS).

---

## Architecture Overview

```text
desktop/
├── electron/                  # Sandboxed main process, IPC validation & local services
│   ├── main.ts                # Window manager, security headers & service lifecycle
│   ├── preload.ts             # Typed contextBridge API boundary
│   ├── onboardingManager.ts   # First-launch registration & legacy data preservation
│   ├── appPaths.ts            # Local user-data resolution & non-destructive migration
│   ├── intelligence/          # ModelManager, CapabilityRegistry, Ollama & OpenAI-compatible engines
│   ├── orchestrator/          # MasterOrchestrator, IntentClassifier, TaskPlanner, Agents & Synthesizer
│   ├── perception/            # Screen capture, Windows OCR/UIA helpers, live viewer & vision service
│   ├── mcp/                   # MCP client host, server registry & DPAPI credential vault
│   ├── voiceRuntimeManager.ts # Stdio lifecycle manager for Python speech worker
│   └── voiceWorker.py         # Isolated Piper TTS & faster-whisper STT runtime
├── src/
│   ├── assets/nova-orb.glb    # N.O.V.A animated 3D GLB model
│   ├── components/
│   │   ├── orb/               # NovaOrb3D, shared GLB loader cache & WebGL fallback
│   │   ├── onboarding/        # Local setup & Ollama readiness wizard
│   │   ├── widget/            # Translucent floating desktop companion
│   │   ├── compact/           # Compact HUD view
│   │   ├── fullscreen/        # Assistant, Sessions, Profile, Integrations, Diagnostics, Settings
│   │   └── chat/              # ChatHistory, ChatMessage, ChatInput, OrchestrationActivity
│   ├── services/              # ChatService, ConversationManager, PersonalContextService, VoiceService, ThemeService
│   └── types/                 # Shared TypeScript contracts
├── voice-worker/
│   └── requirements.txt       # Python runtime packages (faster-whisper, piper-tts, numpy)
├── scripts/                   # Vite/esbuild build tools & voice runtime setup helpers
└── tests/                     # Automated Vitest verification suite
```

---

## Technology Stack

- **Desktop & Security:** Electron 45 (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`)
- **UI & 3D Graphics:** React 19, TypeScript, Vite 8, Three.js (`GLTFLoader`)
- **Local AI Inference:** Ollama (`http://127.0.0.1:11434`), OpenAI-compatible local servers (`llama.cpp`, `vLLM`, `LM Studio`)
- **Voice Runtime:** Python 3.11+ JSON-stdio subprocess (`faster-whisper` small INT8 CPU + `piper-tts` `en_US-lessac-medium`)
- **Verification & Packaging:** Vitest, TypeScript (`tsc --noEmit`), `esbuild`, `electron-builder` (Windows x64 NSIS & Portable)

---

## System Requirements & Prerequisites

| Specification | Minimum (Text Chat & Control) | Recommended (Vision, Agents & Voice) |
| :--- | :--- | :--- |
| **Operating System** | Windows 10 (64-bit, Build 19041+) / Windows 11 | Windows 11 (64-bit x64) |
| **System Memory (RAM)** | **8 GB RAM** | **16 GB+ RAM** |
| **Processor / GPU** | 64-bit Quad-Core CPU (AVX2) | Multi-core CPU + optional **6–8 GB+ NVIDIA VRAM** |
| **Disk Space** | **6 GB free SSD** | **15 GB+ free NVMe/SSD** |
| **Local Runtime** | [Ollama for Windows](https://ollama.com/download/windows) (`127.0.0.1:11434`), Node.js 20+, Python 3.11+ | Same + Windows Microphone for voice STT |

### Local Ollama Models

Model weights are pulled locally via Ollama and are never committed to Git or bundled inside installers:

```powershell
# Required default reasoning model (~3.4 GB)
ollama pull qwen3.5:4b

# Optional vision & screen analysis model (~6.0 GB)
ollama pull qwen3-vl:8b
```

---

## Developer Setup (Clean Source Checkout)

1. **Install Node.js dependencies:**
   ```powershell
   npm install
   ```

2. **Create and populate the Python voice-worker virtual environment:**
   ```powershell
   python -m venv voice-worker\.venv
   .\voice-worker\.venv\Scripts\pip.exe install -r voice-worker\requirements.txt
   ```
   *(Optional full voice model bootstrap into `%LOCALAPPDATA%\NOVA\voice-runtime`: run `.\scripts\setup-voice-runtime.ps1`.)*

3. **Verify Ollama is running locally (`http://127.0.0.1:11434`):**
   ```powershell
   ollama list
   ```

4. **Launch in development mode:**
   ```powershell
   npm start
   ```

---

## Verification, Build & Packaging

```powershell
# TypeScript validation
npm run typecheck

# Full automated test suite
npm test

# Production Vite + Electron build (outputs to dist/ and dist-electron/)
npm run build

# Build Windows NSIS Setup & Portable executables into release/ (gitignored)
npm run package
```

---

## Security & Privacy Boundaries

- **Sandboxed Renderer Isolation:** Context isolation enabled, Node integration disabled, strict CSP (`default-src 'self'`), and Zod/schema validation on all IPC channels (`electron/validation.ts`).
- **Loopback AI Boundary:** Local Ollama requests are enforced strictly on loopback addresses (`127.0.0.1`, `localhost`, `[::1]`).
- **Explicit Capture & Mic Consent:** Screen capture uses ephemeral single-use tokens (`cap-*`) only upon explicit user action; no silent background screen or audio capture occurs.
- **Local Data & DPAPI Encryption:** User profiles (`%LOCALAPPDATA%\NOVA\profile.json`), conversation storage, and optional API/OAuth credentials (encrypted via Electron DPAPI `safeStorage`) remain strictly on your device.

---

## Support & Headquarters

- **Engineering Headquarters:** Bhopal, Madhya Pradesh, India (`Mon–Sat, 10:00–19:00 IST`)
- **Email:** [iron10man20@gmail.com](mailto:iron10man20@gmail.com)
- **Known Scope Notes:** Desktop control, WinRT OCR, and UI Automation target Windows x64; code-execution automation is disabled in `v2.0.0` releases; Three.js + `GLTFLoader` splits into its own vendor chunk alongside the UI bundle.

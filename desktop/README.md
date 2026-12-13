# NOVA — Neural Orchestration and Virtual Assistant

NOVA is a local-first Windows desktop AI assistant built with Electron, React, TypeScript, Three.js, Ollama, and an isolated Python speech runtime. It prioritizes privacy, transparent capability boundaries, local execution, and desktop workflow integration without requiring cloud accounts or sending personal telemetry.

---

## Product Overview

- **3D Interactive Core:** Renders the supplied animated NOVA 3D asset (`src/assets/nova-orb.glb` with embedded `NOVA_OrbitalCycle`) via Three.js `GLTFLoader`, synced across the fullscreen Assistant hero, compact HUD, onboarding wizard, and circular floating desktop companion.
- **First-Launch Local Setup Wizard:** Cleanly registers a local profile on the current Windows user account, verifies local Ollama availability (`127.0.0.1:11434/api/version`), checks exact installed models (`127.0.0.1:11434/api/tags`), and lets users copy pull commands or confirm downloads inside the app.
- **Multi-Surface Workspace:** Supports circular Compact Floating Orb & expandable HUD capsule widget (draggable, corner-dockable, click-through outside the orb, quick prompt & local voice dictation), Compact HUD (`Ctrl+Shift+Space`), and Fullscreen Cockpit (`Assistant`, `Sessions`, `Profile`, `Integrations`, `Diagnostics`, `Settings`).
- **Local Orchestration & Perception:** Integrates `ModelManager` (`OllamaEngine` & `OpenAICompatibleEngine`), Windows perception (`PerceptionService`, WinRT OCR, UI Automation, screen diff, `VisionAnalysisService` with `qwen3-vl:8b`), `MasterOrchestrator` (`IntentClassifier`, `TaskPlanner`, `SequentialPlanExecutor`, specialist agents, `ResponseSynthesizer`), safe Windows app launching/closing (`WM_CLOSE` only), Gmail MCP (read & confirmed draft only), Open-Meteo weather, live search grounding (optional keys stored via Electron DPAPI `safeStorage`), and local voice (`faster-whisper` STT EN/HI/Auto + Piper TTS).

---

## Architecture Overview

```text
NOVA/
├── electron/                  # Electron main process, window manager, IPC & local engines
│   ├── main.ts                # Sandboxed BrowserWindow, IPC validation & service lifecycle
│   ├── preload.ts             # Typed contextBridge API surface
│   ├── onboardingManager.ts   # First-launch registration state & AURA migration detection
│   ├── appPaths.ts            # Non-destructive AURA -> NOVA data preservation helpers
│   ├── intelligence/          # ModelManager, CapabilityRegistry, OllamaEngine, OpenAICompatibleEngine
│   ├── orchestrator/          # MasterOrchestrator, IntentClassifier, TaskPlanner, SequentialPlanExecutor, Agents, ResponseSynthesizer
│   ├── perception/            # Screen capture, Windows OCR/UIA helpers, live viewer & vision service
│   ├── mcp/                   # MCP client host, server registry & Electron safeStorage credentials
│   ├── voiceRuntimeManager.ts # Spawns and manages stdio Python voice worker
│   └── voiceWorker.py         # Local Piper TTS & faster-whisper STT worker
├── src/
│   ├── assets/nova-orb.glb    # Supplied NOVA animated 3D GLB model
│   ├── components/
│   │   ├── orb/               # NovaOrb3D, shared novaGlbLoader cache & fallback renderer
│   │   ├── onboarding/        # 6-step First-Launch Onboarding Wizard
│   │   ├── widget/            # Translucent floating desktop widget
│   │   ├── compact/           # Compact HUD panel
│   │   ├── fullscreen/        # Assistant, Sessions, Profile, Integrations, Diagnostics, Settings
│   │   └── chat/              # ChatHistory, ChatMessage, ChatInput, OrchestrationActivity
│   ├── services/              # ChatService, ConversationManager, PersonalContextService, VoiceService, ThemeService
│   └── types/                 # Shared TypeScript contracts
├── voice-worker/
│   └── requirements.txt       # Python runtime dependencies (faster-whisper, piper-tts, numpy)
├── scripts/                   # Vite/esbuild build helpers, icon generator & voice runtime setup
└── tests/                     # Vitest automated verification suite
```

---

## Technology Stack

- **Desktop & Security:** Electron 45 (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`)
- **Frontend & 3D:** React 19, TypeScript, Vite 8, Three.js (`GLTFLoader`)
- **Local AI Inference:** Ollama (`http://127.0.0.1:11434`), OpenAI-compatible local servers (`llama.cpp`, `vLLM`, `LM Studio`)
- **Voice Runtime:** Python 3.11+ subprocess via JSON stdio (`faster-whisper` small INT8 CPU + `piper-tts` `en_US-lessac-medium`)
- **Testing & Packaging:** Vitest, TypeScript (`tsc --noEmit`), `esbuild`, `electron-builder` (NSIS + Portable x64)

---

## Prerequisites

1. **Windows 10 or Windows 11 (64-bit)** (Windows helpers use PowerShell, DWM/desktopCapturer, WinRT OCR, and `WM_CLOSE`).
2. **Node.js 20+** and **npm**.
3. **Python 3.11 or 3.12 (64-bit)** for local speech-to-text and text-to-speech.
4. **Ollama for Windows:** [https://ollama.com/download/windows](https://ollama.com/download/windows)

### Required & Optional Local Ollama Models

Model weights are downloaded locally via Ollama and are never committed to Git:

```powershell
# Required default text & chat model
ollama pull qwen3.5:4b

# Optional vision intelligence model (for desktop screenshot & UI analysis)
ollama pull qwen3-vl:8b
```

---

## Developer Setup (Clean Source Checkout)

> Note: This workflow is for developers running or building NOVA from source. End users receive pre-built Windows installers separately.

1. **Install Node.js dependencies:**
   ```powershell
   npm install
   ```

2. **Create and populate the Python voice-worker virtual environment:**
   ```powershell
   python -m venv voice-worker\.venv
   .\voice-worker\.venv\Scripts\pip.exe install -r voice-worker\requirements.txt
   ```
   *(Optional full setup script that also downloads the Piper ONNX voice & `faster-whisper` small model cache into `%LOCALAPPDATA%\NOVA\voice-runtime`: run `.\scripts\setup-voice-runtime.ps1`.)*

3. **Verify Ollama is running locally (`http://127.0.0.1:11434`):**
   ```powershell
   ollama list
   ```

4. **Launch NOVA in development mode (Vite HMR + compiled Electron main/preload):**
   ```powershell
   npm start
   ```
   *(Alias: `npm run dev`.)*

---

## Testing, Build & Packaging Commands

```powershell
# TypeScript static validation
npm run typecheck

# Full automated Vitest suite
npm test

# Production frontend + Electron main/preload build (outputs to dist/ and dist-electron/)
npm run build

# Build Windows NSIS Setup & Portable executables locally into release/ (gitignored)
npm run package
```

---

## Security & Privacy Architecture

- **Renderer Isolation:** Electron runs with `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, strict CSP (`default-src 'self'`), and schema-validated IPC in `electron/validation.ts`.
- **Loopback-Only AI Boundary:** Local Ollama requests are enforced strictly on loopback addresses (`127.0.0.1`, `localhost`, `[::1]`).
- **Explicit Capture & Microphone Consent:** Screen capture requires explicit user confirmation and uses ephemeral in-memory single-use tokens (`cap-*`); no continuous screen or microphone recording occurs.
- **Local-First User Data:** User profiles (`%LOCALAPPDATA%\NOVA\profile.json`), settings, conversations (`localStorage`), and encrypted API/OAuth tokens (Electron DPAPI `safeStorage`) stay strictly on the user's machine. Legacy `%LOCALAPPDATA%\AURA\` user data is preserved non-destructively on upgrades without shipping developer profile data in the repository.

---

## Current Development Status & Known Limitations

- **Milestone Scope:** M1–M3.5 are completed and approved; M3.6 (First-Launch Onboarding, NOVA Rebrand, Three.js `nova-orb.glb` Rendering, Floating Widget & Diagnostics/Integrations UI refinements) is implemented and packaged locally, with independent final M3.6 review and interactive GUI verification pending.
- **Platform Support:** Windows-only for desktop application control, WinRT OCR, UI Automation, and PowerShell setup scripts.
- **Packaging & Release Status:** This repository contains source code only; binaries in `release/` are excluded via `.gitignore` and public installer distribution is outside source repository setup.
- **Bundle Note:** Three.js + `GLTFLoader` increases the main renderer bundle (`dist/assets/`) above Vite's 500 kB advisory warning threshold.

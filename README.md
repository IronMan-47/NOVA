<div align="center">

# N.O.V.A — Neural Orchestration and Virtual Assistant

**A local-first AI desktop workspace for Windows paired with a modern Next.js distribution & documentation portal.**

[![Version](https://img.shields.io/badge/Version-v2.0.0-10B981?style=flat-square)](https://github.com/IronMan-47/NOVA/releases)
[![Website](https://img.shields.io/badge/Website-nova--one--bay.vercel.app-000000?style=flat-square&logo=vercel)](https://nova-one-bay.vercel.app)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011%20(x64)-18181B?style=flat-square&logo=windows)](https://nova-one-bay.vercel.app/download)
[![Inference](https://img.shields.io/badge/Inference-Ollama%20127.0.0.1-34D399?style=flat-square)](https://ollama.com/download/windows)

[**Live Website**](https://nova-one-bay.vercel.app) · [**Download for Windows**](https://nova-one-bay.vercel.app/download) · [**Product Showcase**](https://nova-one-bay.vercel.app/gallery) · [**Documentation**](https://nova-one-bay.vercel.app/docs) · [**Privacy Architecture**](https://nova-one-bay.vercel.app/privacy)

</div>

---

## Overview

**N.O.V.A (2.0.0)** unifies local Ollama language/vision models, user-authorized Windows desktop perception, isolated speech recognition & synthesis, bounded multi-agent planning, and a Three.js interactive 3D companion inside one privacy-first desktop application—zero cloud accounts, zero hidden background telemetry.

This repository contains both the **Windows Desktop Software** (desktop/) and the **Official Web Platform & Documentation** (website/).

---

## 5-Layer Architecture

`	ext
┌─────────────────────────────────────────────────────────────────────────────┐
│ 1. PRESENTATION & 3D SURFACE                                                │
│    Electron Sandbox · React 19 · Three.js (nova-orb.glb) · Floating Widget   │
├─────────────────────────────────────────────────────────────────────────────┤
│ 2. ORCHESTRATION & PLANNING ENGINE                                          │
│    IntentClassifier · TaskPlanner (1–4 steps) · SequentialPlanExecutor       │
│    ResponseSynthesizer (dual-channel written + voice summary output)        │
├─────────────────────────────────────────────────────────────────────────────┤
│ 3. DOMAIN SPECIALISTS & PERMISSION GATES                                    │
│    DesktopContextAgent · VisionAgent (single-use captureId) · ResearchAgent │
│    Fail-Closed Windows App Launcher / Closer (exact process verification)   │
├─────────────────────────────────────────────────────────────────────────────┤
│ 4. LOCAL INTELLIGENCE & ISOLATED SPEECH RUNTIME                             │
│    ModelManager -> Ollama (127.0.0.1:11434 · qwen3.5:4b / qwen3-vl:8b)      │
│    Python Speech Worker -> faster-whisper (INT8 STT) + Piper (Neural TTS)   │
├─────────────────────────────────────────────────────────────────────────────┤
│ 5. SECURITY & CREDENTIAL BOUNDARY                                           │
│    Context-Isolated IPC · Windows DPAPI safeStorage · Read-Only Gmail MCP   │
└─────────────────────────────────────────────────────────────────────────────┘
`

---

## Repository Structure

| Folder | Stack | Description |
| :--- | :--- | :--- |
| [**desktop/**](./desktop) | Electron 45 · React 19 · TypeScript · Three.js · Python 3.11 · Vitest | Full Windows x64 AI assistant, 3D orbital core (
ova-orb.glb), floating widget, perception engine, orchestrator, voice runtime, and packaging scripts. |
| [**website/**](./website) | Next.js 16 · React 19 · Tailwind CSS v4 · MDX · Vercel | Production website deployed at [
ova-one-bay.vercel.app](https://nova-one-bay.vercel.app) with interactive pipeline/memory simulator, 5-layer architecture explorer, download gate, gallery, and docs. |

---

## System Requirements & Prerequisites

> **Important:** Neither NOVA-Setup.exe nor NOVA-Portable.exe bundles Ollama or neural model weights. Install **[Ollama for Windows](https://ollama.com/download/windows)** locally (http://127.0.0.1:11434) before using local AI models.

| Requirement | Minimum (Chat & OS Control) | Recommended (Vision, Agents & Voice) |
| :--- | :--- | :--- |
| **Operating System** | Windows 10 (64-bit, Build 19041+) or Windows 11 | Windows 11 (64-bit x64) |
| **Memory (RAM)** | **8 GB RAM** | **16 GB+ System RAM** |
| **Processor / GPU** | Modern x64 Quad-Core CPU (AVX2) | Multi-core CPU + optional **6–8 GB+ NVIDIA VRAM** |
| **Disk Space** | **6 GB free SSD** | **15 GB+ free NVMe / SSD** |
| **Local Models** | ollama pull qwen3.5:4b (~3.4 GB) | Add ollama pull qwen3-vl:8b (~6.0 GB) |

---

## Getting Started

### Option A — End Users (Windows Installers)
1. Install **[Ollama for Windows](https://ollama.com/download/windows)** and pull the default model:
   `powershell
   ollama pull qwen3.5:4b
   # Optional for screen vision analysis:
   ollama pull qwen3-vl:8b
   `
2. Visit **[nova-one-bay.vercel.app/download](https://nova-one-bay.vercel.app/download)** or **[GitHub Releases](https://github.com/IronMan-47/NOVA/releases)** to download **NOVA-Setup.exe** or **NOVA-Portable.exe**.
3. Complete first-launch local profile onboarding and Ollama verification inside N.O.V.A.

---

### Option B — Desktop Developers (desktop/)

**Prerequisites:** Windows 10/11 (x64), Node.js 20+, Python 3.11+, Ollama running on 127.0.0.1:11434.

`powershell
cd desktop
npm install

# Create isolated Python virtual environment for faster-whisper + Piper TTS
python -m venv voice-worker\.venv
.\voice-worker\.venv\Scripts\pip.exe install -r voice-worker\requirements.txt

# Launch Vite HMR + compiled Electron app
npm start
`

**Verification, Build & Installer Packaging:**
`powershell
npm run typecheck   # TypeScript validation
npm test            # Full Vitest verification suite
npm run build       # Production Vite + Electron build (dist/ & dist-electron/)
npm run package     # Packages NOVA-Setup.exe & NOVA-Portable.exe into release/
`

---

### Option C — Website & Vercel Deployment (website/)

`powershell
cd website
npm install
npm run dev         # Local server at http://localhost:3000
`

**Deploying on Vercel:**
1. Import **IronMan-47/NOVA** in Vercel and set **Root Directory** to **website**.
2. Add environment variables in Vercel Project Settings as needed:
   - NEXT_PUBLIC_GITHUB_OWNER=IronMan-47
   - NEXT_PUBLIC_GITHUB_REPO=NOVA
   - GITHUB_RELEASE_TOKEN *(optional server-only PAT for higher GitHub Releases API rate limits)*
3. Upload NOVA-Setup.exe and NOVA-Portable.exe to **[GitHub Releases](https://github.com/IronMan-47/NOVA/releases)** so /download serves direct artifact downloads and SHA-256 verification automatically.

---

## Security & Privacy Guarantees

- **Strict Loopback Inference:** Ollama connections are restricted to 127.0.0.1, localhost, and [::1].
- **Single-Use Capture Tokens:** Screen perception never runs silently; captures stay in volatile memory with ephemeral single-use captureId tokens.
- **Process Sandboxing & IPC Validation:** Electron runs with contextIsolation: true, sandbox: true, 
odeIntegration: false, and strict payload validation at the main-process boundary.
- **Fail-Closed OS Actions:** Destructive prompts require manual confirmation; app closing verifies exact executable identity (WM_CLOSE only).
- **Encrypted Credentials:** Optional Google OAuth / API tokens are encrypted at rest via Windows DPAPI (safeStorage).

---

## Engineering HQ & Support

- **Location:** Bhopal, Madhya Pradesh, India (Mon–Sat, 10:00–19:00 IST / UTC+05:30)
- **Direct Email:** [iron10man20@gmail.com](mailto:iron10man20@gmail.com)
- **Live Portal:** [https://nova-one-bay.vercel.app](https://nova-one-bay.vercel.app)
- **Issue Tracker:** [github.com/IronMan-47/NOVA/issues](https://github.com/IronMan-47/NOVA/issues)

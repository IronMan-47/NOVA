# OpenJarvis Adoption & Architectural Alignment Map

**Reference Project:** [OpenJarvis (open-jarvis/OpenJarvis)](https://github.com/open-jarvis/OpenJarvis)  
**License:** Apache License 2.0  
**Target Project:** AURA 2.0 (Windows Personal AI Desktop Assistant)  
**Author:** Antigravity Lead Software Architect  

---

## 1. Executive Comparison

OpenJarvis is a research framework and modular software stack designed for on-device personal AI agents, structured around five core primitives: **Intelligence**, **Engine**, **Agents**, **Tools & Memory**, and **Learning**. It is written primarily in Python with a CLI (`jarvis`), Python SDK, and experimental Tauri-based container.

AURA is an established production-grade Windows desktop application built with Electron, React 19, TypeScript, native Windows shell integrations (Win32, PowerShell, DWM, user32), and a local Python speech runtime (faster-whisper and Piper TTS).

**Core Strategy:** Do **NOT** clone or rewrite AURA into a competing Python web framework. Instead, adopt OpenJarvis's robust architectural primitives, schema contracts, memory patterns, and trace-driven evaluation designs into AURA's TypeScript/Electron architecture while preserving AURA's working desktop frontend, voice pipeline, and Windows OS integrations.

```mermaid
graph TD
    subgraph OJ ["OpenJarvis Architectural Primitives (Apache 2.0)"]
        OJ_Intel["Intelligence & Catalog"]
        OJ_Engine["InferenceEngine ABC"]
        OJ_Agents["BaseAgent & ReAct Loop"]
        OJ_Tools["Tools & Schema Dispatch"]
        OJ_Memory["SQLite FTS5 MemoryBackend"]
        OJ_Trace["Trace-Driven Feedback Loop"]
    end

    subgraph Decision ["AURA 2.0 Adoption Decision"]
        Adopt["1. Direct Pattern Adoption"]
        Adapt["2. Adaptation into TypeScript"]
        Independent["3. Independent Windows Implementation"]
        Reject["4. Inappropriate / Rejected Features"]
    end

    OJ_Engine --> Adopt
    OJ_Memory --> Adopt
    OJ_Trace --> Adopt
    OJ_Intel --> Adapt
    OJ_Tools --> Adapt
    OJ_Agents --> Adapt
    WinNative["Windows OS / Win32 / DWM"] --> Independent
    VoiceDaemon["Piper / Whisper IPC Worker"] --> Independent
    MultiTenant["Cloud / Server-side Multi-tenancy"] --> Reject
    PythonServer["Replacing Electron with Python Server"] --> Reject

    Adopt --> AURA2["AURA 2.0 Target Architecture"]
    Adapt --> AURA2
    Independent --> AURA2
```

---

## 2. Four-Tier Adoption Classification

### Tier 1: Patterns We Should Adopt (High Value)

These patterns represent superior architectural decisions in OpenJarvis that solve current limitations in AURA:

1. **Unified `InferenceEngine` Abstraction:**
   - *OpenJarvis Pattern:* Abstract base class defining `generate()`, `stream()`, `health()`, and abort handlers, decoupling agent code from backend engine specifics (Ollama, llama.cpp, vLLM, SGLang, or cloud).
   - *AURA Adoption:* Implemented in **M1** as TypeScript interface `InferenceEngine` and `ModelManager`. Enables swapping between Ollama, llama.cpp, or OpenAI-compatible backends without modifying UI or agent code.

2. **SQLite + FTS5 Full-Text Search Memory:**
   - *OpenJarvis Pattern:* Default `MemoryBackend` uses SQLite with the FTS5 extension, providing BM25 ranked full-text search with zero external database dependencies.
   - *AURA Adoption:* Implemented in **M6** to replace AURA's browser `localStorage` conversation storage. Persists conversations, user notes, and retrieved context in `%LOCALAPPDATA%\AURA\aura_memory.db`.

3. **Trace-Driven Interaction Logging:**
   - *OpenJarvis Pattern:* Every interaction records a structured *trace* capturing user prompt, context supplied, model used, tools called, parameters, execution output, latency, and verification outcome.
   - *AURA Adoption:* Implemented in **M6**. Interaction traces are stored separately from conversational chat history, providing offline evaluation datasets and routing calibration without cloud transmission.

4. **Bounded ReAct / CodeAct Execution Loops:**
   - *OpenJarvis Pattern:* Agents operate through bounded execution loops (`Thought -> Action -> Observation -> Verification`) with explicit maximum step limits.
   - *AURA Adoption:* Implemented in **M2**. Replaces AURA's regex-based command branching with an autonomous yet strictly bounded agent loop.

---

### Tier 2: Components We May Adapt (TypeScript Translation Required)

These components are conceptually sound in OpenJarvis, but must be adapted into native TypeScript/Electron to match AURA's runtime:

1. **Model Capability & Hardware-Aware Routing:**
   - *OpenJarvis Component:* `IntelligenceConfig` and `RouterPolicy` evaluate context length, parameter count, and task type (e.g. vision vs code) to select the optimal model.
   - *AURA Adaptation:* Adapted in **M1** into `ModelManager.ts`. Automatically routes vision tasks to vision-capable models (e.g., Qwen 3.5 4B) and code directives to specialized models when installed.

2. **Standardized Tool Calling Schemas:**
   - *OpenJarvis Component:* Function tool definitions follow standard JSON Schema parameter specifications with structured input validation.
   - *AURA Adaptation:* Adapted in **M2** into `ToolRegistry.ts`. Existing desktop tools (launch, close, weather, search, Gmail) are normalized into standard tool call signatures.

3. **Demarcated Context Envelopes:**
   - *OpenJarvis Component:* Context injections use explicit boundary markers to differentiate trusted system instructions from untrusted document data.
   - *AURA Adaptation:* Strengthens AURA's existing `<USER_CONTEXT>` and `<UNTRUSTED_EXTERNAL_CONTENT>` envelopes to protect against prompt injection from web pages, files, and MCP servers.

---

### Tier 3: Components We Should Implement Independently (AURA-Specific)

These capabilities address AURA's specific identity as a native Windows desktop assistant and cannot be borrowed from OpenJarvis:

1. **Windows Desktop Perception & DWM Integration:**
   - OpenJarvis is primarily headless and terminal/SDK-centric.
   - AURA requires Windows-native active window tracking (`user32.dll`), self-hiding desktop screenshot capture via DWM, coordinate mapping, and local Windows OCR (`Windows.Media.Ocr`). Implemented independently in **M3**.

2. **Controlled Windows Computer Use:**
   - OpenJarvis does not feature a dedicated OS-level mouse/keyboard GUI automation service.
   - AURA requires a permission-controlled, 8-stage computer-use service with coordinate bounding, graceful window controls, and fail-closed verification. Implemented independently in **M4**.

3. **Multi-Mode Frameless Electron UI:**
   - AURA's signature aesthetic: 60 FPS Neural Orb, transparent floating widget with click-through forwarding, compact HUD panel, and cockpit views. Implemented and preserved in Electron + React 19.

4. **Warm Python Speech Worker via Stdio IPC:**
   - AURA's existing faster-whisper and Piper TTS implementation via `voiceWorker.py` and `VoiceRuntimeManager.ts` operates with sub-300ms latency, pronunciation dictionaries, and markdown filtering. This working implementation is preserved and stabilized.

---

### Tier 4: Features Inappropriate / Rejected for AURA

The following patterns from OpenJarvis are explicitly rejected as contrary to AURA's vision:

| OpenJarvis Feature | Reason for Rejection in AURA |
|---|---|
| **Python Web Server / FastAPI Backend** | AURA runs directly in Electron with native Node.js and a stdio-based Python worker. Introducing a continuous HTTP web server adds open local network ports, security attack surface, and process bloat. |
| **Cloud-First Multi-Tenant Serving (`jarvis serve`)** | AURA is a personal, single-user desktop assistant running on local hardware. Multi-tenant API hosting is out of scope. |
| **Automatic Online Weight Fine-Tuning** | Automatically modifying model weights during normal conversations is unpredictable, computationally prohibitive on consumer GPUs, and risks catastrophic forgetting. |
| **Unrestricted Terminal Execution without Approvals** | OpenJarvis provides broad code execution tools. In AURA, all high-impact actions must pass through the `SafetyGate` with explicit human confirmation. |
| **Tauri / Rust Bridge Replacement** | AURA's Electron stack is already mature, stable, and passes 219 tests. Rewriting the frontend container into Tauri would destroy working functionality. |

---

## 3. Comparison Matrix: OpenJarvis vs AURA 2.0

| Architectural Dimension | OpenJarvis Reference | AURA 1.0 (Current) | AURA 2.0 (Target Alignment) |
|---|---|---|---|
| **Primary Language** | Python 3.11+ | TypeScript / React / Node.js | TypeScript / React / Node.js (Python for speech) |
| **Desktop Framework** | CLI / Browser / Tauri | Electron 45 + React 19 | Electron 45 + React 19 (Preserved) |
| **Inference Interface** | Pluggable `InferenceEngine` | Hardcoded `OllamaService` | **Adopted `InferenceEngine` & `ModelManager`** |
| **Default Model** | Configurable | `qwen3.5:4b` | **Preserved `qwen3.5:4b` + Dynamic Selection** |
| **Agent Loop** | ReAct / CodeAct / Orchestrator | Regex Command Routers | **Adopted Bounded ReAct Orchestrator** |
| **Tool Dispatch** | Central Function Dispatcher | Bespoke Service Routers | **Adopted Central `ToolRegistry`** |
| **MCP Support** | Native MCP Integration | Gmail-specific MCP Client | **Generalized MCP Host (stdio + HTTP)** |
| **Screen Perception** | Document / Text Ingestion | Episodic Single-Use Capture | **Active Window + Local OCR + Diffing** |
| **Computer Use** | CodeAct script execution | Start Menu / WM_CLOSE only | **Controlled 8-Stage GUI Computer Use** |
| **Memory Backend** | SQLite + FTS5 BM25 | Browser `localStorage` | **Adopted SQLite + FTS5 Full-Text Store** |
| **Trace Evaluation** | `LearningPolicy` & Trace Logs | None | **Adopted Interaction Trace Collector** |
| **Safety Model** | Config Confirmation Callbacks | Ad-hoc checks per file | **Centralized 4-Tier Risk Gate + STOP Switch** |
| **Speech Stack** | External / None | faster-whisper + Piper TTS | **Preserved Local Python Speech Worker** |

---

## 4. Licensing & Attribution Notice

Components, schemas, and design patterns adapted from OpenJarvis are licensed under the **Apache License, Version 2.0**.

### Attribution Notice:
```
Portions of the architecture and schema designs in AURA 2.0 are adapted from:
OpenJarvis (https://github.com/open-jarvis/OpenJarvis)
Copyright (c) 2024-2026 OpenJarvis Contributors.
Licensed under the Apache License, Version 2.0.
```

In accordance with Section 4 of the Apache 2.0 License:
1. Any source code files directly adapted from OpenJarvis will retain appropriate copyright notices.
2. Changes and adaptations into TypeScript will be clearly documented.
3. A copy of the Apache 2.0 license will be referenced in the documentation.

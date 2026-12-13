# AURA — Mandatory Development Workflow & Rules

This document outlines the mandatory development protocol for all engineers and AI coding assistants working on the AURA desktop assistant project.

---

## 1. The Core Golden Rule

**After EVERY prompt/turn:**
1. **Understand**: Deeply analyze the requested scope and identify exact affected modules.
2. **Implement**: Implement only the requested changes without introducing unrelated features or breaking visual identities.
3. **Verify**: Run static analysis, type checking (`npm run typecheck`), and automated unit tests (`npm test`).
4. **Launch**: Launch the actual desktop application using `npm run dev`.
5. **Inspect**: Verify that Electron and the Vite renderer start successfully with zero critical errors.
6. **Keep Running**: Keep the application actively running in the background so the user can immediately interact with and visually inspect the desktop window.
7. **Report**: Clearly report what changed, what specific behaviors to inspect, test results, and any known limitations.

---

## 2. Process & Instance Discipline

- **Single Instance**: Avoid launching duplicate or conflicting Electron/Vite processes.
- **Graceful Lifecycle**: Stop any prior running development tasks before spawning a new development instance.
- **Honest Diagnostics**: If the application fails to launch or encounters runtime errors, never pretend it succeeded. Investigate, trace the logs, fix the root cause, or report the exact error with full fidelity.

---

## 3. Engineering & Security Standards

- **Electron Security**:
  - `contextIsolation: true` is strictly mandatory.
  - `nodeIntegration: false` is strictly mandatory.
  - `sandbox: true` is enabled in `BrowserWindow` webPreferences.
  - All communication must flow through the typed preload context bridge (`window.electronAPI`).
- **Strict Scope Boundaries**:
  - Maintain focus on the assigned milestone.
  - Do not implement premature backends (e.g. Ollama, voice recognition, screen capture, desktop OS automation) until explicitly designated for that milestone.
  - Keep adapters decoupled so real services drop in seamlessly without UI rewrites.

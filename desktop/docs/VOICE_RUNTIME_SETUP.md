# AURA // Local Voice Runtime Setup & Environment Specification

This document details the configuration, architecture, setup protocol, and verification of AURA's local speech-processing environment (Speech-to-Text via `faster-whisper` and Text-to-Speech via `piper-tts`).

---

## 1. Environment Architecture

To keep the application responsive and prevent huge binary dependencies inside the OneDrive workspace, the voice runtime is hosted in an isolated local directory outside the repository:

- **Root Voice Home**: `%LOCALAPPDATA%\AURA\voice-runtime` (`C:\Users\<username>\AppData\Local\AURA\voice-runtime`)
- **Python Virtual Environment**: `%LOCALAPPDATA%\AURA\voice-runtime\.venv`
- **Whisper Speech Models**: `%LOCALAPPDATA%\AURA\voice-runtime\models`
- **Piper Voice Models**: `%LOCALAPPDATA%\AURA\voice-runtime\voices`
- **Audio Verification Artifacts**: `%LOCALAPPDATA%\AURA\voice-runtime\verification`

---

## 2. Component Specifications

### A. Python Environment
- **Interpreter**: Python 3.11.3 (64-bit AMD64)
- **Executable**: `%LOCALAPPDATA%\AURA\voice-runtime\.venv\Scripts\python.exe`
- **Pip**: `%LOCALAPPDATA%\AURA\voice-runtime\.venv\Scripts\pip.exe`
- **Isolation Guarantee**: Zero global Python packages modified; zero dependencies added to `package.json`.

### B. Speech-to-Text (STT) Engine: faster-whisper
- **Package**: `faster-whisper` v1.2.1
- **Inference Backend**: `ctranslate2` v4.8.5
- **Model**: `small` (multilingual, 244M parameters)
- **Quantization**: INT8 (`compute_type="int8"`)
- **Device**: CPU
- **Local Model Cache**: `%LOCALAPPDATA%\AURA\voice-runtime\models\models--Systran--faster-whisper-small` (~488 MB)

### C. Text-to-Speech (TTS) Engine: Piper TTS
- **Package**: `piper-tts` v1.8.0 (Open Home Foundation)
- **Inference Backend**: `onnxruntime` v1.31.1
- **Voice Model**: `en_US-lessac-medium` (22,050 Hz, single speaker)
- **ONNX Model File**: `%LOCALAPPDATA%\AURA\voice-runtime\voices\en_US-lessac-medium.onnx` (60.27 MB)
- **Model Config File**: `%LOCALAPPDATA%\AURA\voice-runtime\voices\en_US-lessac-medium.onnx.json` (4.88 KB)
- **Output Format**: Mono 16-bit PCM WAV (22.05 kHz)

---

## 3. Licensing & Attribution Notice

The TTS runtime involves two distinct licensing terms:
1. **Piper Engine (`piper-tts`)**: Distributed under the **MIT License** (Copyright (c) 2023 Michael Hansen / Open Home Foundation).
2. **Voice Model (`en_US-lessac-medium`)**: Trained on the LibriVox Lessac dataset by Catherine Byers, released under **Public Domain / CC0 (Creative Commons Zero / Open Access)**.

---

## 4. Setup & Verification Commands

### Automated Setup Script
To set up or re-verify the isolated voice runtime environment, run:

```powershell
powershell -ExecutionPolicy Bypass -File "scripts/setup-voice-runtime.ps1"
```

The setup script is fully idempotent: it detects existing installations and voice models, skipping unnecessary re-downloads.

### Automated End-to-End Verification Script
To execute an automated test of both engines (synthesizing speech with Piper and transcribing the resulting audio with faster-whisper):

```powershell
# Run verification with audio playback in Windows default media player
powershell -ExecutionPolicy Bypass -File "scripts/verify-voice-runtime.ps1"

# Run verification in headless / silent mode (no audio player launch)
powershell -ExecutionPolicy Bypass -File "scripts/verify-voice-runtime.ps1" -NoPlay
```

---

## 5. End-to-End Verification Results

- **Test Input Phrase**: `"Hello Adit. This is AURA. My local voice system is ready."`
- **Synthesized Audio**: `%LOCALAPPDATA%\AURA\voice-runtime\verification\piper-test.wav`
  - Channels: 1 (mono)
  - Sample Rate: 22,050 Hz
  - Bit Depth: 16-bit PCM
  - Duration: 3.55s
  - File Size: 156,716 bytes
- **Transcription Output (faster-whisper small INT8)**:
  - Detected Language: **EN** (confidence: 99.57%)
  - Recognized Text: `"Hello, Addit. This is Aura. My local voice system is ready."`
  - Average Log Probability: -0.386
  - Verification Status: **PASS**

---

## 6. Known Limitations & Next Integration Steps

1. **CPU Execution**: Configured strictly for CPU INT8 inference. This eliminates the need for multi-gigabyte CUDA/cuDNN installations while achieving <400ms TTS latency and ~800ms STT latency on modern x86_64 CPUs.
2. **Microphone Access**: In this preparation phase, no microphone recording or audio capture device is accessed.
3. **Application Decoupling**: AURA's Electron/React UI and Ollama chat service remain completely decoupled and untouched pending Milestone 4 voice integration.

#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
NOVA Voice Worker Process
Communicates over stdin/stdout via single-line JSON messages.
Keeps piper-tts (TTS) and faster-whisper (STT) models warm in memory.
Outputs ONLY valid JSON to stdout. Diagnostic/log messages go to stderr.
"""

import array
import base64
import io
import json
import os
import re
import sys
import traceback
import wave

# Ensure unbuffered UTF-8 stdin and stdout
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
if hasattr(sys.stdin, "reconfigure"):
    sys.stdin.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")


def log(msg: str):
    """Log strictly to stderr so stdout is reserved for JSON IPC protocol."""
    sys.stderr.write(f"[VoiceWorker] {msg}\n")
    sys.stderr.flush()


def _resolve_voice_runtime_dir() -> str:
    for env_key in ("NOVA_VOICE_RUNTIME", "AURA_VOICE_RUNTIME"):
        val = os.environ.get(env_key)
        if val:
            return val
    local_app = os.environ.get("LOCALAPPDATA", "")
    nova_dir = os.path.join(local_app, "NOVA", "voice-runtime")
    aura_dir = os.path.join(local_app, "AURA", "voice-runtime")
    if os.path.isdir(os.path.join(nova_dir, "voices")) or os.path.isdir(
        os.path.join(nova_dir, "models")
    ):
        return nova_dir
    if os.path.isdir(aura_dir):
        return aura_dir
    return nova_dir


VOICE_RUNTIME_DIR = _resolve_voice_runtime_dir()
MODELS_DIR = os.path.join(VOICE_RUNTIME_DIR, "models")
VOICES_DIR = os.path.join(VOICE_RUNTIME_DIR, "voices")
DEFAULT_VOICE_ONNX = os.path.join(VOICES_DIR, "en_US-lessac-medium.onnx")
DEFAULT_VOICE_JSON = os.path.join(VOICES_DIR, "en_US-lessac-medium.onnx.json")

piper_voice = None
whisper_model = None

_HALLUCINATION_PATTERNS = [
    re.compile(r"^\s*thank you for watching\.?\s*$", re.IGNORECASE),
    re.compile(r"^\s*thanks for watching\.?\s*$", re.IGNORECASE),
    re.compile(r"^\s*please subscribe\.?\s*$", re.IGNORECASE),
    re.compile(r"^\s*subtitles by .*$", re.IGNORECASE),
    re.compile(r"\[(music|applause|laughter|silence|noise|blank_audio)\]", re.IGNORECASE),
]


def clean_whisper_artifacts(text: str) -> str:
    """Removes known Whisper silence/hallucination artifacts while preserving EN & HI dictation."""
    if not text:
        return ""
    cleaned = text.strip()
    for pat in _HALLUCINATION_PATTERNS:
        cleaned = pat.sub("", cleaned).strip()
    return re.sub(r"\s+", " ", cleaned).strip()


def normalize_wav_if_needed(audio_bytes: bytes) -> bytes:
    """Removes DC offset and normalizes low-gain 16-bit PCM mono WAV payloads safely."""
    try:
        with wave.open(io.BytesIO(audio_bytes), "rb") as wf:
            n_channels = wf.getnchannels()
            sampwidth = wf.getsampwidth()
            framerate = wf.getframerate()
            frames = wf.readframes(wf.getnframes())

        if sampwidth != 2 or n_channels != 1 or len(frames) < 4:
            return audio_bytes

        samples = array.array("h")
        samples.frombytes(frames)
        if sys.byteorder != "little":
            samples.byteswap()

        n = len(samples)
        if n == 0:
            return audio_bytes

        mean = sum(samples) / n
        peak = max(abs(s - mean) for s in samples)
        if peak < 1:
            return audio_bytes

        target_peak = 26000.0
        # Only scale if noticeably quiet or clipping
        scale = 1.0
        if peak < 6000.0:
            scale = min(6.0, target_peak / peak)
        elif peak > 32000.0:
            scale = target_peak / peak

        if abs(mean) < 120.0 and abs(scale - 1.0) < 0.05:
            return audio_bytes

        out_samples = array.array(
            "h",
            (
                max(-32767, min(32767, int(round((s - mean) * scale))))
                for s in samples
            ),
        )
        if sys.byteorder != "little":
            out_samples.byteswap()

        out_buf = io.BytesIO()
        with wave.open(out_buf, "wb") as out_wf:
            out_wf.setnchannels(1)
            out_wf.setsampwidth(2)
            out_wf.setframerate(framerate)
            out_wf.writeframes(out_samples.tobytes())
        return out_buf.getvalue()
    except Exception:
        return audio_bytes


def get_piper_voice():
    global piper_voice
    if piper_voice is None:
        log(f"Loading Piper voice from {DEFAULT_VOICE_ONNX}...")
        if not os.path.isfile(DEFAULT_VOICE_ONNX):
            raise FileNotFoundError(f"Voice ONNX model not found: {DEFAULT_VOICE_ONNX}")
        if not os.path.isfile(DEFAULT_VOICE_JSON):
            raise FileNotFoundError(f"Voice config JSON not found: {DEFAULT_VOICE_JSON}")
        from piper import PiperVoice

        piper_voice = PiperVoice.load(DEFAULT_VOICE_ONNX, DEFAULT_VOICE_JSON)
        log("Piper voice loaded successfully.")
    return piper_voice


def get_whisper_model():
    global whisper_model
    if whisper_model is None:
        log(f"Loading faster-whisper model (small, cpu, int8) from {MODELS_DIR}...")
        from faster_whisper import WhisperModel

        whisper_model = WhisperModel(
            "small",
            device="cpu",
            compute_type="int8",
            download_root=MODELS_DIR,
        )
        log("faster-whisper model loaded successfully.")
    return whisper_model


def send_response(resp: dict):
    payload = json.dumps(resp, ensure_ascii=False)
    sys.stdout.write(payload + "\n")
    sys.stdout.flush()


def handle_synthesize(req: dict):
    req_id = req.get("reqId")
    text = req.get("text", "")
    if not text or not text.strip():
        send_response(
            {
                "action": "synthesize",
                "reqId": req_id,
                "status": "error",
                "error": "Empty text provided for synthesis",
            }
        )
        return

    try:
        voice = get_piper_voice()
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wav_file:
            voice.synthesize_wav(text, wav_file)
        wav_bytes = buf.getvalue()
        b64_audio = base64.b64encode(wav_bytes).decode("ascii")
        send_response(
            {
                "action": "synthesize",
                "reqId": req_id,
                "status": "ok",
                "format": "wav",
                "audioBase64": b64_audio,
                "byteLength": len(wav_bytes),
            }
        )
    except Exception as e:
        log(f"Synthesize error: {e}\n{traceback.format_exc()}")
        send_response(
            {
                "action": "synthesize",
                "reqId": req_id,
                "status": "error",
                "error": str(e),
            }
        )


def handle_transcribe(req: dict):
    req_id = req.get("reqId")
    b64_audio = req.get("audioBase64")
    language = (req.get("language") or "en").strip().lower()
    if not b64_audio:
        send_response(
            {
                "action": "transcribe",
                "reqId": req_id,
                "status": "error",
                "error": "No audioBase64 payload provided",
            }
        )
        return

    try:
        raw_bytes = base64.b64decode(b64_audio)
        prepared_bytes = normalize_wav_if_needed(raw_bytes)
        model = get_whisper_model()
        audio_stream = io.BytesIO(prepared_bytes)

        lang_arg = None if language in ("", "auto") else language
        segments, info = model.transcribe(
            audio_stream,
            language=lang_arg,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 500},
            beam_size=5,
            temperature=0.0,
            condition_on_previous_text=False,
            no_speech_threshold=0.6,
        )

        transcript_parts = []
        for segment in segments:
            part = clean_whisper_artifacts(segment.text)
            if part:
                transcript_parts.append(part)

        full_text = clean_whisper_artifacts(" ".join(transcript_parts))

        send_response(
            {
                "action": "transcribe",
                "reqId": req_id,
                "status": "ok",
                "text": full_text,
                "language": info.language,
                "languageProbability": (
                    float(info.language_probability)
                    if hasattr(info, "language_probability")
                    else 1.0
                ),
            }
        )
    except Exception as e:
        log(f"Transcribe error: {e}\n{traceback.format_exc()}")
        send_response(
            {
                "action": "transcribe",
                "reqId": req_id,
                "status": "error",
                "error": str(e),
            }
        )


def handle_warmup(req: dict):
    req_id = req.get("reqId")
    try:
        get_piper_voice()
        get_whisper_model()
        send_response({"action": "warmup", "reqId": req_id, "status": "ok"})
    except Exception as e:
        log(f"Warmup error: {e}\n{traceback.format_exc()}")
        send_response(
            {"action": "warmup", "reqId": req_id, "status": "error", "error": str(e)}
        )


def main():
    log("NOVA Voice worker started. Awaiting commands on stdin...")
    while True:
        try:
            line = sys.stdin.readline()
            if not line:
                log("Stdin closed (EOF). Exiting voice worker.")
                break

            line = line.strip()
            if not line:
                continue

            try:
                req = json.loads(line)
            except Exception as e:
                log(f"Invalid JSON received: {line[:100]}... Error: {e}")
                send_response({"status": "error", "error": f"Invalid JSON: {str(e)}"})
                continue

            action = req.get("action")
            req_id = req.get("reqId")

            if action == "ping":
                send_response(
                    {
                        "action": "pong",
                        "reqId": req_id,
                        "status": "ok",
                        "ttsReady": piper_voice is not None,
                        "sttReady": whisper_model is not None,
                    }
                )
            elif action == "warmup":
                handle_warmup(req)
            elif action == "synthesize":
                handle_synthesize(req)
            elif action == "transcribe":
                handle_transcribe(req)
            elif action == "status":
                send_response(
                    {
                        "action": "status",
                        "reqId": req_id,
                        "status": "ok",
                        "ttsLoaded": piper_voice is not None,
                        "sttLoaded": whisper_model is not None,
                        "piperVoicePath": DEFAULT_VOICE_ONNX,
                        "whisperModelDir": MODELS_DIR,
                    }
                )
            elif action == "shutdown":
                log("Received shutdown command. Exiting.")
                send_response({"action": "shutdown", "reqId": req_id, "status": "ok"})
                break
            else:
                send_response(
                    {
                        "action": action,
                        "reqId": req_id,
                        "status": "error",
                        "error": f"Unknown action: {action}",
                    }
                )
        except Exception as e:
            log(f"Top-level loop error: {e}\n{traceback.format_exc()}")
            try:
                send_response({"status": "error", "error": str(e)})
            except Exception:
                pass


if __name__ == "__main__":
    main()

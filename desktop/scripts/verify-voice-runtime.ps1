<#
.SYNOPSIS
    AURA Voice Runtime Verification Script
.DESCRIPTION
    Verifies the local faster-whisper (STT) and Piper (TTS) environments,
    performs end-to-end speech synthesis, transcribes the generated WAV,
    verifies transcription accuracy, and reports package versions and storage paths.
#>

[CmdletBinding()]
param(
    [switch]$NoPlay
)

$ErrorActionPreference = "Stop"

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   AURA // Local Voice Runtime Verification & Diagnostic" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Path Resolutions
$VoiceHome = Join-Path $env:LOCALAPPDATA "AURA\voice-runtime"
$VenvDir = Join-Path $VoiceHome ".venv"
$PythonExe = Join-Path $VenvDir "Scripts\python.exe"
$PipExe = Join-Path $VenvDir "Scripts\pip.exe"
$VoicesDir = Join-Path $VoiceHome "voices"
$ModelsDir = Join-Path $VoiceHome "models"
$VerificationDir = Join-Path $VoiceHome "verification"
$OnnxPath = Join-Path $VoicesDir "en_US-lessac-medium.onnx"
$JsonPath = Join-Path $VoicesDir "en_US-lessac-medium.onnx.json"
$TestWav = Join-Path $VerificationDir "piper-test.wav"

if (-not (Test-Path $PythonExe)) {
    Write-Error "Virtual environment not found at $VenvDir. Please run 'scripts/setup-voice-runtime.ps1' first."
    exit 1
}

if (-not (Test-Path $OnnxPath) -or -not (Test-Path $JsonPath)) {
    Write-Error "Piper voice model files missing from $VoicesDir. Please run 'scripts/setup-voice-runtime.ps1' first."
    exit 1
}

# 2. Report Package Versions
Write-Host "`n[1/5] Inspecting Voice Runtime Packages..." -ForegroundColor Yellow
$pkgCode = @"
import sys
import platform
import importlib.metadata
import faster_whisper
import ctranslate2
import piper

piper_ver = importlib.metadata.version('piper-tts')
print(f'  Python Interpreter : {sys.executable}')
print(f'  Python Version     : {sys.version.split()[0]} ({platform.architecture()[0]})')
print(f'  faster-whisper     : v{faster_whisper.__version__}')
print(f'  ctranslate2        : v{ctranslate2.__version__}')
print(f'  piper-tts          : v{piper_ver}')
"@

& $PythonExe -c "$pkgCode"
if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to import core voice packages."
    exit 1
}

# 3. Report Storage Locations
Write-Host "`n[2/5] Storage Locations & Model Assets..." -ForegroundColor Yellow
Write-Host "  Voice Home       : $VoiceHome" -ForegroundColor Gray
Write-Host "  Whisper Models   : $ModelsDir" -ForegroundColor Gray
Write-Host "  Piper Voice Path : $OnnxPath ($(([Math]::Round((Get-Item $OnnxPath).Length / 1MB, 2))) MB)" -ForegroundColor Gray
Write-Host "  Verification Dir : $VerificationDir" -ForegroundColor Gray

# 4. Generate Test Speech with Piper TTS
Write-Host "`n[3/5] Testing Piper TTS Synthesis..." -ForegroundColor Yellow
$testPhrase = "Hello. This is NOVA. Your local voice system is ready."
Write-Host "  Input Text: `"$testPhrase`"" -ForegroundColor Cyan

$testPhrase | & $PythonExe -m piper -m $OnnxPath -c $JsonPath -f $TestWav
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $TestWav)) {
    Write-Error "Piper TTS synthesis failed to generate $TestWav."
    exit 1
}

$wavInfo = Get-Item $TestWav
Write-Host "  Generated WAV  : $TestWav ($($wavInfo.Length) bytes)" -ForegroundColor Green

# 5. Transcribe with faster-whisper (small INT8 CPU)
Write-Host "`n[4/5] Testing faster-whisper Speech Recognition on Generated WAV..." -ForegroundColor Yellow
$whisperVerifyCode = @"
import sys
import wave
from faster_whisper import WhisperModel

models_dir = r'$ModelsDir'
wav_path = r'$TestWav'

# Open WAV to verify audio metadata
with wave.open(wav_path, 'r') as w:
    duration = w.getnframes() / float(w.getframerate())
    print(f'  WAV Metadata   : {w.getnchannels()} ch, {w.getframerate()} Hz, {duration:.2f}s duration')

print('  Loading WhisperModel (small INT8 CPU)...')
model = WhisperModel('small', device='cpu', compute_type='int8', download_root=models_dir)

print('  Transcribing audio sample...')
segments, info = model.transcribe(wav_path, beam_size=5)

detected_lang = info.language
lang_prob = info.language_probability
print(f'  Detected Lang  : {detected_lang.upper()} (probability: {lang_prob:.4f})')

transcript_parts = []
for seg in segments:
    print(f'  Segment [{seg.start:.2f}s -> {seg.end:.2f}s]: \"{seg.text.strip()}\" (avg_logprob: {seg.avg_logprob:.3f})')
    transcript_parts.append(seg.text.strip())

full_text = ' '.join(transcript_parts)
print(f'  Full Transcript: \"{full_text}\"')

# Validation check
lower_text = full_text.lower()
keywords = ['aura', 'voice', 'ready']
missing = [k for k in keywords if k not in lower_text]
if missing:
    print(f'WARNING: Missing expected keywords {missing}', file=sys.stderr)
    sys.exit(2)
else:
    print('  Verification   : PASS (Key phrases recognized accurately)')
"@

& $PythonExe -c "$whisperVerifyCode"
if ($LASTEXITCODE -ne 0) {
    Write-Error "Whisper transcription test failed or keywords missing."
    exit 1
}

# 6. Playback test audio (if not disabled)
Write-Host "`n[5/5] Audio Playback..." -ForegroundColor Yellow
if (-not $NoPlay) {
    Write-Host "  Launching Windows default media player for $TestWav..." -ForegroundColor Cyan
    Start-Process $TestWav
} else {
    Write-Host "  Audio playback skipped (-NoPlay specified)." -ForegroundColor Gray
}

Write-Host "`n==========================================================" -ForegroundColor Green
Write-Host "  AURA Voice Runtime verification PASSED!" -ForegroundColor Green
Write-Host "  faster-whisper (STT) and Piper (TTS) are fully operational." -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green

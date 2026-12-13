<#
.SYNOPSIS
    AURA Voice Runtime Setup Script
.DESCRIPTION
    Automates the discovery of compatible 64-bit Python (preferring 3.11/3.12),
    creates an isolated virtual environment at %LOCALAPPDATA%\AURA\voice-runtime\.venv,
    installs faster-whisper and piper-tts, and downloads required voice/speech models.
    Safe to re-run (idempotent).
#>

[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   AURA // Local Voice Runtime Setup (faster-whisper & Piper)" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Define Voice Home directory
$VoiceHome = Join-Path $env:LOCALAPPDATA "AURA\voice-runtime"
$VenvDir = Join-Path $VoiceHome ".venv"
$PythonExe = Join-Path $VenvDir "Scripts\python.exe"
$PipExe = Join-Path $VenvDir "Scripts\pip.exe"
$VoicesDir = Join-Path $VoiceHome "voices"
$ModelsDir = Join-Path $VoiceHome "models"
$CacheDir = Join-Path $VoiceHome "cache"
$VerificationDir = Join-Path $VoiceHome "verification"

Write-Host "`n[1/6] Preparing directories..." -ForegroundColor Yellow
$dirs = @($VoiceHome, $VoicesDir, $ModelsDir, $CacheDir, $VerificationDir)
foreach ($d in $dirs) {
    if (-not (Test-Path $d)) {
        New-Item -ItemType Directory -Path $d -Force | Out-Null
        Write-Host "  + Created directory: $d" -ForegroundColor Green
    } else {
        Write-Host "  * Directory exists: $d" -ForegroundColor Gray
    }
}

# 2. Discover compatible Python installation (>= 3.9, 64-bit, prefer 3.11 or 3.12)
Write-Host "`n[2/6] Detecting compatible 64-bit Python installation..." -ForegroundColor Yellow
$SelectedPythonCmd = $null
$PythonCandidates = @(
    @("py", "-3.11"),
    @("py", "-3.12"),
    @("python", ""),
    @("py", "")
)

foreach ($cand in $PythonCandidates) {
    $exe = $cand[0]
    $arg = $cand[1]
    try {
        $testArgs = if ($arg) { @($arg, "-c", "import sys, platform; print(f'{sys.version_info.major}.{sys.version_info.minor}|{platform.architecture()[0]}')") } else { @("-c", "import sys, platform; print(f'{sys.version_info.major}.{sys.version_info.minor}|{platform.architecture()[0]}')") }
        $out = & $exe $testArgs 2>$null
        if ($out -and $LASTEXITCODE -eq 0) {
            $parts = $out.Trim().Split('|')
            $verStr = $parts[0]
            $arch = $parts[1]
            $major, $minor = $verStr.Split('.') | ForEach-Object { [int]$_ }

            if ($arch -eq "64bit" -and (($major -eq 3 -and $minor -ge 9 -and $minor -le 12) -or ($major -eq 3 -and $minor -ge 9))) {
                $SelectedPythonCmd = @{ Exe = $exe; Arg = $arg; Version = $verStr; Arch = $arch }
                Write-Host "  Found compatible Python: $exe $arg (Python $verStr, $arch)" -ForegroundColor Green
                break
            }
        }
    } catch {
        # Continue search
    }
}

if (-not $SelectedPythonCmd) {
    Write-Error "No compatible 64-bit Python 3.9+ installation found. Please install Python 3.11 64-bit (https://www.python.org/downloads/)."
    exit 1
}

# 3. Create Virtual Environment
Write-Host "`n[3/6] Setting up virtual environment at $VenvDir..." -ForegroundColor Yellow
if (-not (Test-Path $PythonExe)) {
    Write-Host "  Creating venv with $($SelectedPythonCmd.Exe) $($SelectedPythonCmd.Arg)..." -ForegroundColor Cyan
    if ($SelectedPythonCmd.Arg) {
        & $SelectedPythonCmd.Exe $SelectedPythonCmd.Arg -m venv $VenvDir
    } else {
        & $SelectedPythonCmd.Exe -m venv $VenvDir
    }
    if (-not (Test-Path $PythonExe)) {
        Write-Error "Failed to create virtual environment at $VenvDir."
        exit 1
    }
    Write-Host "  Virtual environment created successfully." -ForegroundColor Green
} else {
    Write-Host "  Existing virtual environment detected." -ForegroundColor Gray
}

# 4. Install Python Packages (faster-whisper and piper-tts)
Write-Host "`n[4/6] Checking and installing Python voice packages..." -ForegroundColor Yellow

$needsInstall = $false
try {
    & $PythonExe -c "import faster_whisper, piper" 2>$null
    if ($LASTEXITCODE -ne 0) { $needsInstall = $true }
} catch {
    $needsInstall = $true
}

if ($needsInstall) {
    Write-Host "  Upgrading pip..." -ForegroundColor Cyan
    & $PythonExe -m pip install --upgrade pip --quiet

    Write-Host "  Installing faster-whisper..." -ForegroundColor Cyan
    & $PipExe install faster-whisper --quiet

    Write-Host "  Installing piper-tts..." -ForegroundColor Cyan
    & $PipExe install piper-tts --quiet

    Write-Host "  Packages installed successfully." -ForegroundColor Green
} else {
    Write-Host "  faster-whisper and piper-tts are already installed." -ForegroundColor Green
}

# 5. Download Piper Voice (en_US-lessac-medium)
Write-Host "`n[5/6] Verifying Piper voice model (en_US-lessac-medium)..." -ForegroundColor Yellow
$OnnxPath = Join-Path $VoicesDir "en_US-lessac-medium.onnx"
$JsonPath = Join-Path $VoicesDir "en_US-lessac-medium.onnx.json"
$OnnxUrl = "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx"
$JsonUrl = "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json"

if (-not (Test-Path $JsonPath)) {
    Write-Host "  Downloading en_US-lessac-medium.onnx.json from Hugging Face..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri $JsonUrl -OutFile $JsonPath
}
if (-not (Test-Path $OnnxPath)) {
    Write-Host "  Downloading en_US-lessac-medium.onnx (~60MB) from Hugging Face..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri $OnnxUrl -OutFile $OnnxPath
}
Write-Host "  Piper voice files verified ($((Get-Item $OnnxPath).Length / 1MB | ForEach-Object { [Math]::Round($_, 1) }) MB)." -ForegroundColor Green

# 6. Verify and Download Whisper Model (small INT8)
Write-Host "`n[6/6] Verifying faster-whisper small model in $ModelsDir..." -ForegroundColor Yellow
$whisperInitCode = @"
import os, sys
from faster_whisper import WhisperModel
models_dir = r'$ModelsDir'
print('  Initializing WhisperModel(small, device=cpu, compute_type=int8)...')
model = WhisperModel('small', device='cpu', compute_type='int8', download_root=models_dir)
print('  WhisperModel initialized successfully.')
"@

& $PythonExe -c "$whisperInitCode"
if ($LASTEXITCODE -ne 0) {
    Write-Error "Whisper model initialization failed."
    exit 1
}

Write-Host "`n==========================================================" -ForegroundColor Green
Write-Host "  AURA Voice Runtime setup completed successfully!" -ForegroundColor Green
Write-Host "  Run 'scripts/verify-voice-runtime.ps1' to perform end-to-end verification." -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Green

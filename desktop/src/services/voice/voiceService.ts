import type {
  VoiceStatus,
  VoiceConfig,
  VoiceRecordingState,
  VoiceDiagnosticStage,
  VoiceDiagnosticErrorCode,
  WavValidationResult,
  VoiceDiagnosticState,
} from '../../types/voice';

/**
 * Robust Base64 to Uint8Array decoder.
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.trim();
  const binaryString = atob(clean);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

/**
 * Validates WAV binary structure according to RIFF/WAVE specifications.
 */
export function validateWavBuffer(bytes: Uint8Array): WavValidationResult {
  if (!bytes || bytes.length < 44) {
    return {
      valid: false,
      channels: 0,
      sampleRate: 0,
      bitsPerSample: 0,
      duration: 0,
      byteLength: bytes ? bytes.length : 0,
      error: 'AUDIO_DATA_INVALID: Decoded audio buffer too small (< 44 bytes)',
    };
  }

  // 1. Verify RIFF magic header
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (riff !== 'RIFF') {
    return {
      valid: false,
      channels: 0,
      sampleRate: 0,
      bitsPerSample: 0,
      duration: 0,
      byteLength: bytes.length,
      error: `AUDIO_FORMAT_UNSUPPORTED: Missing RIFF header (found "${riff}")`,
    };
  }

  // 2. Verify WAVE format identifier
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (wave !== 'WAVE') {
    return {
      valid: false,
      channels: 0,
      sampleRate: 0,
      bitsPerSample: 0,
      duration: 0,
      byteLength: bytes.length,
      error: `AUDIO_FORMAT_UNSUPPORTED: Missing WAVE identifier (found "${wave}")`,
    };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Parse RIFF chunks
  let offset = 12;
  let fmtFound = false;
  let audioFormat = 1;
  let channels = 1;
  let sampleRate = 22050;
  let bitsPerSample = 16;
  let dataLength = bytes.length - 44;

  while (offset + 8 <= bytes.length) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const chunkSize = view.getUint32(offset + 4, true);

    if (chunkId === 'fmt ' && offset + 8 + 16 <= bytes.length) {
      fmtFound = true;
      audioFormat = view.getUint16(offset + 8, true); // 1 = PCM
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (chunkId === 'data') {
      dataLength = chunkSize;
    }

    offset += 8 + chunkSize;
  }

  if (!fmtFound) {
    return {
      valid: false,
      channels,
      sampleRate,
      bitsPerSample,
      duration: 0,
      byteLength: bytes.length,
      error: 'AUDIO_FORMAT_UNSUPPORTED: Missing fmt chunk in WAV file',
    };
  }

  if (audioFormat !== 1 && audioFormat !== 3) {
    return {
      valid: false,
      channels,
      sampleRate,
      bitsPerSample,
      duration: 0,
      byteLength: bytes.length,
      error: `AUDIO_FORMAT_UNSUPPORTED: Unsupported audio format tag ${audioFormat} (expected PCM)`,
    };
  }

  const bytesPerSample = (bitsPerSample / 8) * channels;
  const duration =
    bytesPerSample > 0 && sampleRate > 0 ? dataLength / (sampleRate * bytesPerSample) : 0;

  return {
    valid: true,
    channels,
    sampleRate,
    bitsPerSample,
    duration: Math.max(0, duration),
    byteLength: bytes.length,
  };
}

export function encodeWav16kMono(samples: Float32Array, sourceSampleRate: number): ArrayBuffer {
  const targetRate = 16000;
  const safeRate = sourceSampleRate > 0 ? sourceSampleRate : targetRate;
  const ratio = safeRate / targetRate;
  const targetLength = Math.max(1, Math.round(samples.length / ratio));
  const buffer = new ArrayBuffer(44 + targetLength * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + targetLength * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, targetLength * 2, true);

  let offset = 44;
  for (let i = 0; i < targetLength; i++) {
    const srcIdx = i * ratio;
    const lo = Math.floor(srcIdx);
    const hi = Math.min(samples.length - 1, lo + 1);
    const frac = srcIdx - lo;
    const raw = (samples[lo] ?? 0) * (1 - frac) + (samples[hi] ?? 0) * frac;
    const clamped = Math.max(-1, Math.min(1, raw));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}

export class VoiceService {
  private static instance: VoiceService | null = null;
  private currentAudio: HTMLAudioElement | null = null;
  private currentBlobUrl: string | null = null;
  private isPlaying = false;
  private mediaRecorder: MediaRecorder | null = null;
  private audioStream: MediaStream | null = null;
  private audioChunks: Blob[] = [];
  private recordingState: VoiceRecordingState = 'idle';
  private lastRecordingError: string | null = null;
  private recordingCancelled = false;
  private autoSpokenResponses = false;
  private maxRecordTimeout: any = null;

  private stateListeners: Set<(state: VoiceRecordingState) => void> = new Set();
  private playListeners: Set<(isPlaying: boolean) => void> = new Set();
  private configListeners: Set<(config: VoiceConfig) => void> = new Set();
  private sttLanguage: 'en' | 'hi' | 'auto' = 'en';

  private constructor() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const savedLang = window.localStorage.getItem('nova_stt_language');
        if (savedLang === 'en' || savedLang === 'hi' || savedLang === 'auto') {
          this.sttLanguage = savedLang;
        }
      }
    } catch {}
    this.loadInitialConfig();
  }

  public static getInstance(): VoiceService {
    if (!VoiceService.instance) {
      VoiceService.instance = new VoiceService();
    }
    return VoiceService.instance;
  }

  private async loadInitialConfig(): Promise<void> {
    if (typeof window !== 'undefined' && window.electronAPI?.voiceGetConfig) {
      try {
        const cfg = await window.electronAPI.voiceGetConfig();
        this.autoSpokenResponses = Boolean(cfg.autoSpokenResponses);
        this.notifyConfig();
      } catch (err) {
        console.warn('[VoiceService] Failed to load voice config:', err);
      }
    }
  }

  public getRecordingState(): VoiceRecordingState {
    return this.recordingState;
  }

  public getLastRecordingError(): string | null {
    return this.lastRecordingError;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getAutoSpokenResponses(): boolean {
    return this.autoSpokenResponses;
  }

  public getSttLanguage(): 'en' | 'hi' | 'auto' {
    return this.sttLanguage;
  }

  public setSttLanguage(language: 'en' | 'hi' | 'auto'): void {
    if (language !== 'en' && language !== 'hi' && language !== 'auto') return;
    this.sttLanguage = language;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('nova_stt_language', language);
      }
    } catch {}
  }

  public onRecordingStateChange(listener: (state: VoiceRecordingState) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  public onPlaybackChange(listener: (isPlaying: boolean) => void): () => void {
    this.playListeners.add(listener);
    return () => this.playListeners.delete(listener);
  }

  public onConfigChange(listener: (config: VoiceConfig) => void): () => void {
    this.configListeners.add(listener);
    return () => this.configListeners.delete(listener);
  }

  private setRecordingState(state: VoiceRecordingState): void {
    this.recordingState = state;
    for (const listener of this.stateListeners) {
      try {
        listener(state);
      } catch (e) {
        console.error(e);
      }
    }
  }

  private setIsPlaying(playing: boolean): void {
    this.isPlaying = playing;
    for (const listener of this.playListeners) {
      try {
        listener(playing);
      } catch (e) {
        console.error(e);
      }
    }
  }

  private notifyConfig(): void {
    const cfg: VoiceConfig = { autoSpokenResponses: this.autoSpokenResponses };
    for (const listener of this.configListeners) {
      try {
        listener(cfg);
      } catch (e) {
        console.error(e);
      }
    }
  }

  public async setAutoSpokenResponses(enabled: boolean): Promise<VoiceConfig> {
    this.autoSpokenResponses = enabled;
    this.notifyConfig();
    if (typeof window !== 'undefined' && window.electronAPI?.voiceSaveConfig) {
      try {
        return await window.electronAPI.voiceSaveConfig({ autoSpokenResponses: enabled });
      } catch (err) {
        console.error('[VoiceService] Failed to persist voice config:', err);
      }
    }
    return { autoSpokenResponses: enabled };
  }

  public async getStatus(): Promise<VoiceStatus> {
    if (typeof window !== 'undefined' && window.electronAPI?.voiceGetStatus) {
      return await window.electronAPI.voiceGetStatus();
    }
    return { available: false, ready: false, error: 'Electron voice API not available' };
  }

  /**
   * Synthesize and play audio for the given text.
   */
  public async speakText(text: string): Promise<WavValidationResult> {
    if (!text || !text.trim()) {
      throw new Error('AUDIO_DATA_INVALID: Empty text passed to speakText');
    }
    this.stopAudio();

    if (typeof window !== 'undefined' && window.electronAPI?.voiceSynthesize) {
      const res = await window.electronAPI.voiceSynthesize(text);
      if (res && res.audioBase64) {
        return await this.playAudioFromBase64(res.audioBase64);
      }
      throw new Error('AUDIO_DATA_INVALID: Piper synthesizer returned empty audio');
    } else {
      throw new Error('PLAYBACK_DEVICE_ERROR: voiceSynthesize API unavailable');
    }
  }

  /**
   * Decodes Base64 WAV, validates audio format, creates Blob URL, and plays via HTMLAudioElement.
   */
  public playAudioFromBase64(base64Wav: string): Promise<WavValidationResult> {
    return new Promise((resolve, reject) => {
      this.stopAudio();

      if (!base64Wav || typeof base64Wav !== 'string' || !base64Wav.trim()) {
        const err = new Error('AUDIO_DATA_INVALID: Base64 audio payload is empty or invalid.');
        console.error('[VoiceService]', err);
        return reject(err);
      }

      let bytes: Uint8Array;
      try {
        bytes = base64ToUint8Array(base64Wav);
      } catch (decodeErr: any) {
        const err = new Error(`AUDIO_DATA_INVALID: Failed to decode Base64 data (${decodeErr.message})`);
        console.error('[VoiceService]', err);
        return reject(err);
      }

      const wavInfo = validateWavBuffer(bytes);
      if (!wavInfo.valid) {
        const err = new Error(wavInfo.error || 'AUDIO_FORMAT_UNSUPPORTED: Invalid WAV binary format');
        console.error('[VoiceService]', err);
        return reject(err);
      }

      console.log(
        `[VoiceService] WAV Validated: ${wavInfo.channels === 1 ? 'Mono' : 'Stereo'}, ` +
          `${wavInfo.sampleRate} Hz, ${wavInfo.bitsPerSample}-bit PCM, ` +
          `${wavInfo.duration.toFixed(2)}s, ${wavInfo.byteLength} bytes`
      );

      // Create memory Blob with audio/wav MIME type
      const blob = new Blob([bytes as any], { type: 'audio/wav' });
      const blobUrl = URL.createObjectURL(blob);
      this.currentBlobUrl = blobUrl;

      const audio = new Audio();
      this.currentAudio = audio;

      audio.muted = false;
      audio.volume = 1.0;
      audio.preload = 'auto';

      let hasCleanedUp = false;
      const cleanup = () => {
        if (hasCleanedUp) return;
        hasCleanedUp = true;
        if (this.currentAudio === audio) {
          this.currentAudio = null;
        }
        if (this.currentBlobUrl === blobUrl) {
          try {
            URL.revokeObjectURL(blobUrl);
          } catch {
            // ignore
          }
          this.currentBlobUrl = null;
        }
        this.setIsPlaying(false);
        audio.removeEventListener('play', onPlay);
        audio.removeEventListener('playing', onPlaying);
        audio.removeEventListener('ended', onEnded);
        audio.removeEventListener('error', onError);
        audio.removeEventListener('pause', onPause);
      };

      const onPlay = () => {
        console.log('[VoiceService] HTMLAudioElement emitted "play". Awaiting actual audio stream...');
      };

      const onPlaying = () => {
        console.log('[VoiceService] HTMLAudioElement emitted "playing". Audible playback started.');
        this.setIsPlaying(true);
      };

      const onEnded = () => {
        console.log('[VoiceService] HTMLAudioElement emitted "ended". Playback finished.');
        cleanup();
        resolve(wavInfo);
      };

      const onPause = () => {
        if (!audio.ended && this.isPlaying) {
          console.log('[VoiceService] HTMLAudioElement emitted "pause" before end.');
        }
      };

      const onError = () => {
        const code = audio.error?.code;
        const msg = audio.error?.message || '';
        let errorCode: VoiceDiagnosticErrorCode = 'PLAYBACK_DEVICE_ERROR';
        if (code === 4) errorCode = 'AUDIO_FORMAT_UNSUPPORTED'; // MEDIA_ERR_SRC_NOT_SUPPORTED
        else if (code === 3) errorCode = 'PLAYBACK_INTERRUPTED'; // MEDIA_ERR_DECODE
        else if (code === 2) errorCode = 'PLAYBACK_DEVICE_ERROR'; // MEDIA_ERR_NETWORK
        else if (code === 1) errorCode = 'PLAYBACK_INTERRUPTED'; // MEDIA_ERR_ABORTED

        const err = new Error(`${errorCode}: Playback failed (${msg || `code ${code}`})`);
        console.error('[VoiceService]', err);
        cleanup();
        reject(err);
      };

      audio.addEventListener('play', onPlay);
      audio.addEventListener('playing', onPlaying);
      audio.addEventListener('ended', onEnded);
      audio.addEventListener('error', onError);
      audio.addEventListener('pause', onPause);

      audio.src = blobUrl;

      // Explicitly await play() and capture rejection reasons
      audio
        .play()
        .then(() => {
          console.log('[VoiceService] audio.play() promise resolved successfully.');
        })
        .catch((playErr: any) => {
          cleanup();
          const isBlocked =
            playErr?.name === 'NotAllowedError' ||
            playErr?.message?.toLowerCase().includes('user gesture') ||
            playErr?.message?.toLowerCase().includes('interact');
          const errorCode: VoiceDiagnosticErrorCode = isBlocked
            ? 'PLAYBACK_BLOCKED'
            : 'PLAYBACK_DEVICE_ERROR';
          const err = new Error(`${errorCode}: ${playErr.name || 'PlayError'} - ${playErr.message}`);
          console.error('[VoiceService] audio.play() rejected:', err);
          reject(err);
        });
    });
  }

  public stopAudio(): void {
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
        this.currentAudio.src = '';
      } catch {
        // ignore
      }
      this.currentAudio = null;
    }
    if (this.currentBlobUrl) {
      try {
        URL.revokeObjectURL(this.currentBlobUrl);
      } catch {
        // ignore
      }
      this.currentBlobUrl = null;
    }
    if (this.isPlaying) {
      this.setIsPlaying(false);
    }
  }

  /**
   * Diagnostic test execution for Milestone 4.1.
   * Emits granular progress through the 5 stages and returns final state.
   */
  public async runDiagnosticTest(
    onStageUpdate?: (state: VoiceDiagnosticState) => void
  ): Promise<VoiceDiagnosticState> {
    const testPhrase = 'Hello. This is NOVA. Your local voice system is ready.';

    const emit = (
      stage: VoiceDiagnosticStage,
      message: string,
      errorCode?: VoiceDiagnosticErrorCode,
      wavInfo?: WavValidationResult,
      lastAudioBase64?: string
    ): VoiceDiagnosticState => {
      const state: VoiceDiagnosticState = { stage, message, errorCode, wavInfo, lastAudioBase64 };
      if (onStageUpdate) {
        onStageUpdate(state);
      }
      return state;
    };

    // Stage 1: Synthesis Started
    emit('synthesizing', '1/5 Piper synthesis started...');

    let base64Audio = '';
    try {
      if (!window.electronAPI?.voiceSynthesize) {
        throw new Error('PLAYBACK_DEVICE_ERROR: Electron voice API unavailable');
      }
      const res = await window.electronAPI.voiceSynthesize(testPhrase);
      if (!res || !res.audioBase64) {
        throw new Error('AUDIO_DATA_INVALID: Voice worker returned empty audio payload');
      }
      base64Audio = res.audioBase64;
    } catch (err: any) {
      const msg = err.message || String(err);
      let code: VoiceDiagnosticErrorCode = 'PLAYBACK_DEVICE_ERROR';
      if (msg.includes('AUDIO_DATA_INVALID')) code = 'AUDIO_DATA_INVALID';
      return emit('failed', `Synthesis failed: ${msg}`, code);
    }

    // Stage 2: Audio Received
    let bytes: Uint8Array;
    try {
      bytes = base64ToUint8Array(base64Audio);
    } catch (err: any) {
      return emit(
        'failed',
        `Audio decoding failed: ${err.message}`,
        'AUDIO_DATA_INVALID',
        undefined,
        base64Audio
      );
    }

    emit('audio_received', `2/5 Audio received (${bytes.length.toLocaleString()} bytes)...`, undefined, undefined, base64Audio);

    // Stage 3: WAV Validation Passed
    const wavInfo = validateWavBuffer(bytes);
    if (!wavInfo.valid) {
      let code: VoiceDiagnosticErrorCode = 'AUDIO_FORMAT_UNSUPPORTED';
      if (wavInfo.error?.includes('AUDIO_DATA_INVALID')) code = 'AUDIO_DATA_INVALID';
      return emit(
        'failed',
        wavInfo.error || 'WAV validation failed',
        code,
        wavInfo,
        base64Audio
      );
    }

    emit(
      'wav_validated',
      `3/5 WAV validation passed (16-bit PCM, ${wavInfo.sampleRate} Hz, Mono, ${wavInfo.duration.toFixed(2)}s)...`,
      undefined,
      wavInfo,
      base64Audio
    );

    // Stage 4: Playback Started
    emit(
      'playback_started',
      '4/5 Playback started through renderer (Audio playing)...',
      undefined,
      wavInfo,
      base64Audio
    );

    try {
      await this.playAudioFromBase64(base64Audio);
      // Stage 5: Playback Completed
      return emit(
        'playback_completed',
        '5/5 Playback completed successfully.',
        undefined,
        wavInfo,
        base64Audio
      );
    } catch (playErr: any) {
      const errMsg = playErr.message || String(playErr);
      let code: VoiceDiagnosticErrorCode = 'PLAYBACK_DEVICE_ERROR';
      if (errMsg.includes('PLAYBACK_BLOCKED')) code = 'PLAYBACK_BLOCKED';
      else if (errMsg.includes('AUDIO_FORMAT_UNSUPPORTED')) code = 'AUDIO_FORMAT_UNSUPPORTED';
      else if (errMsg.includes('AUDIO_DATA_INVALID')) code = 'AUDIO_DATA_INVALID';
      else if (errMsg.includes('PLAYBACK_INTERRUPTED')) code = 'PLAYBACK_INTERRUPTED';

      return emit('failed', errMsg, code, wavInfo, base64Audio);
    }
  }

  /**
   * Diagnostic fallback: opens the generated WAV file directly in the Windows default media player.
   */
  public async openInSystemPlayer(base64Audio: string): Promise<{ success: boolean; path: string }> {
    if (typeof window !== 'undefined' && window.electronAPI?.voiceOpenInSystemPlayer) {
      return await window.electronAPI.voiceOpenInSystemPlayer(base64Audio);
    }
    throw new Error('voiceOpenInSystemPlayer IPC not available');
  }

  /**
   * Start recording microphone input (explicit user-initiated activation only).
   */
  public async startRecording(): Promise<void> {
    if (
      this.recordingState === 'requesting_permission' ||
      this.recordingState === 'listening' ||
      this.recordingState === 'transcribing'
    ) {
      return;
    }

    this.stopAudio();
    this.audioChunks = [];
    this.recordingCancelled = false;
    this.lastRecordingError = null;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      const msg = 'Microphone capture is unavailable in this environment.';
      this.lastRecordingError = msg;
      this.setRecordingState('error');
      throw new Error(msg);
    }

    this.setRecordingState('requesting_permission');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });

      if (this.recordingCancelled) {
        stream.getTracks().forEach((t) => t.stop());
        this.setRecordingState('cancelled');
        setTimeout(() => {
          if (this.recordingState === 'cancelled') this.setRecordingState('idle');
        }, 1200);
        return;
      }

      this.audioStream = stream;

      const mimeTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', ''];
      let selectedMime = '';
      for (const m of mimeTypes) {
        if (!m || MediaRecorder.isTypeSupported(m)) {
          selectedMime = m;
          break;
        }
      }

      const recorder = selectedMime
        ? new MediaRecorder(stream, { mimeType: selectedMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          this.audioChunks.push(event.data);
        }
      };

      this.mediaRecorder = recorder;
      recorder.start(250);
      this.setRecordingState('listening');

      // Auto-stop after 60 seconds
      if (this.maxRecordTimeout) clearTimeout(this.maxRecordTimeout);
      this.maxRecordTimeout = setTimeout(() => {
        if (this.recordingState === 'listening') {
          this.stopRecording().catch(() => {});
        }
      }, 60000);
    } catch (err: any) {
      console.error('[VoiceService] getUserMedia failed:', err);
      const isPermissionDenied =
        err?.name === 'NotAllowedError' ||
        err?.name === 'PermissionDeniedError' ||
        err?.name === 'SecurityError' ||
        /permission\s*denied|not\s*allowed/i.test(String(err?.message || ''));

      this.lastRecordingError = isPermissionDenied
        ? 'Microphone permission denied. Enable microphone access for AURA in Windows Privacy settings.'
        : err?.name === 'NotFoundError'
        ? 'No microphone input device detected.'
        : err?.message || 'Failed to start microphone recording.';

      this.setRecordingState(isPermissionDenied ? 'permission_denied' : 'error');
      setTimeout(() => {
        if (this.recordingState === 'permission_denied' || this.recordingState === 'error') {
          this.setRecordingState('idle');
        }
      }, 4000);
      throw new Error(this.lastRecordingError ?? 'Microphone recording failed.');
    }
  }

  private async prepareAudioPayload(
    blob: Blob
  ): Promise<{ audioBuffer: ArrayBuffer; mimeType: string }> {
    const rawBuffer = await blob.arrayBuffer();
    if (typeof window === 'undefined' || rawBuffer.byteLength === 0) {
      return { audioBuffer: rawBuffer, mimeType: blob.type || 'audio/webm' };
    }

    const AudioCtx =
      (window as any).AudioContext || (window as any).webkitAudioContext;
    if (typeof AudioCtx !== 'function') {
      return { audioBuffer: rawBuffer, mimeType: blob.type || 'audio/webm' };
    }

    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioCtx();
      const decoded = await ctx!.decodeAudioData(rawBuffer.slice(0));
      const mono = new Float32Array(decoded.length);
      const numChannels = Math.max(1, decoded.numberOfChannels);
      for (let ch = 0; ch < numChannels; ch++) {
        const channelData = decoded.getChannelData(ch);
        for (let i = 0; i < decoded.length; i++) {
          mono[i] += channelData[i] / numChannels;
        }
      }
      const wavBuffer = encodeWav16kMono(mono, decoded.sampleRate);
      return { audioBuffer: wavBuffer, mimeType: 'audio/wav' };
    } catch {
      return { audioBuffer: rawBuffer, mimeType: blob.type || 'audio/webm' };
    } finally {
      try {
        await ctx?.close();
      } catch {
        // ignore close failure
      }
    }
  }

  /**
   * Stop recording and transcribe speech locally via faster-whisper IPC.
   */
  public stopRecording(): Promise<string> {
    return new Promise((resolve, reject) => {
      if (!this.mediaRecorder || this.recordingState !== 'listening') {
        resolve('');
        return;
      }

      if (this.maxRecordTimeout) {
        clearTimeout(this.maxRecordTimeout);
        this.maxRecordTimeout = null;
      }

      this.setRecordingState('transcribing');

      const recorder = this.mediaRecorder;
      recorder.onstop = async () => {
        try {
          if (this.audioStream) {
            this.audioStream.getTracks().forEach((t) => t.stop());
            this.audioStream = null;
          }
          this.mediaRecorder = null;

          if (this.recordingCancelled) {
            this.audioChunks = [];
            this.setRecordingState('cancelled');
            setTimeout(() => {
              if (this.recordingState === 'cancelled') this.setRecordingState('idle');
            }, 1200);
            resolve('');
            return;
          }

          if (this.audioChunks.length === 0) {
            this.setRecordingState('idle');
            resolve('');
            return;
          }

          const blob = new Blob(this.audioChunks, { type: recorder.mimeType || 'audio/webm' });
          this.audioChunks = [];
          const prepared = await this.prepareAudioPayload(blob);

          if (!prepared.audioBuffer || prepared.audioBuffer.byteLength === 0) {
            this.setRecordingState('idle');
            resolve('');
            return;
          }

          if (typeof window !== 'undefined' && window.electronAPI?.voiceTranscribe) {
            const res = await window.electronAPI.voiceTranscribe({
              audioBuffer: prepared.audioBuffer,
              mimeType: prepared.mimeType,
              language: this.sttLanguage,
            });

            if (this.recordingCancelled) {
              this.setRecordingState('cancelled');
              resolve('');
              return;
            }

            this.setRecordingState('transcript_ready');
            setTimeout(() => {
              if (this.recordingState === 'transcript_ready') {
                this.setRecordingState('idle');
              }
            }, 1000);

            resolve((res.text || '').trim());
          } else {
            const msg = 'Local speech-to-text bridge (voiceTranscribe) is unavailable.';
            this.lastRecordingError = msg;
            this.setRecordingState('error');
            setTimeout(() => {
              if (this.recordingState === 'error') this.setRecordingState('idle');
            }, 3000);
            reject(new Error(msg));
          }
        } catch (err: any) {
          console.error('[VoiceService] Transcription error:', err);
          this.lastRecordingError = err?.message || 'Speech transcription failed.';
          this.setRecordingState('error');
          setTimeout(() => {
            if (this.recordingState === 'error') {
              this.setRecordingState('idle');
            }
          }, 3500);
          reject(err);
        }
      };

      try {
        recorder.stop();
      } catch (err) {
        this.cleanupRecording();
        reject(err);
      }
    });
  }

  public cancelRecording(): void {
    this.recordingCancelled = true;
    if (this.maxRecordTimeout) {
      clearTimeout(this.maxRecordTimeout);
      this.maxRecordTimeout = null;
    }
    this.cleanupRecording();
    this.setRecordingState('cancelled');
    setTimeout(() => {
      if (this.recordingState === 'cancelled') {
        this.setRecordingState('idle');
      }
    }, 1200);
  }

  private cleanupRecording(): void {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
      } catch {
        // ignore
      }
    }
    if (this.audioStream) {
      try {
        this.audioStream.getTracks().forEach((t) => t.stop());
      } catch {
        // ignore
      }
      this.audioStream = null;
    }
    this.mediaRecorder = null;
    this.audioChunks = [];
  }
}

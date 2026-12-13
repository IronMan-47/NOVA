export interface VoiceStatus {
  available: boolean;
  ready: boolean;
  ttsLoaded?: boolean;
  sttLoaded?: boolean;
  pythonPath?: string;
  error?: string;
}

export interface VoiceConfig {
  autoSpokenResponses: boolean;
}

export interface VoiceSynthesizeResult {
  audioBase64: string;
  format: string;
}

export interface VoiceTranscribeResult {
  text: string;
  language?: string;
  languageProbability?: number;
  durationMs?: number;
}

export type VoiceRecordingState =
  | 'idle'
  | 'requesting_permission'
  | 'listening'
  | 'transcribing'
  | 'transcript_ready'
  | 'permission_denied'
  | 'cancelled'
  | 'error';

export type VoiceDiagnosticStage =
  | 'idle'
  | 'synthesizing'
  | 'audio_received'
  | 'wav_validated'
  | 'playback_started'
  | 'playback_completed'
  | 'failed';

export type VoiceDiagnosticErrorCode =
  | 'AUDIO_DATA_INVALID'
  | 'AUDIO_FORMAT_UNSUPPORTED'
  | 'PLAYBACK_BLOCKED'
  | 'PLAYBACK_DEVICE_ERROR'
  | 'PLAYBACK_INTERRUPTED';

export interface WavValidationResult {
  valid: boolean;
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  duration: number;
  byteLength: number;
  error?: string;
}

export interface VoiceDiagnosticState {
  stage: VoiceDiagnosticStage;
  message: string;
  errorCode?: VoiceDiagnosticErrorCode;
  wavInfo?: WavValidationResult;
  lastAudioBase64?: string;
}

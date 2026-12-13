export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ActiveWindowInfo {
  hwnd: string;
  processName: string;
  processId: number;
  windowTitle: string;
  bounds: WindowBounds;
  timestamp: number;
  eligibleForCapture: boolean;
  ineligibilityReason?: string;
  isAuraWindow: boolean;
}

export interface OcrBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrWord {
  text: string;
  boundingBox: OcrBoundingBox;
}

export interface OcrLine {
  text: string;
  boundingBox: OcrBoundingBox;
  confidence: number | null;
  confidenceSource: 'native' | 'estimated' | 'unavailable';
  words: OcrWord[];
}

export interface OcrResult {
  available: boolean;
  engine: string;
  language?: string;
  status?: 'ready' | 'empty' | 'unavailable' | 'failed';
  text: string;
  redactedText: string;
  lines: OcrLine[];
  charCount?: number;
  wordCount?: number;
  lineCount?: number;
  confidence: number | null;
  confidenceNote: string;
  durationMs: number;
  error?: string;
}

export type UiElementType = 'text' | 'button' | 'input' | 'menu' | 'tab' | 'window' | 'region';

export interface UiElementCandidate {
  id: string;
  type: UiElementType;
  label: string;
  bounds: OcrBoundingBox;
  coordinateSpace: 'screen' | 'capture';
  evidenceSource: 'windows_uia' | 'ocr_text' | 'window_bounds';
  confidence: number;
  interactableHint?: boolean;
}

export interface ScreenDiffResult {
  hasPreviousCapture: boolean;
  changed: boolean;
  changeRatio: number;
  changedRegionsCount: number;
  resolutionChanged: boolean;
  previousDimensions?: { width: number; height: number };
  currentDimensions: { width: number; height: number };
  previousTimestamp?: number | null;
  timestamp: number;
  summary: string;
}

export interface PerceptionObservedData {
  activeWindow: ActiveWindowInfo | null;
  applicationName?: string | null;
  sourceId?: string | null;
  sourceName?: string | null;
  sourceType?: 'screen' | 'window';
  screenDimensions?: { width: number; height: number };
  screenDiff: ScreenDiffResult | null;
}

export interface CapabilityAvailability {
  capability: string;
  available: boolean;
  reason?: string;
}

export interface PerceptionInferredContext {
  applicationCategory: string;
  summary: string;
  confidence: 'high' | 'medium' | 'low' | 'unavailable';
  notes: string[];
}

export interface PerceptionPrivacyState {
  userInitiated: boolean;
  observationPaused: boolean;
  diskPersisted: false;
  redactionsApplied: number;
}

export interface PerceptionSnapshot {
  captureId: string | null;
  sessionId?: string | null;
  previewDataUrl?: string;
  timestamp: number;
  observed: PerceptionObservedData;
  ocrDerived: OcrResult;
  uiElements: UiElementCandidate[];
  inferredContext: PerceptionInferredContext;
  privacy: PerceptionPrivacyState;
  errors: string[];
  unavailableCapabilities: string[];
  capabilityDetails?: CapabilityAvailability[];
}

export interface PerceptionStatus {
  observationPaused: boolean;
  hasActiveSnapshot: boolean;
  lastCaptureTimestamp: number | null;
  ocrAvailable: boolean;
  activeWindowSupported: boolean;
}

// M2.1: Live Screen Viewing Engine types
export type LiveViewingState =
  | 'stopped'
  | 'starting'
  | 'running'
  | 'paused'
  | 'stopping'
  | 'error';

export interface CaptureSourceInfo {
  id: string;
  name: string;
  type: 'screen' | 'window';
  displayId?: string;
  thumbnailDataUrl?: string;
}

export interface LiveViewingFrame {
  sessionId: string;
  sequence: number;
  sourceId: string;
  sourceName: string;
  previewDataUrl: string;
  width: number;
  height: number;
  timestamp: number;
  screenDiff?: ScreenDiffResult | null;
}

export interface LiveViewingStatus {
  state: LiveViewingState;
  sessionId: string | null;
  sourceId: string | null;
  sourceName: string | null;
  fps: number;
  frameCount: number;
  lastFrameTimestamp: number | null;
  error: string | null;
}

// M2.2: Qwen3-VL 8B Vision Intelligence types
export type VisionAnalysisStage =
  | 'idle'
  | 'capturing'
  | 'preparing'
  | 'waiting_for_model'
  | 'analyzing'
  | 'streaming_response'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'timed_out';

export type VisionPresetId =
  | 'general_summary'
  | 'explain_app'
  | 'extract_text'
  | 'find_errors'
  | 'explain_code'
  | 'explain_diagram'
  | 'ui_analysis'
  | 'custom';

export interface VisionAnalysisRequest {
  requestId?: string;
  presetId?: VisionPresetId;
  prompt?: string;
  sourceId?: string;
  useLatestLiveFrame?: boolean;
  timeoutMs?: number;
}

export interface VisionModelStatus {
  targetModel: string;
  ollamaReachable: boolean;
  available: boolean;
  loaded?: boolean;
  processor?: string;
  inferenceTested?: boolean;
  providerId: string;
  error?: string;
}

export interface VisionProgressEvent {
  requestId: string;
  stage: VisionAnalysisStage;
  message: string;
  elapsedMs: number;
  partialText?: string;
}

export interface VisionAnalysisResult {
  ok: boolean;
  requestId?: string;
  stage: VisionAnalysisStage;
  model: string;
  analysis: string;
  observedApp: string | null;
  windowTitle: string | null;
  sourceName?: string | null;
  ocrSnippet: string;
  uiElementCount: number;
  captureMs?: number;
  prepareMs?: number;
  modelMs?: number;
  durationMs: number;
  timestamp: number;
  snapshot?: PerceptionSnapshot | null;
  error?: string;
}

import { WindowMode } from './window';
import type {
  OrchestratorProgressEvent,
  OrchestratorRequest,
  OrchestratorResult,
  OrchestratorStatusSnapshot,
} from './orchestrator';
import type {
  OllamaConfig,
  OllamaModel,
  OllamaChatMessage,
  OllamaChunk,
} from '../services/ollama/types';
import type { ScreenCaptureResult } from './screen';
import type {
  VoiceStatus,
  VoiceConfig,
  VoiceSynthesizeResult,
  VoiceTranscribeResult,
} from './voice';
import type {
  ModelPullProgressEvent,
  OllamaReadinessReport,
  OnboardingStateSnapshot,
  CompleteOnboardingPayload,
} from './onboarding';
import type { DiscoveredApplication, AppLaunchResult, AppCloseResult } from './desktop';
import type { UserPersonalProfile } from './personalContext';
import type {
  McpServerConfig,
  McpToolDefinition,
  McpExecutionRequest,
  McpExecutionResult,
  GmailAuthConfig,
} from '../../electron/mcp/types';
import type {
  ProviderDescriptor,
  ModelDescriptor,
  EngineHealth,
  ModelCapabilityProfile,
} from '../../electron/intelligence/types';
import type {
  ActiveWindowInfo,
  CaptureSourceInfo,
  LiveViewingFrame,
  LiveViewingStatus,
  PerceptionSnapshot,
  PerceptionStatus,
  VisionAnalysisRequest,
  VisionAnalysisResult,
  VisionModelStatus,
  VisionProgressEvent,
} from './perception';

export type WidgetCorner = 'bottom-right' | 'bottom-left' | 'top-left' | 'top-right';

export interface ElectronAPI {
  // Window API
  setWindowMode: (mode: WindowMode) => Promise<void>;
  getWindowMode: () => Promise<WindowMode>;
  setWindowPosition: (x: number, y: number) => Promise<void>;
  getWindowPosition: () => Promise<{ x: number; y: number }>;
  setWidgetSize?: (size: { width: number; height: number }) => Promise<void>;
  snapWidgetCorner?: (corner: WidgetCorner) => Promise<{ x: number; y: number } | null>;
  closeWindow: () => Promise<void>;
  setIgnoreMouseEvents: (ignore: boolean, forward?: boolean) => Promise<void>;
  onModeChanged: (callback: (mode: WindowMode) => void) => () => void;
  onShortcutTriggered: (callback: () => void) => () => void;
  getSystemInfo: () => Promise<{
    platform: string;
    arch: string;
    version: string;
  }>;

  // Screen Awareness API (Milestone 3)
  captureScreen: () => Promise<ScreenCaptureResult>;
  discardCapture: (captureId: string) => Promise<boolean>;

  // Voice Interaction API (Milestone 4)
  voiceGetStatus: () => Promise<VoiceStatus>;
  voiceGetConfig: () => Promise<VoiceConfig>;
  voiceSaveConfig: (updates: Partial<VoiceConfig>) => Promise<VoiceConfig>;
  voiceSynthesize: (text: string) => Promise<VoiceSynthesizeResult>;
  voiceOpenInSystemPlayer: (audioBase64: string) => Promise<{ success: boolean; path: string }>;
  voiceTranscribe: (payload: {
    audioBuffer?: ArrayBuffer | Uint8Array | string;
    audioBase64?: string;
    mimeType?: string;
    language?: string;
  }) => Promise<VoiceTranscribeResult>;
  voiceSetupRuntime?: () => Promise<{ ok: boolean; message: string; pythonPath?: string }>;

  // Ollama Native API
  ollamaGetConfig: () => Promise<OllamaConfig>;
  ollamaSaveConfig: (updates: Partial<OllamaConfig>) => Promise<{ config?: OllamaConfig; error?: string }>;
  ollamaCheckConnection: (
    endpoint?: string
  ) => Promise<{ ok: boolean; version?: string; error?: string }>;
  ollamaGetModels: (
    endpoint?: string
  ) => Promise<{ models: OllamaModel[]; error?: string }>;
  ollamaChatStream: (params: {
    requestId: string;
    messages: OllamaChatMessage[];
    model?: string;
    captureId?: string;
    systemPrompt?: string;
  }) => Promise<{ started: boolean; error?: string }>;
  ollamaChatAbort: (requestId: string) => Promise<void>;
  ollamaGenerateVoiceSummary: (params: {
    userQuery?: string;
    writtenResponse: string;
    model?: string;
    retryInstruction?: string;
  }) => Promise<{ summary: string; error?: string }>;
  ollamaAbortVoiceSummary: () => Promise<void>;
  onOllamaChunk: (callback: (chunk: OllamaChunk) => void) => () => void;

  // Intelligence Engine & Model Manager API (Milestone 1)
  modelListProviders: () => Promise<ProviderDescriptor[]>;
  modelGetActiveProvider: () => Promise<string>;
  modelSetProvider: (providerId: string) => Promise<{ success: boolean; error?: string }>;
  modelGetActiveModel: () => Promise<string>;
  modelSetActiveModel: (modelName: string) => Promise<{ success: boolean; error?: string }>;
  modelDiscoverModels: (providerId?: string) => Promise<ModelDescriptor[]>;
  modelCheckHealth: (payload?: { providerId?: string; endpoint?: string }) => Promise<EngineHealth>;
  modelGetCapabilities: (modelName?: string) => Promise<ModelCapabilityProfile | null>;
  modelSelectForCapability: (payload: { capability: string; providerId?: string }) => Promise<string | null>;
  modelSetEndpoint: (payload: { providerId: string; endpoint: string }) => Promise<{ ok: boolean; error?: string }>;
  modelChatStream: (params: {
    requestId: string;
    messages: OllamaChatMessage[];
    model?: string;
    captureId?: string;
    systemPrompt?: string;
  }) => Promise<{ started: boolean; error?: string }>;
  modelChatAbort: (requestId: string) => Promise<void>;
  onModelChunk: (callback: (chunk: OllamaChunk) => void) => () => void;

  // Desktop Application Launching & Closing API (Milestones 5.0 & 5.1)
  desktopGetApplications: () => Promise<DiscoveredApplication[]>;
  desktopRefreshApplications: () => Promise<DiscoveredApplication[]>;
  desktopLaunchApplication: (payload: {
    appId?: string;
    query?: string;
  }) => Promise<AppLaunchResult>;
  desktopCloseApplication: (payload: {
    appId?: string;
    query?: string;
  }) => Promise<AppCloseResult>;
  desktopCheckRunning: (payload: {
    appId?: string;
    query?: string;
  }) => Promise<{
    isRunning: boolean;
    runningCount: number;
    instances: Array<{ pid: number; title?: string }>;
  }>;

  // Personal Context Profile API (Milestone 6)
  personalGetProfile: () => Promise<UserPersonalProfile>;
  personalSaveProfile: (profile: UserPersonalProfile) => Promise<boolean>;

  // First-Launch Onboarding & Ollama Readiness API (NOVA M3.6)
  onboardingGetState?: () => Promise<OnboardingStateSnapshot>;
  onboardingComplete?: (
    payload: CompleteOnboardingPayload
  ) => Promise<{ ok: boolean; error?: string; snapshot?: OnboardingStateSnapshot }>;
  modelCheckReadiness?: () => Promise<OllamaReadinessReport>;
  modelPullRequired?: (payload: { modelName: string; confirmed: boolean }) => Promise<{
    ok: boolean;
    alreadyInstalled?: boolean;
    cancelled?: boolean;
    error?: string;
    readiness?: OllamaReadinessReport;
  }>;
  modelCancelPull?: (modelName: string) => Promise<boolean>;
  onModelPullProgress?: (callback: (evt: ModelPullProgressEvent) => void) => () => void;

  // Reusable MCP Host Architecture API (Milestone 6)
  mcpListServers: () => Promise<McpServerConfig[]>;
  mcpConnect: (serverId: string) => Promise<{ success: boolean; message: string }>;
  mcpDisconnect: (serverId: string) => Promise<{ success: boolean }>;
  mcpGetTools: () => Promise<McpToolDefinition[]>;
  mcpExecuteTool: (request: McpExecutionRequest) => Promise<McpExecutionResult>;
  mcpGmailGetAuth: () => Promise<GmailAuthConfig>;
  mcpGmailSaveConfig: (payload: { clientId: string; clientSecret: string }) => Promise<{ success: boolean; message: string }>;
  mcpGmailStartOAuth: () => Promise<{ success: boolean; authUrl?: string; error?: string }>;
  mcpGmailDisconnect: () => Promise<{ success: boolean }>;

  // External Links
  openExternal: (url: string) => Promise<{ success: boolean; error?: string }>;

  // Weather API (Phase 2)
  weatherGetCurrent: (location?: string) => Promise<any>;
  weatherGetDefaultLocation: () => Promise<string>;
  weatherSetDefaultLocation: (location: string) => Promise<{ success: boolean; location: string }>;

  // Live Intelligence & Web Search API (Google Search Grounding & Groq Fallback)
  searchQuery?: (query: string) => Promise<any>;
  searchWeb: (query: string, freshness?: string) => Promise<any>;
  searchSaveKeys?: (payload: { geminiApiKey?: string; groqApiKey?: string }) => Promise<{ success: boolean; message: string }>;
  searchSaveApiKey: (apiKey: string) => Promise<{ success: boolean; message: string }>;
  searchGetStatus: () => Promise<any>;
  searchSetProviderMode?: (mode: 'gemini_only' | 'gemini_with_groq_fallback' | 'groq_only') => Promise<any>;
  searchRemoveKeys?: () => Promise<{ success: boolean }>;
  searchRemoveApiKey: () => Promise<{ success: boolean }>;
  diagnosticsGetInfo?: () => Promise<{
    version: string;
    isPackaged: boolean;
    execPath: string;
    userDataPath: string;
    providers: {
      ollama: {
        status: string;
        endpoint: string;
        selectedModel: string;
      };
      gmail: {
        status: string;
        configured: boolean;
        userEmail?: string;
        transportUsed: string;
      };
      weather: {
        status: string;
        service: string;
        defaultLocation: string;
      };
      gemini: {
        configured: boolean;
        status: string;
      };
      groq: {
        configured: boolean;
        status: string;
      };
      providerMode: string;
    };
    lastRequest?: {
      type: string;
      timestamp: number;
      details?: string;
    } | null;
    lastError?: {
      source: string;
      timestamp: number;
      message: string;
    } | null;
  }>;

  // Perception Engine API (AURA 2.0 M2)
  perceptionCaptureAndAnalyze: () => Promise<PerceptionSnapshot>;
  perceptionGetActiveWindow: () => Promise<{
    activeWindow: ActiveWindowInfo | null;
    error?: string;
  }>;
  perceptionGetSnapshot: () => Promise<PerceptionSnapshot | null>;
  perceptionGetStatus: () => Promise<PerceptionStatus>;
  perceptionPause: () => Promise<PerceptionStatus>;
  perceptionResume: () => Promise<PerceptionStatus>;
  perceptionClear: () => Promise<{ cleared: boolean }>;

  // M2.1 Live Screen Viewing & M2.2 Vision Intelligence API
  perceptionListSources: () => Promise<CaptureSourceInfo[]>;
  perceptionLiveStart: (params: { sourceId: string; fps?: number }) => Promise<LiveViewingStatus>;
  perceptionLivePause: () => Promise<LiveViewingStatus>;
  perceptionLiveResume: () => Promise<LiveViewingStatus>;
  perceptionLiveStop: () => Promise<LiveViewingStatus>;
  perceptionLiveStatus: () => Promise<LiveViewingStatus>;
  perceptionVisionStatus: () => Promise<VisionModelStatus>;
  perceptionAnalyzeScreen: (params?: VisionAnalysisRequest) => Promise<VisionAnalysisResult>;
  perceptionCancelVision: (requestId?: string) => Promise<{ cancelled: boolean; requestId: string | null }>;
  onPerceptionVisionProgress: (callback: (evt: VisionProgressEvent) => void) => () => void;
  onPerceptionLiveFrame: (callback: (frame: LiveViewingFrame) => void) => () => void;
  onPerceptionLiveStatus: (callback: (status: LiveViewingStatus) => void) => () => void;
  onPerceptionSnapshotUpdated: (callback: (snapshot: PerceptionSnapshot | null) => void) => () => void;

  // M3.1 & M3.5 MasterOrchestrator API
  orchestratorRun: (params: OrchestratorRequest) => Promise<OrchestratorResult>;
  orchestratorCancel: (
    params: string | { requestId: string; reason?: string }
  ) => Promise<{ cancelled: boolean; requestId: string }>;
  orchestratorGetStatus: () => Promise<OrchestratorStatusSnapshot>;
  orchestratorSetEnabled: (params: { enabled: boolean }) => Promise<OrchestratorStatusSnapshot>;
  onOrchestratorProgress: (callback: (evt: OrchestratorProgressEvent) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

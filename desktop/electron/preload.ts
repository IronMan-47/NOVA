import { contextBridge, ipcRenderer } from 'electron';
import type { WindowMode } from '../src/types/window';
import type {
  OllamaConfig,
  OllamaModel,
  OllamaChatMessage,
  OllamaChunk,
} from '../src/services/ollama/types';
import type { ScreenCaptureResult } from '../src/types/screen';

contextBridge.exposeInMainWorld('electronAPI', {
  // Window API
  setWindowMode: (mode: WindowMode) => ipcRenderer.invoke('window:set-mode', mode),
  getWindowMode: () => ipcRenderer.invoke('window:get-mode'),
  setWindowPosition: (x: number, y: number) => ipcRenderer.invoke('window:set-position', x, y),
  getWindowPosition: () => ipcRenderer.invoke('window:get-position'),
  setWidgetSize: (size: { width: number; height: number }) =>
    ipcRenderer.invoke('window:set-widget-size', size),
  snapWidgetCorner: (corner: 'bottom-right' | 'bottom-left' | 'top-left' | 'top-right') =>
    ipcRenderer.invoke('window:snap-widget-corner', corner),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  setIgnoreMouseEvents: (ignore: boolean, forward = true) =>
    ipcRenderer.invoke('window:set-ignore-mouse-events', ignore, forward),
  onModeChanged: (callback: (mode: WindowMode) => void) => {
    const listener = (_event: any, mode: WindowMode) => callback(mode);
    ipcRenderer.on('window:mode-changed', listener);
    return () => {
      ipcRenderer.removeListener('window:mode-changed', listener);
    };
  },
  onShortcutTriggered: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('shortcut:toggle', listener);
    return () => {
      ipcRenderer.removeListener('shortcut:toggle', listener);
    };
  },
  getSystemInfo: () => ipcRenderer.invoke('system:info'),

  // Screen Awareness API (Milestone 3)
  captureScreen: (): Promise<ScreenCaptureResult> => ipcRenderer.invoke('screen:capture'),
  discardCapture: (captureId: string): Promise<boolean> =>
    ipcRenderer.invoke('screen:discard-capture', captureId),

  // Voice Interaction API (Milestone 4)
  voiceGetStatus: () => ipcRenderer.invoke('voice:status'),
  voiceGetConfig: () => ipcRenderer.invoke('voice:get-config'),
  voiceSaveConfig: (updates: { autoSpokenResponses: boolean }) =>
    ipcRenderer.invoke('voice:save-config', updates),
  voiceSynthesize: (text: string) => ipcRenderer.invoke('voice:synthesize', text),
  voiceOpenInSystemPlayer: (audioBase64: string) =>
    ipcRenderer.invoke('voice:open-in-system-player', audioBase64),
  voiceTranscribe: (payload: {
    audioBuffer?: ArrayBuffer | Uint8Array | string;
    audioBase64?: string;
    mimeType?: string;
    language?: string;
  }) => ipcRenderer.invoke('voice:transcribe', payload),
  voiceSetupRuntime: () => ipcRenderer.invoke('voice:setup-runtime'),

  // Ollama Native API
  ollamaGetConfig: (): Promise<OllamaConfig> => ipcRenderer.invoke('ollama:get-config'),
  ollamaSaveConfig: (updates: Partial<OllamaConfig>): Promise<{ config?: OllamaConfig; error?: string }> =>
    ipcRenderer.invoke('ollama:save-config', updates),
  ollamaCheckConnection: (
    endpoint?: string
  ): Promise<{ ok: boolean; version?: string; error?: string }> =>
    ipcRenderer.invoke('ollama:check-connection', endpoint),
  ollamaGetModels: (
    endpoint?: string
  ): Promise<{ models: OllamaModel[]; error?: string }> =>
    ipcRenderer.invoke('ollama:get-models', endpoint),
  ollamaChatStream: (params: {
    requestId: string;
    messages: OllamaChatMessage[];
    model?: string;
    captureId?: string;
    systemPrompt?: string;
  }): Promise<{ started: boolean; error?: string }> =>
    ipcRenderer.invoke('ollama:chat-stream', params),
  ollamaChatAbort: (requestId: string): Promise<void> =>
    ipcRenderer.invoke('ollama:chat-abort', requestId),
  ollamaGenerateVoiceSummary: (params: {
    userQuery?: string;
    writtenResponse: string;
    model?: string;
    retryInstruction?: string;
  }): Promise<{ summary: string; error?: string }> =>
    ipcRenderer.invoke('ollama:generate-voice-summary', params),
  ollamaAbortVoiceSummary: (): Promise<void> =>
    ipcRenderer.invoke('ollama:abort-voice-summary'),
  onOllamaChunk: (callback: (chunk: OllamaChunk) => void) => {
    const listener = (_event: any, chunk: OllamaChunk) => callback(chunk);
    ipcRenderer.on('ollama:chunk', listener);
    return () => {
      ipcRenderer.removeListener('ollama:chunk', listener);
    };
  },

  // Intelligence Engine & Model Manager API (Milestone 1)
  modelListProviders: () => ipcRenderer.invoke('model:list-providers'),
  modelGetActiveProvider: () => ipcRenderer.invoke('model:get-active-provider'),
  modelSetProvider: (providerId: string) => ipcRenderer.invoke('model:set-provider', providerId),
  modelGetActiveModel: () => ipcRenderer.invoke('model:get-active-model'),
  modelSetActiveModel: (modelName: string) => ipcRenderer.invoke('model:set-active-model', modelName),
  modelDiscoverModels: (providerId?: string) => ipcRenderer.invoke('model:discover-models', providerId),
  modelCheckHealth: (payload?: { providerId?: string; endpoint?: string }) =>
    ipcRenderer.invoke('model:check-health', payload),
  modelGetCapabilities: (modelName?: string) => ipcRenderer.invoke('model:get-capabilities', modelName),
  modelSelectForCapability: (payload: { capability: string; providerId?: string }) =>
    ipcRenderer.invoke('model:select-for-capability', payload),
  modelSetEndpoint: (payload: { providerId: string; endpoint: string }) =>
    ipcRenderer.invoke('model:set-endpoint', payload),
  modelChatStream: (params: {
    requestId: string;
    messages: OllamaChatMessage[];
    model?: string;
    captureId?: string;
    systemPrompt?: string;
  }) => ipcRenderer.invoke('model:chat-stream', params),
  modelChatAbort: (requestId: string) => ipcRenderer.invoke('model:chat-abort', requestId),
  onModelChunk: (callback: (chunk: OllamaChunk) => void) => {
    const listener = (_event: any, chunk: OllamaChunk) => callback(chunk);
    ipcRenderer.on('model:chunk', listener);
    return () => {
      ipcRenderer.removeListener('model:chunk', listener);
    };
  },

  // Desktop Application Launching & Closing API (Milestones 5.0 & 5.1)
  desktopGetApplications: () => ipcRenderer.invoke('desktop:get-applications'),
  desktopRefreshApplications: () => ipcRenderer.invoke('desktop:refresh-applications'),
  desktopLaunchApplication: (payload: { appId?: string; query?: string }) =>
    ipcRenderer.invoke('desktop:launch-application', payload),
  desktopCloseApplication: (payload: { appId?: string; query?: string }) =>
    ipcRenderer.invoke('desktop:close-application', payload),
  desktopCheckRunning: (payload: { appId?: string; query?: string }) =>
    ipcRenderer.invoke('desktop:check-running', payload),

  // Personal Context Profile API (Milestone 6)
  personalGetProfile: () => ipcRenderer.invoke('personal:get-profile'),
  personalSaveProfile: (profile: any) => ipcRenderer.invoke('personal:save-profile', profile),

  // First-Launch Onboarding & Ollama Readiness API (NOVA M3.6)
  onboardingGetState: () => ipcRenderer.invoke('onboarding:get-state'),
  onboardingComplete: (payload: any) => ipcRenderer.invoke('onboarding:complete', payload),
  modelCheckReadiness: () => ipcRenderer.invoke('model:check-readiness'),
  modelPullRequired: (payload: { modelName: string; confirmed: boolean }) =>
    ipcRenderer.invoke('model:pull-required', payload),
  modelCancelPull: (modelName: string) => ipcRenderer.invoke('model:cancel-pull', modelName),
  onModelPullProgress: (callback: (evt: any) => void) => {
    const listener = (_event: any, evt: any) => callback(evt);
    ipcRenderer.on('model:pull-progress', listener);
    return () => {
      ipcRenderer.removeListener('model:pull-progress', listener);
    };
  },

  // Reusable MCP Host Architecture API (Milestone 6)
  mcpListServers: () => ipcRenderer.invoke('mcp:list-servers'),
  mcpConnect: (serverId: string) => ipcRenderer.invoke('mcp:connect', serverId),
  mcpDisconnect: (serverId: string) => ipcRenderer.invoke('mcp:disconnect', serverId),
  mcpGetTools: () => ipcRenderer.invoke('mcp:get-tools'),
  mcpExecuteTool: (request: any) => ipcRenderer.invoke('mcp:execute-tool', request),
  mcpGmailGetAuth: () => ipcRenderer.invoke('mcp:gmail-get-auth'),
  mcpGmailSaveConfig: (payload: { clientId: string; clientSecret: string }) =>
    ipcRenderer.invoke('mcp:gmail-save-config', payload),
  mcpGmailStartOAuth: () => ipcRenderer.invoke('mcp:gmail-start-oauth'),
  mcpGmailDisconnect: () => ipcRenderer.invoke('mcp:gmail-disconnect'),

  // External Links
  openExternal: (url: string) => ipcRenderer.invoke('system:open-external', url),

  // Weather API (Phase 2)
  weatherGetCurrent: (location?: string) => ipcRenderer.invoke('weather:get-current', location),
  weatherGetDefaultLocation: () => ipcRenderer.invoke('weather:get-default-location'),
  weatherSetDefaultLocation: (location: string) =>
    ipcRenderer.invoke('weather:set-default-location', location),

  // Live Intelligence & Web Search API (Google Search Grounding & Groq Fallback)
  searchQuery: (query: string) => ipcRenderer.invoke('search:query', query),
  searchWeb: (query: string) => ipcRenderer.invoke('search:query', query),
  searchSaveKeys: (payload: { geminiApiKey?: string; groqApiKey?: string }) =>
    ipcRenderer.invoke('search:save-keys', payload),
  searchGetStatus: () => ipcRenderer.invoke('search:get-status'),
  searchSetProviderMode: (mode: 'gemini_only' | 'gemini_with_groq_fallback' | 'groq_only') =>
    ipcRenderer.invoke('search:set-provider-mode', mode),
  searchRemoveKeys: () => ipcRenderer.invoke('search:remove-keys'),
  searchSaveApiKey: (apiKey: string) =>
    ipcRenderer.invoke('search:save-keys', { geminiApiKey: apiKey }),
  searchRemoveApiKey: () => ipcRenderer.invoke('search:remove-keys'),
  // Diagnostics API
  diagnosticsGetInfo: () => ipcRenderer.invoke('diagnostics:get-info'),

  // Perception Engine API (AURA 2.0 M2)
  perceptionCaptureAndAnalyze: () => ipcRenderer.invoke('perception:capture-and-analyze'),
  perceptionGetActiveWindow: () => ipcRenderer.invoke('perception:get-active-window'),
  perceptionGetSnapshot: () => ipcRenderer.invoke('perception:get-snapshot'),
  perceptionGetStatus: () => ipcRenderer.invoke('perception:get-status'),
  perceptionPause: () => ipcRenderer.invoke('perception:pause'),
  perceptionResume: () => ipcRenderer.invoke('perception:resume'),
  perceptionClear: () => ipcRenderer.invoke('perception:clear'),

  // M2.1 Live Screen Viewing & M2.2 Vision Intelligence API
  perceptionListSources: () => ipcRenderer.invoke('perception:list-sources'),
  perceptionLiveStart: (params: { sourceId: string; fps?: number }) =>
    ipcRenderer.invoke('perception:live-start', params),
  perceptionLivePause: () => ipcRenderer.invoke('perception:live-pause'),
  perceptionLiveResume: () => ipcRenderer.invoke('perception:live-resume'),
  perceptionLiveStop: () => ipcRenderer.invoke('perception:live-stop'),
  perceptionLiveStatus: () => ipcRenderer.invoke('perception:live-status'),
  perceptionVisionStatus: () => ipcRenderer.invoke('perception:vision-status'),
  perceptionAnalyzeScreen: (params?: any) => ipcRenderer.invoke('perception:analyze-screen', params),
  perceptionCancelVision: (requestId?: string) =>
    ipcRenderer.invoke('perception:cancel-vision', requestId),
  onPerceptionVisionProgress: (callback: (evt: any) => void) => {
    const listener = (_event: any, evt: any) => callback(evt);
    ipcRenderer.on('perception:vision-progress', listener);
    return () => {
      ipcRenderer.removeListener('perception:vision-progress', listener);
    };
  },
  onPerceptionLiveFrame: (callback: (frame: any) => void) => {
    const listener = (_event: any, frame: any) => callback(frame);
    ipcRenderer.on('perception:live-frame', listener);
    return () => {
      ipcRenderer.removeListener('perception:live-frame', listener);
    };
  },
  onPerceptionLiveStatus: (callback: (status: any) => void) => {
    const listener = (_event: any, status: any) => callback(status);
    ipcRenderer.on('perception:live-status-changed', listener);
    return () => {
      ipcRenderer.removeListener('perception:live-status-changed', listener);
    };
  },
  onPerceptionSnapshotUpdated: (callback: (snapshot: any) => void) => {
    const listener = (_event: any, snapshot: any) => callback(snapshot);
    ipcRenderer.on('perception:snapshot-updated', listener);
    return () => {
      ipcRenderer.removeListener('perception:snapshot-updated', listener);
    };
  },

  // M3.1 & M3.5 MasterOrchestrator API (narrowly scoped, behind main-process feature flag)
  orchestratorRun: (params: any) => ipcRenderer.invoke('orchestrator:run', params),
  orchestratorCancel: (params: string | { requestId: string; reason?: string }) =>
    ipcRenderer.invoke('orchestrator:cancel', params),
  orchestratorGetStatus: () => ipcRenderer.invoke('orchestrator:status'),
  orchestratorSetEnabled: (params: { enabled: boolean }) =>
    ipcRenderer.invoke('orchestrator:set-enabled', params),
  onOrchestratorProgress: (callback: (event: any) => void) => {
    const listener = (_event: any, evt: any) => callback(evt);
    ipcRenderer.on('orchestrator:progress', listener);
    return () => {
      ipcRenderer.removeListener('orchestrator:progress', listener);
    };
  },
});

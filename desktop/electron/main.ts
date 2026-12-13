import { app, BrowserWindow, ipcMain, globalShortcut, screen, session, shell } from 'electron';
import path from 'path';
import fs from 'fs';
import { DEFAULT_WIDGET_HEIGHT, DEFAULT_WIDGET_WIDTH, WindowManager } from './windowManager';
import { OllamaService } from './ollamaService';
import { ScreenCaptureService } from './screenCaptureService';
import { PerceptionService } from './perception/PerceptionService';
import { LiveScreenViewer } from './perception/LiveScreenViewer';
import { VisionAnalysisService } from './perception/VisionAnalysisService';
import { ActiveWindowService } from './perception/ActiveWindowService';
import { LocalOcrService } from './perception/LocalOcrService';
import { UiElementExtractor } from './perception/UiElementExtractor';
import { VoiceRuntimeManager } from './voiceRuntimeManager';
import { ModelManager } from './intelligence/ModelManager';
import { ApplicationRegistry } from './applicationRegistry';
import { ApplicationLauncher } from './applicationLauncher';
import { ApplicationCloser } from './applicationCloser';
import { PersonalProfileManager } from './personalProfileManager';
import { SettingsStore } from './settingsStore';
import {
  getOnboardingStateSnapshot,
  completeOnboardingRegistration,
} from './onboardingManager';
import { MasterOrchestrator } from './orchestrator/MasterOrchestrator';
import { OrchestratorModelRouter } from './orchestrator/OrchestratorModelRouter';
import { registerOrchestratorIpcHandlers } from './orchestrator/orchestratorIpc';
import { McpClientManager } from './mcp/mcpClientManager';
import { GmailIntegration } from './mcp/gmailIntegration';
import { WeatherService } from './weather/weatherService';
import { LiveSearchService } from './search/liveSearchService';
import type { WindowMode } from '../src/types/window';
import type { OllamaConfig, OllamaChatMessage } from '../src/services/ollama/types';
import {
  validateWindowMode,
  validateRequestId,
  validateEndpoint,
  validateSaveConfig,
  validateChatStreamParams,
  validateCaptureId,
  validateTtsText,
  validateAudioPayload,
  validateVoiceConfig,
  validateVoiceSummaryParams,
  validateLaunchPayload,
  validateClosePayload,
  validateWeatherParams,
  validateSearchQueryParams,
  validateGmailConfig,
  validateApiKey,
  validateMcpExecution,
  validateProviderId,
  validateModelName,
  validateCapability,
  validateLocalLoopbackEndpoint,
  validateLiveStartParams,
  validateVisionAnalyzeParams,
} from './validation';

// Ensure consistent app name across dev and packaged modes for safeStorage encryption
app.setName('personal-assistant');

// Ensure speech & sound synthesis is never blocked by Chrome autoplay gesture heuristics
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Global error traps to prevent silent exits
process.on('uncaughtException', (err) => {
  console.error('[Electron Uncaught Exception]:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Electron Unhandled Rejection]:', reason);
});

let mainWindow: BrowserWindow | null = null;
let windowManager: WindowManager | null = null;
let ollamaService: OllamaService | null = null;
let modelManager: ModelManager | null = null;
let screenCaptureService: ScreenCaptureService | null = null;
let perceptionService: PerceptionService | null = null;
let liveScreenViewer: LiveScreenViewer | null = null;
let visionAnalysisService: VisionAnalysisService | null = null;
let voiceRuntimeManager: VoiceRuntimeManager | null = null;
let masterOrchestrator: MasterOrchestrator | null = null;

interface DiagnosticRecord {
  timestamp: number;
  type: string;
  details?: string;
}

interface DiagnosticError {
  timestamp: number;
  source: string;
  message: string;
}

let lastDiagnosticRequest: DiagnosticRecord | null = null;
let lastDiagnosticError: DiagnosticError | null = null;

function recordDiagnosticRequest(type: string, details?: string) {
  lastDiagnosticRequest = {
    timestamp: Date.now(),
    type,
    details: details ? String(details).substring(0, 100) : undefined,
  };
}

function recordDiagnosticError(source: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  lastDiagnosticError = {
    timestamp: Date.now(),
    source,
    message: message.substring(0, 200),
  };
}

function createMainWindow(): BrowserWindow {
  const primaryDisplay = screen.getPrimaryDisplay();
  const workArea = primaryDisplay.workArea;

  const initialWidth = DEFAULT_WIDGET_WIDTH;
  const initialHeight = DEFAULT_WIDGET_HEIGHT;
  const initialX = Math.round(workArea.x + workArea.width - initialWidth - 24);
  const initialY = Math.round(workArea.y + workArea.height - initialHeight - 24);

  const iconCandidates = [
    path.join(process.resourcesPath || '', 'icon.ico'),
    path.resolve(process.cwd(), 'build', 'icon.ico'),
    path.resolve(process.cwd(), 'public', 'icon.ico'),
    path.join(__dirname, 'icon.ico'),
  ];
  const windowIcon = iconCandidates.find((p) => p && fs.existsSync(p));

  const win = new BrowserWindow({
    title: 'NOVA — Neural Orchestration and Virtual Assistant',
    width: initialWidth,
    height: initialHeight,
    x: initialX,
    y: initialY,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    backgroundColor: '#00000000',
    icon: windowIcon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });

  windowManager = new WindowManager(win, 'widget');

  // If first-launch onboarding is required, open immediately into fullscreen wizard
  const initialOnboarding = getOnboardingStateSnapshot({
    settingsStore: SettingsStore.getInstance(),
    profileManager: PersonalProfileManager.getInstance(),
    voiceRuntimeManager,
  });

  if (initialOnboarding.needsOnboarding) {
    windowManager.setMode('fullscreen');
  } else {
    // If a saved position exists from a previous session, restore it immediately
    const savedPos = windowManager.getPosition();
    if (savedPos.x > 0 || savedPos.y > 0) {
      win.setPosition(Math.round(savedPos.x), Math.round(savedPos.y));
    }

    // Set click-through forwarding initially for transparent corners
    win.setIgnoreMouseEvents(true, { forward: true });
  }

  // Capture renderer logs
  win.webContents.on('console-message', (event: any, ...args: any[]) => {
    const msg = typeof event === 'object' && event?.message ? event.message : args[1];
    console.log(`[Renderer]: ${msg}`);
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    console.error(`[Renderer FailLoad]: (${errorCode}) ${errorDescription}`);
  });

  const isDev = process.argv.includes('--dev') || process.env.NODE_ENV === 'development';
  const distIndexPath = path.join(__dirname, '../dist/index.html');

  if (isDev) {
    win.loadURL('http://localhost:5173');
  } else if (fs.existsSync(distIndexPath)) {
    win.loadFile(distIndexPath);
  } else {
    win.loadURL('http://localhost:5173');
  }

  win.on('moved', () => {
    windowManager?.savePosition();
  });

  // Track renderer reload/navigation to abort active LLM requests (Milestone 2.1)
  let initialLoadDone = false;
  win.webContents.on('did-finish-load', () => {
    initialLoadDone = true;
  });

  win.webContents.on('did-start-navigation', (_event, _url, _isInPlace, isMainFrame) => {
    if (isMainFrame && initialLoadDone) {
      console.log('[Electron Main] Renderer navigation/reload detected. Aborting active inference streams.');
      masterOrchestrator?.cancelAll('Renderer navigation/reload detected.');
      modelManager?.abortAll();
      ollamaService?.abortAll();
    }
  });

  win.on('close', () => {
    masterOrchestrator?.cancelAll('Main window closing.');
    modelManager?.abortAll();
    ollamaService?.abortAll();
  });

  win.webContents.on('destroyed', () => {
    masterOrchestrator?.cancelAll('Main window destroyed.');
    modelManager?.abortAll();
    ollamaService?.abortAll();
  });

  return win;
}

// App lifecycle
app.whenReady().then(() => {
  screenCaptureService = new ScreenCaptureService();
  const sharedActiveWindow = new ActiveWindowService();
  const sharedOcr = new LocalOcrService();
  const sharedUiExtractor = new UiElementExtractor();
  perceptionService = new PerceptionService({
    screenCaptureService,
    activeWindowService: sharedActiveWindow,
    ocrService: sharedOcr,
    uiExtractor: sharedUiExtractor,
  });
  perceptionService.onSnapshotChange((snapshot) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('perception:snapshot-updated', snapshot);
    }
  });
  liveScreenViewer = new LiveScreenViewer({ screenCaptureService });
  liveScreenViewer.onFrame((frame) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('perception:live-frame', frame);
    }
  });
  liveScreenViewer.onStatusChange((status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('perception:live-status-changed', status);
    }
  });
  modelManager = ModelManager.getInstance(screenCaptureService);
  visionAnalysisService = new VisionAnalysisService({
    modelManager,
    screenCaptureService,
    activeWindowService: sharedActiveWindow,
    ocrService: sharedOcr,
    uiExtractor: sharedUiExtractor,
    liveViewer: liveScreenViewer,
    perceptionService,
  });
  visionAnalysisService.onProgress((evt) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('perception:vision-progress', evt);
    }
  });
  ollamaService = modelManager.getOllamaEngine() as unknown as OllamaService;
  voiceRuntimeManager = new VoiceRuntimeManager();
  masterOrchestrator = new MasterOrchestrator({
    modelRouter: new OrchestratorModelRouter({ modelManager }),
    perceptionService,
    visionAnalysisService,
    activeWindowService: sharedActiveWindow,
    applicationRegistry: ApplicationRegistry.getInstance(),
    applicationCloser: ApplicationCloser.getInstance(),
    liveSearchService: LiveSearchService.getInstance(),
    weatherService: WeatherService.getInstance(),
    mcpClientManager: McpClientManager.getInstance(),
    profileManager: PersonalProfileManager.getInstance(),
    settingsStore: SettingsStore.getInstance(),
    getMainWindow: () => mainWindow,
  });
  masterOrchestrator.onProgress((evt) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('orchestrator:progress', evt);
    }
  });

  // Configure strict security permissions for microphone
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details: any) => {
    // Only allow media/audio for the trusted application window
    if (mainWindow && !mainWindow.isDestroyed() && webContents && webContents.id === mainWindow.webContents.id) {
      if (permission === 'media') {
        const mediaTypes = (details && 'mediaTypes' in details ? details.mediaTypes : []) || [];
        if (mediaTypes.includes('video')) {
          return callback(false); // Strictly deny camera access
        }
        return callback(true); // Allow microphone
      }
    }
    callback(false); // Deny all other permissions & origins
  });

  session.defaultSession.setPermissionCheckHandler((webContents, permission, _requestingOrigin, details: any) => {
    if (mainWindow && !mainWindow.isDestroyed() && webContents && webContents.id === mainWindow.webContents.id) {
      if (permission === 'media') {
        if (details?.mediaType === 'video') return false;
        return true;
      }
    }
    return false;
  });

  mainWindow = createMainWindow();

  // Non-blocking initial application scan (Milestone 5 Final)
  ApplicationRegistry.getInstance().scanAsync().catch((err) => {
    console.warn('[Electron Main] Initial application scanAsync warning:', err);
  });

  // Register Global Shortcut: Ctrl+Shift+Space to toggle assistant
  try {
    const registered = globalShortcut.register('CommandOrControl+Shift+Space', () => {
      console.log('[Shortcut] Ctrl+Shift+Space triggered');
      windowManager?.toggle();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('shortcut:toggle');
      }
    });

    if (registered) {
      console.log('[Electron Main] Global shortcut CommandOrControl+Shift+Space registered.');
    } else {
      console.warn('[Electron Main] Shortcut registration failed or conflict detected.');
    }
  } catch (err) {
    console.error('Failed to register shortcut CommandOrControl+Shift+Space:', err);
  }

  // Window IPC Handlers with strict runtime validation (Milestone 2.1)
  ipcMain.handle('window:set-mode', async (_event, mode: unknown) => {
    const valRes = validateWindowMode(mode);
    if (!valRes.valid || !valRes.value) {
      console.warn(`[IPC] window:set-mode rejected: ${valRes.error}`);
      throw new Error(valRes.error || 'Invalid window mode');
    }

    console.log(`[IPC] window:set-mode -> ${valRes.value}`);
    try {
      await windowManager?.setMode(valRes.value);
    } catch (err) {
      console.error('[IPC] window:set-mode error:', err);
      throw err;
    }
  });

  ipcMain.handle('window:get-mode', () => {
    return windowManager?.getMode() ?? 'widget';
  });

  ipcMain.handle('window:set-position', (_event, x: unknown, y: unknown) => {
    if (
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      Math.abs(x) > 20000 ||
      Math.abs(y) > 20000
    ) {
      console.warn(`[IPC] window:set-position rejected: invalid coordinates (${x}, ${y})`);
      return;
    }
    windowManager?.setPosition(x, y);
  });

  ipcMain.handle('window:get-position', () => {
    return windowManager?.getPosition() ?? { x: 0, y: 0 };
  });

  ipcMain.handle('window:set-widget-size', (_event, size: unknown) => {
    if (
      !size ||
      typeof size !== 'object' ||
      typeof (size as any).width !== 'number' ||
      typeof (size as any).height !== 'number' ||
      !Number.isFinite((size as any).width) ||
      !Number.isFinite((size as any).height)
    ) {
      return;
    }
    windowManager?.setWidgetSize((size as any).width, (size as any).height);
  });

  ipcMain.handle('window:snap-widget-corner', (_event, corner: unknown) => {
    const allowed = new Set(['bottom-right', 'bottom-left', 'top-left', 'top-right']);
    if (typeof corner !== 'string' || !allowed.has(corner)) {
      return null;
    }
    return windowManager?.snapWidgetToCorner(corner as any) ?? null;
  });

  ipcMain.handle('window:close', async () => {
    console.log('[IPC] window:close -> returning to widget mode');
    try {
      await windowManager?.setMode('widget');
    } catch (err) {
      console.error('[IPC] window:close error:', err);
    }
  });

  ipcMain.handle('window:set-ignore-mouse-events', (_event, ignore: unknown, forward: unknown = true) => {
    if (typeof ignore !== 'boolean') {
      console.warn('[IPC] window:set-ignore-mouse-events rejected: ignore must be a boolean');
      return;
    }
    try {
      windowManager?.setIgnoreMouseEvents(ignore, Boolean(forward));
    } catch (err) {
      console.error('[IPC] window:set-ignore-mouse-events error:', err);
    }
  });

  ipcMain.handle('system:info', () => {
    return {
      platform: process.platform,
      arch: process.arch,
      version: app.getVersion(),
    };
  });

  // Ollama Native IPC Handlers with strict runtime validation (Milestone 2.1)
  ipcMain.handle('ollama:get-config', () => {
    return ollamaService?.getConfig();
  });

  ipcMain.handle('ollama:save-config', (_event, updates: unknown) => {
    const valRes = validateSaveConfig(updates);
    if (!valRes.valid || !valRes.value) {
      console.warn(`[IPC] ollama:save-config rejected: ${valRes.error}`);
      return { config: ollamaService?.getConfig(), error: valRes.error };
    }
    return ollamaService?.saveConfig(valRes.value);
  });

  ipcMain.handle('ollama:check-connection', async (_event, endpoint?: unknown) => {
    if (endpoint !== undefined && endpoint !== null) {
      const epVal = validateEndpoint(endpoint);
      if (!epVal.valid || !epVal.value) {
        return { ok: false, error: epVal.error || 'Invalid loopback endpoint.' };
      }
      return await ollamaService?.checkConnection(epVal.value);
    }
    return await ollamaService?.checkConnection();
  });

  ipcMain.handle('ollama:get-models', async (_event, endpoint?: unknown) => {
    if (endpoint !== undefined && endpoint !== null) {
      const epVal = validateEndpoint(endpoint);
      if (!epVal.valid || !epVal.value) {
        return { models: [], error: epVal.error || 'Invalid loopback endpoint.' };
      }
      return await ollamaService?.getModels(epVal.value);
    }
    return await ollamaService?.getModels();
  });

  ipcMain.handle('ollama:chat-stream', async (_event, params: unknown) => {
    const valRes = validateChatStreamParams(params);
    if (!valRes.valid || !valRes.value) {
      console.warn(`[IPC] ollama:chat-stream rejected: ${valRes.error}`);
      return { started: false, error: valRes.error };
    }

    if (!mainWindow || mainWindow.isDestroyed()) {
      return { started: false, error: 'Main window is not available.' };
    }
    // Route chat inference through the active ModelManager provider
    if (modelManager) {
      return await modelManager.chatStream(mainWindow, valRes.value);
    }
    return await ollamaService?.chatStream(mainWindow, valRes.value);
  });

  ipcMain.handle('ollama:chat-abort', (_event, requestId: unknown) => {
    const valRes = validateRequestId(requestId);
    if (!valRes.valid || !valRes.value) {
      console.warn(`[IPC] ollama:chat-abort rejected: ${valRes.error}`);
      return;
    }
    modelManager?.abort(valRes.value);
    ollamaService?.abortChat(valRes.value);
  });

  ipcMain.handle('model:chat-stream', async (_event, params: unknown) => {
    const valRes = validateChatStreamParams(params);
    if (!valRes.valid || !valRes.value) {
      console.warn(`[IPC] model:chat-stream rejected: ${valRes.error}`);
      return { started: false, error: valRes.error };
    }

    if (!mainWindow || mainWindow.isDestroyed()) {
      return { started: false, error: 'Main window is not available.' };
    }
    if (modelManager) {
      return await modelManager.chatStream(mainWindow, valRes.value);
    }
    return { started: false, error: 'ModelManager not initialized' };
  });

  ipcMain.handle('model:chat-abort', (_event, requestId: unknown) => {
    const valRes = validateRequestId(requestId);
    if (!valRes.valid || !valRes.value) {
      return;
    }
    modelManager?.abort(valRes.value);
  });

  // Milestone 4.2: Voice Summary IPC Handlers
  ipcMain.handle('ollama:generate-voice-summary', async (_event, params: unknown) => {
    const valRes = validateVoiceSummaryParams(params);
    if (!valRes.valid || !valRes.value) {
      console.warn(`[IPC] ollama:generate-voice-summary rejected: ${valRes.error}`);
      return { summary: '', error: valRes.error };
    }
    if (!ollamaService) {
      return { summary: '', error: 'Ollama service not initialized' };
    }
    return await ollamaService.generateVoiceSummary(valRes.value);
  });

  ipcMain.handle('ollama:abort-voice-summary', () => {
    ollamaService?.abortSummary();
  });

  // Intelligence Engine & Model Manager IPC Handlers (Milestone 1)
  ipcMain.handle('model:list-providers', async () => {
    if (!modelManager) return [];
    return await modelManager.listProviders();
  });

  ipcMain.handle('model:get-active-provider', () => {
    return modelManager?.getActiveProviderId() ?? 'ollama';
  });

  ipcMain.handle('model:set-provider', (_event, providerId: unknown) => {
    const valRes = validateProviderId(providerId);
    if (!valRes.valid || !valRes.value) {
      return { success: false, error: valRes.error || 'Invalid provider ID' };
    }
    return modelManager?.setActiveProvider(valRes.value) ?? { success: false, error: 'ModelManager not initialized' };
  });

  ipcMain.handle('model:get-active-model', () => {
    return modelManager?.getActiveModel() ?? 'qwen3.5:4b';
  });

  ipcMain.handle('model:set-active-model', (_event, modelName: unknown) => {
    const valRes = validateModelName(modelName);
    if (!valRes.valid || !valRes.value) {
      return { success: false, error: valRes.error || 'Invalid model name' };
    }
    return modelManager?.setActiveModel(valRes.value) ?? { success: false, error: 'ModelManager not initialized' };
  });

  ipcMain.handle('model:discover-models', async (_event, providerId?: unknown) => {
    if (!modelManager) return [];
    if (providerId !== undefined && providerId !== null) {
      const valRes = validateProviderId(providerId);
      if (!valRes.valid || !valRes.value) {
        return [];
      }
      return await modelManager.discoverModels(valRes.value);
    }
    return await modelManager.discoverModels();
  });

  ipcMain.handle('model:check-health', async (_event, payload?: unknown) => {
    if (!modelManager) return { ok: false, error: 'ModelManager not initialized' };
    let providerId: string | undefined;
    let endpoint: string | undefined;

    if (payload && typeof payload === 'object') {
      const p = payload as Record<string, unknown>;
      if ('providerId' in p && p.providerId !== undefined) {
        const valRes = validateProviderId(p.providerId);
        if (valRes.valid && valRes.value) {
          providerId = valRes.value;
        }
      }
      if ('endpoint' in p && p.endpoint !== undefined) {
        const epRes = validateLocalLoopbackEndpoint(p.endpoint, providerId || 'Engine');
        if (epRes.valid && epRes.value) {
          endpoint = epRes.value;
        } else {
          return { ok: false, error: epRes.error || 'Invalid loopback endpoint' };
        }
      }
    }

    return await modelManager.checkHealth(providerId, endpoint);
  });

  ipcMain.handle('model:get-capabilities', (_event, modelName?: unknown) => {
    if (!modelManager) return null;
    if (modelName !== undefined && modelName !== null) {
      const valRes = validateModelName(modelName);
      if (valRes.valid && valRes.value) {
        return modelManager.getModelCapabilities(valRes.value);
      }
    }
    return modelManager.getModelCapabilities();
  });

  ipcMain.handle('model:select-for-capability', async (_event, payload: unknown) => {
    if (!modelManager) return null;
    if (!payload || typeof payload !== 'object') {
      return null;
    }
    const p = payload as Record<string, unknown>;
    const capRes = validateCapability(p.capability);
    if (!capRes.valid || !capRes.value) {
      return null;
    }
    let providerId: string | undefined;
    if ('providerId' in p && p.providerId !== undefined) {
      const valRes = validateProviderId(p.providerId);
      if (valRes.valid) providerId = valRes.value;
    }
    return await modelManager.selectModelForCapability(capRes.value, providerId);
  });

  ipcMain.handle('model:set-endpoint', (_event, payload: unknown) => {
    if (!modelManager) return { ok: false, error: 'ModelManager not initialized' };
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: 'Payload must be an object with providerId and endpoint.' };
    }
    const { providerId, endpoint } = payload as any;
    const pRes = validateProviderId(providerId);
    if (!pRes.valid || !pRes.value) return { ok: false, error: pRes.error || 'Invalid provider ID' };
    const epRes = validateLocalLoopbackEndpoint(endpoint, pRes.value);
    if (!epRes.valid || !epRes.value) return { ok: false, error: epRes.error || 'Invalid endpoint' };
    return modelManager.setProviderEndpoint(pRes.value, epRes.value);
  });


  // Screen Awareness IPC Handlers (Milestone 3)
  ipcMain.handle('screen:capture', async () => {
    if (!screenCaptureService) {
      throw new Error('Screen capture service not initialized.');
    }
    return await screenCaptureService.capturePrimaryDisplay(mainWindow);
  });

  ipcMain.handle('screen:discard-capture', (_event, captureId: unknown) => {
    const valRes = validateCaptureId(captureId);
    if (!valRes.valid || !valRes.value) {
      console.warn(`[IPC] screen:discard-capture rejected: ${valRes.error}`);
      return false;
    }
    return screenCaptureService?.discardCapture(valRes.value) ?? false;
  });

  // Perception Engine IPC Handlers (AURA 2.0 M2)
  ipcMain.handle('perception:capture-and-analyze', async () => {
    if (!perceptionService) {
      throw new Error('Perception service not initialized.');
    }
    return await perceptionService.captureAndPerceive(mainWindow);
  });

  ipcMain.handle('perception:get-active-window', async () => {
    if (!perceptionService) {
      return { activeWindow: null, error: 'Perception service not initialized.' };
    }
    const res = await perceptionService.inspectActiveWindow();
    return { activeWindow: res.activeWindow, error: res.error };
  });

  ipcMain.handle('perception:get-snapshot', () => {
    return perceptionService?.getLatestSnapshot() ?? null;
  });

  ipcMain.handle('perception:get-status', () => {
    if (!perceptionService) {
      return {
        observationPaused: false,
        hasActiveSnapshot: false,
        lastCaptureTimestamp: null,
        ocrAvailable: false,
        activeWindowSupported: process.platform === 'win32',
      };
    }
    return perceptionService.getStatus();
  });

  ipcMain.handle('perception:pause', () => {
    if (!perceptionService) {
      throw new Error('Perception service not initialized.');
    }
    return perceptionService.pauseObservation();
  });

  ipcMain.handle('perception:resume', () => {
    if (!perceptionService) {
      throw new Error('Perception service not initialized.');
    }
    return perceptionService.resumeObservation();
  });

  ipcMain.handle('perception:clear', () => {
    perceptionService?.clearContext();
    return { cleared: true };
  });

  // M2.1 Live Screen Viewing IPC Handlers
  ipcMain.handle('perception:list-sources', async () => {
    if (!screenCaptureService) {
      return [];
    }
    return await screenCaptureService.listCaptureSources();
  });

  ipcMain.handle('perception:live-start', async (_event, params: unknown) => {
    if (!liveScreenViewer) {
      throw new Error('Live screen viewer not initialized.');
    }
    const valRes = validateLiveStartParams(params);
    if (!valRes.valid || !valRes.value) {
      throw new Error(valRes.error || 'Invalid live viewing parameters.');
    }
    return await liveScreenViewer.start(valRes.value.sourceId, { fps: valRes.value.fps });
  });

  ipcMain.handle('perception:live-pause', () => {
    if (!liveScreenViewer) throw new Error('Live screen viewer not initialized.');
    return liveScreenViewer.pause();
  });

  ipcMain.handle('perception:live-resume', () => {
    if (!liveScreenViewer) throw new Error('Live screen viewer not initialized.');
    return liveScreenViewer.resume();
  });

  ipcMain.handle('perception:live-stop', () => {
    if (!liveScreenViewer) throw new Error('Live screen viewer not initialized.');
    return liveScreenViewer.stop();
  });

  ipcMain.handle('perception:live-status', () => {
    if (!liveScreenViewer) {
      return {
        state: 'stopped',
        sessionId: null,
        sourceId: null,
        sourceName: null,
        fps: 3,
        frameCount: 0,
        lastFrameTimestamp: null,
        error: null,
      };
    }
    return liveScreenViewer.getStatus();
  });

  // M2.2 Qwen3-VL 8B Vision Intelligence IPC Handlers
  ipcMain.handle('perception:vision-status', async () => {
    if (!modelManager) {
      return { targetModel: 'qwen3-vl:8b', available: false, providerId: 'ollama', error: 'ModelManager not initialized.' };
    }
    return await modelManager.getVisionModelStatus();
  });

  ipcMain.handle('perception:analyze-screen', async (_event, params: unknown) => {
    if (!visionAnalysisService) {
      throw new Error('Vision analysis service not initialized.');
    }
    const valRes = validateVisionAnalyzeParams(params);
    if (!valRes.valid || !valRes.value) {
      throw new Error(valRes.error || 'Invalid vision analysis parameters.');
    }
    return await visionAnalysisService.analyzeCurrentScreen(valRes.value, mainWindow);
  });

  ipcMain.handle('perception:cancel-vision', (_event, requestId: unknown) => {
    if (!visionAnalysisService) {
      return { cancelled: false, requestId: null };
    }
    const cleanId = typeof requestId === 'string' && requestId.trim() ? requestId.trim() : undefined;
    return visionAnalysisService.cancelAnalysis(cleanId);
  });

  // M3.1 MasterOrchestrator IPC Handlers (narrowly scoped, behind main-process feature flag)
  registerOrchestratorIpcHandlers({
    ipcMain,
    getMainWindow: () => mainWindow,
    getOrchestrator: () => masterOrchestrator,
    settingsStore: SettingsStore.getInstance(),
  });

  // Voice Interaction IPC Handlers (Milestone 4)
  ipcMain.handle('voice:status', async () => {
    if (!voiceRuntimeManager) {
      return { available: false, ready: false, error: 'Voice runtime manager not initialized.' };
    }
    return await voiceRuntimeManager.getStatus();
  });

  ipcMain.handle('voice:get-config', () => {
    return voiceRuntimeManager?.getConfig() ?? { autoSpokenResponses: false };
  });

  ipcMain.handle('voice:save-config', (_event, updates: unknown) => {
    const valRes = validateVoiceConfig(updates);
    if (!valRes.valid || !valRes.value) {
      console.warn(`[IPC] voice:save-config rejected: ${valRes.error}`);
      return voiceRuntimeManager?.getConfig() ?? { autoSpokenResponses: false };
    }
    return voiceRuntimeManager?.saveConfig(valRes.value) ?? { autoSpokenResponses: false };
  });

  ipcMain.handle('voice:synthesize', async (_event, text: unknown) => {
    const valRes = validateTtsText(text);
    if (!valRes.valid || !valRes.value) {
      console.warn(`[IPC] voice:synthesize rejected: ${valRes.error}`);
      throw new Error(valRes.error || 'Invalid TTS text');
    }
    if (!voiceRuntimeManager) {
      throw new Error('Voice runtime manager not initialized.');
    }
    return await voiceRuntimeManager.synthesize(valRes.value);
  });

  ipcMain.handle('voice:transcribe', async (_event, payload: unknown) => {
    const valRes = validateAudioPayload(payload);
    if (!valRes.valid || !valRes.value) {
      console.warn(`[IPC] voice:transcribe rejected: ${valRes.error}`);
      throw new Error(valRes.error || 'Invalid audio payload');
    }
    if (!voiceRuntimeManager) {
      throw new Error('Voice runtime manager not initialized.');
    }
    return await voiceRuntimeManager.transcribe(valRes.value.audioBase64, valRes.value.language);
  });

  ipcMain.handle('voice:setup-runtime', async () => {
    if (!voiceRuntimeManager) {
      return { ok: false, message: 'Voice runtime manager not initialized.' };
    }
    return await voiceRuntimeManager.setupRuntime();
  });

  // Diagnostic: Optional playback via Windows default media player (Milestone 4.1)
  ipcMain.handle('voice:open-in-system-player', async (_event, audioBase64: unknown) => {
    if (typeof audioBase64 !== 'string' || !audioBase64.trim()) {
      throw new Error('Invalid audio data provided for system player diagnostic.');
    }
    const voiceHome =
      voiceRuntimeManager?.getVoiceHome() ||
      process.env.NOVA_VOICE_RUNTIME ||
      process.env.AURA_VOICE_RUNTIME ||
      path.join(process.env.LOCALAPPDATA || '', 'NOVA', 'voice-runtime');
    const verificationDir = path.join(voiceHome, 'verification');
    if (!fs.existsSync(verificationDir)) {
      fs.mkdirSync(verificationDir, { recursive: true });
    }
    const testWavPath = path.join(verificationDir, 'nova-diagnostic.wav');
    const buffer = Buffer.from(audioBase64, 'base64');
    fs.writeFileSync(testWavPath, buffer);
    console.log(`[Diagnostic] Exported diagnostic WAV to ${testWavPath}, opening in Windows default player.`);
    await shell.openPath(testWavPath);
    return { success: true, path: testWavPath };
  });

  // Desktop Application Launching API (Milestone 5.0)
  ipcMain.handle('desktop:get-applications', async () => {
    return await ApplicationRegistry.getInstance().getApplicationsAsync();
  });

  ipcMain.handle('desktop:refresh-applications', async () => {
    return await ApplicationRegistry.getInstance().refreshAsync();
  });

  ipcMain.handle('desktop:launch-application', async (_event, payload: unknown) => {
    const valRes = validateLaunchPayload(payload);
    if (!valRes.valid || !valRes.value) {
      console.warn(`[IPC] desktop:launch-application rejected: ${valRes.error}`);
      return {
        operationId: `op_rejected_${Date.now()}`,
        requestedQuery: typeof payload === 'object' && payload !== null ? (payload as any).query || (payload as any).appId || '' : String(payload),
        requestedTime: Date.now(),
        status: 'FAILED',
        error: valRes.error || 'Invalid launch payload.',
        message: 'Launch payload failed validation.',
      };
    }
    recordDiagnosticRequest('desktop_launch', valRes.value.query || valRes.value.appId);
    const res = await ApplicationLauncher.getInstance().launch(valRes.value);
    if (res.status === 'FAILED') {
      recordDiagnosticError('desktop_launch', res.error || res.message || 'Launch failed');
    }
    return res;
  });

  // Desktop Application Graceful Closing API (Milestone 5.1)
  ipcMain.handle('desktop:close-application', async (_event, payload: unknown) => {
    const valRes = validateClosePayload(payload);
    if (!valRes.valid || !valRes.value) {
      console.warn(`[IPC] desktop:close-application rejected: ${valRes.error}`);
      return {
        operationId: `op_rejected_${Date.now()}`,
        requestedQuery: typeof payload === 'object' && payload !== null ? (payload as any).query || (payload as any).appId || '' : String(payload),
        requestedTime: Date.now(),
        status: 'FAILED',
        error: valRes.error || 'Invalid close payload.',
        message: 'Close payload failed validation.',
      };
    }
    recordDiagnosticRequest('desktop_close', valRes.value.query || valRes.value.appId);
    const res = await ApplicationCloser.getInstance().close(valRes.value);
    if (res.status === 'FAILED') {
      recordDiagnosticError('desktop_close', res.error || res.message || 'Close failed');
    }
    return res;
  });

  ipcMain.handle('desktop:check-running', async (_event, payload: unknown) => {
    const valRes = validateClosePayload(payload);
    if (!valRes.valid || !valRes.value) {
      return { isRunning: false, runningCount: 0, instances: [] };
    }
    return await ApplicationCloser.getInstance().checkRunning(valRes.value);
  });

  // Personal Context Profile IPC Handlers (Milestone 6)
  ipcMain.handle('personal:get-profile', () => {
    return PersonalProfileManager.getInstance().getProfile();
  });

  ipcMain.handle('personal:save-profile', (_event, profile: any) => {
    if (typeof profile === 'object' && profile !== null) {
      return PersonalProfileManager.getInstance().saveProfile(profile);
    }
    return false;
  });

  // First-Launch Onboarding & Ollama Readiness IPC Handlers (NOVA M3.6)
  ipcMain.handle('onboarding:get-state', () => {
    return getOnboardingStateSnapshot({
      settingsStore: SettingsStore.getInstance(),
      profileManager: PersonalProfileManager.getInstance(),
      voiceRuntimeManager,
    });
  });

  ipcMain.handle('onboarding:complete', (_event, payload: any) => {
    return completeOnboardingRegistration(payload, {
      settingsStore: SettingsStore.getInstance(),
      profileManager: PersonalProfileManager.getInstance(),
      voiceRuntimeManager,
    });
  });

  ipcMain.handle('model:check-readiness', async () => {
    if (!modelManager) {
      return {
        checkedAt: Date.now(),
        endpoint: 'http://127.0.0.1:11434',
        installState: 'not_detected',
        reachable: false,
        executableDetected: false,
        statusDetail: 'ModelManager not initialized.',
        readinessLevel: 'ollama_unavailable',
        chatReady: false,
        visionReady: false,
        fullyReady: false,
        requiredModels: [],
        installedModelNames: [],
        downloadUrl: 'https://ollama.com/download/windows',
      };
    }
    return await modelManager.checkEnvironmentReadiness();
  });

  ipcMain.handle('model:pull-required', async (_event, payload: unknown) => {
    if (!modelManager) {
      return { ok: false, error: 'ModelManager not initialized.' };
    }
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: 'Invalid model download request.' };
    }
    const rec = payload as Record<string, unknown>;
    return await modelManager.pullRequiredModel(
      {
        modelName: typeof rec.modelName === 'string' ? rec.modelName : '',
        confirmed: rec.confirmed === true,
      },
      mainWindow
    );
  });

  ipcMain.handle('model:cancel-pull', (_event, modelName: unknown) => {
    if (!modelManager || typeof modelName !== 'string') return false;
    return modelManager.cancelModelPull(modelName);
  });

  // Reusable MCP Host & Client Manager IPC Handlers (Milestone 6)
  ipcMain.handle('mcp:list-servers', () => {
    return McpClientManager.getInstance().getServers();
  });

  ipcMain.handle('mcp:connect', async (_event, serverId: string) => {
    return await McpClientManager.getInstance().connectServer(serverId);
  });

  ipcMain.handle('mcp:disconnect', async (_event, serverId: string) => {
    return await McpClientManager.getInstance().disconnectServer(serverId);
  });

  ipcMain.handle('mcp:get-tools', async () => {
    return await McpClientManager.getInstance().getAllTools();
  });

  ipcMain.handle('mcp:execute-tool', async (_event, payload: unknown) => {
    const valRes = validateMcpExecution(payload);
    if (!valRes.valid || !valRes.value) {
      return {
        success: false,
        toolName: typeof payload === 'object' && payload !== null ? (payload as any).toolName || 'unknown' : 'unknown',
        error: valRes.error || 'Invalid MCP execution payload.',
      };
    }
    recordDiagnosticRequest(`mcp_${valRes.value.toolName}`, JSON.stringify(valRes.value.parameters || {}));
    const res = await McpClientManager.getInstance().executeTool(valRes.value);
    if (!res.success && !res.requiresConfirmation) {
      recordDiagnosticError(`mcp_${valRes.value.toolName}`, res.error || 'Execution failed');
    }
    return res;
  });

  // Gmail MCP OAuth & Configuration Handlers
  ipcMain.handle('mcp:gmail-get-auth', () => {
    return GmailIntegration.getInstance().getAuthConfig();
  });

  ipcMain.handle('mcp:gmail-save-config', (_event, payload: unknown) => {
    const valRes = validateGmailConfig(payload);
    if (!valRes.valid || !valRes.value) {
      return { success: false, message: valRes.error || 'Invalid Gmail configuration.' };
    }
    return GmailIntegration.getInstance().saveConfig(valRes.value.clientId, valRes.value.clientSecret);
  });

  ipcMain.handle('mcp:gmail-start-oauth', async () => {
    return await GmailIntegration.getInstance().startOAuthFlow();
  });

  ipcMain.handle('mcp:gmail-disconnect', () => {
    return GmailIntegration.getInstance().disconnect();
  });

  // Open External URL Handler
  ipcMain.handle('system:open-external', async (_event, targetUrl: string) => {
    if (typeof targetUrl === 'string' && /^https?:\/\//i.test(targetUrl)) {
      await shell.openExternal(targetUrl);
      return { success: true };
    }
    return { success: false, error: 'Invalid URL' };
  });

  // Weather Handlers (Phase 2 & OpenCode Reliability)
  ipcMain.handle('weather:get-current', async (_event, location?: unknown) => {
    const valRes = validateWeatherParams(location);
    if (!valRes.valid || !valRes.value) {
      return {
        success: false,
        locationName: String(location || ''),
        country: '',
        error: valRes.error || 'Invalid weather location query.',
      };
    }
    recordDiagnosticRequest('weather', valRes.value.location);
    const res = await WeatherService.getInstance().getWeather(valRes.value.location);
    if (!res.success) {
      recordDiagnosticError('weather', res.error || 'Weather lookup failed');
    }
    return res;
  });

  ipcMain.handle('weather:get-default-location', () => {
    return WeatherService.getInstance().getDefaultLocation();
  });

  ipcMain.handle('weather:set-default-location', (_event, location: unknown) => {
    const valRes = validateWeatherParams(location);
    if (!valRes.valid || !valRes.value?.location) {
      return { success: false, error: valRes.error || 'Invalid default location.' };
    }
    WeatherService.getInstance().setDefaultLocation(valRes.value.location);
    return { success: true, location: WeatherService.getInstance().getDefaultLocation() };
  });

  // Google Live Intelligence & Groq Secondary Fallback Search Handlers
  ipcMain.handle('search:query', async (_event, query: unknown) => {
    const valRes = validateSearchQueryParams(query);
    if (!valRes.valid || !valRes.value) {
      return {
        success: false,
        query: String(query || ''),
        provider: 'gemini',
        text: '',
        sources: [],
        formattedReport: '',
        spokenSummary: '',
        error: valRes.error || 'Invalid search query.',
      };
    }
    recordDiagnosticRequest('search', valRes.value.query);
    const res = await LiveSearchService.getInstance().search(valRes.value.query);
    if (!res.success) {
      recordDiagnosticError('search', res.error || 'Search lookup failed');
    }
    return res;
  });

  // Backward compatibility alias
  ipcMain.handle('search:web', async (_event, query: unknown) => {
    const valRes = validateSearchQueryParams(query);
    if (!valRes.valid || !valRes.value) {
      return {
        success: false,
        query: String(query || ''),
        provider: 'gemini',
        text: '',
        sources: [],
        formattedReport: '',
        spokenSummary: '',
        error: valRes.error || 'Invalid search query.',
      };
    }
    recordDiagnosticRequest('search', valRes.value.query);
    const res = await LiveSearchService.getInstance().search(valRes.value.query);
    if (!res.success) {
      recordDiagnosticError('search', res.error || 'Search lookup failed');
    }
    return res;
  });

  ipcMain.handle('search:save-keys', (_event, payload: unknown) => {
    if (typeof payload !== 'object' || payload === null) {
      return { success: false, message: 'Invalid search credentials payload.' };
    }
    const record = payload as Record<string, unknown>;
    const keys: { geminiApiKey?: string; groqApiKey?: string } = {};

    if ('geminiApiKey' in record && record.geminiApiKey !== undefined) {
      if (typeof record.geminiApiKey === 'string' && record.geminiApiKey.trim()) {
        const val = validateApiKey(record.geminiApiKey, 'Gemini API Key');
        if (!val.valid) return { success: false, message: val.error };
        keys.geminiApiKey = val.value;
      } else if (record.geminiApiKey === '') {
        keys.geminiApiKey = '';
      }
    }

    if ('groqApiKey' in record && record.groqApiKey !== undefined) {
      if (typeof record.groqApiKey === 'string' && record.groqApiKey.trim()) {
        const val = validateApiKey(record.groqApiKey, 'Groq API Key');
        if (!val.valid) return { success: false, message: val.error };
        keys.groqApiKey = val.value;
      } else if (record.groqApiKey === '') {
        keys.groqApiKey = '';
      }
    }

    return LiveSearchService.getInstance().saveKeys(keys);
  });

  ipcMain.handle('search:get-status', () => {
    return LiveSearchService.getInstance().getStatus();
  });

  ipcMain.handle('search:set-provider-mode', (_event, mode: unknown) => {
    if (mode === 'gemini_only' || mode === 'gemini_with_groq_fallback' || mode === 'groq_only') {
      LiveSearchService.getInstance().setProviderMode(mode);
      return { success: true, mode };
    }
    return { success: false, error: 'Invalid provider mode.' };
  });

  ipcMain.handle('search:remove-keys', () => {
    return LiveSearchService.getInstance().removeKeys();
  });

  // Safe Non-Secret Diagnostics for Packaged Application (Milestone Acceptance)
  ipcMain.handle('diagnostics:get-info', async () => {
    let ollamaStatus = 'UNKNOWN';
    let ollamaEndpoint = 'http://127.0.0.1:11434';
    let selectedModel = 'qwen3.5:4b';
    if (ollamaService) {
      const cfg = ollamaService.getConfig();
      ollamaEndpoint = cfg.endpoint;
      selectedModel = cfg.selectedModel;
      try {
        const conn = await ollamaService.checkConnection();
        ollamaStatus = conn.ok ? 'CONNECTED' : 'DISCONNECTED';
      } catch {
        ollamaStatus = 'DISCONNECTED';
      }
    }

    const mcpManager = McpClientManager.getInstance();
    const gmailServer = mcpManager.getServers().find((s) => s.id === 'gmail');
    const gmailAuth = GmailIntegration.getInstance().getAuthConfig();

    const weather = WeatherService.getInstance();
    const defaultLoc = weather.getDefaultLocation();

    const liveSearch = LiveSearchService.getInstance();
    const searchStatus = liveSearch.getStatus();

    return {
      version: app.getVersion(),
      isPackaged: app.isPackaged,
      execPath: process.execPath,
      userDataPath: app.getPath('userData'),
      providers: {
        ollama: {
          status: ollamaStatus,
          endpoint: ollamaEndpoint,
          selectedModel,
        },
        gmail: {
          status: gmailServer?.status || 'SETUP_REQUIRED',
          configured: Boolean(gmailAuth.clientId && gmailAuth.userEmail),
          userEmail: gmailAuth.userEmail || undefined,
          transportUsed: gmailServer?.transport || 'http',
        },
        weather: {
          status: 'OPERATIONAL',
          service: 'Open-Meteo',
          defaultLocation: defaultLoc,
        },
        gemini: {
          configured: searchStatus.geminiConfigured,
          status: searchStatus.geminiConfigured ? 'READY' : 'NOT_CONFIGURED',
        },
        groq: {
          configured: searchStatus.groqConfigured,
          status: searchStatus.groqConfigured ? 'READY' : 'NOT_CONFIGURED',
        },
        providerMode: searchStatus.providerMode,
      },
      lastRequest: lastDiagnosticRequest,
      lastError: lastDiagnosticError,
    };
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  masterOrchestrator?.cancelAll('Application quitting.');
  visionAnalysisService?.cancelAnalysis();
  liveScreenViewer?.dispose();
  perceptionService?.clearContext();
  screenCaptureService?.clearAll();
  voiceRuntimeManager?.shutdown();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

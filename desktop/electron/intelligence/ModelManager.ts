import { app, BrowserWindow } from 'electron';
import path from 'path';
import fs from 'fs';
import type {
  InferenceEngine,
  ModelDescriptor,
  InferenceParams,
  InferenceChunk,
  InferenceResult,
  EngineHealth,
  ProviderDescriptor,
  ModelCapability,
  ModelCapabilityProfile,
} from './types';
import { OllamaEngine } from './providers/OllamaEngine';
import { OpenAICompatibleEngine } from './providers/OpenAICompatibleEngine';
import { CapabilityRegistry } from './capabilityRegistry';
import { validateInferenceRequestCapabilitiesAndImages } from './imageValidation';
import type { ScreenCaptureService } from '../screenCaptureService';
import type { VisionModelStatus } from '../../src/types/perception';
import type {
  ModelRequirementStatus,
  OllamaInstallState,
  OllamaReadinessLevel,
  OllamaReadinessReport,
} from '../../src/types/onboarding';

export const DEFAULT_TEXT_MODEL_TAG = 'qwen3.5:4b';
export const DEFAULT_VISION_MODEL_TAG = 'qwen3-vl:8b';
export const OLLAMA_WINDOWS_DOWNLOAD_URL = 'https://ollama.com/download/windows';

export interface ModelManagerConfig {
  activeProviderId: string;
  activeModelId: string;
  customEndpoints: Record<string, string>;
}

export class ModelManager {
  private static instance: ModelManager | null = null;
  private engines: Map<string, InferenceEngine> = new Map();
  private activeProviderId = 'ollama';
  private activeModelId = 'qwen3.5:4b';
  private configPath: string = '';
  private screenCaptureService: ScreenCaptureService | null = null;
  private visionQueue: Promise<any> = Promise.resolve();
  private visionInferenceTested = false;

  private constructor(screenCaptureService?: ScreenCaptureService) {
    if (screenCaptureService) {
      this.screenCaptureService = screenCaptureService;
    }

    // Initialize default engines
    const ollamaEngine = new OllamaEngine(this.screenCaptureService || undefined);
    const openAiEngine = new OpenAICompatibleEngine(this.screenCaptureService || undefined);

    this.engines.set(ollamaEngine.providerId, ollamaEngine);
    this.engines.set(openAiEngine.providerId, openAiEngine);

    try {
      this.configPath = path.join(app.getPath('userData'), 'aura-model-manager-config.json');
      this.loadConfig();
    } catch {
      this.configPath = '';
    }
  }

  public static getInstance(screenCaptureService?: ScreenCaptureService): ModelManager {
    if (!ModelManager.instance) {
      ModelManager.instance = new ModelManager(screenCaptureService);
    } else if (screenCaptureService && !ModelManager.instance.screenCaptureService) {
      ModelManager.instance.setScreenCaptureService(screenCaptureService);
    }
    return ModelManager.instance;
  }

  public static resetInstance(): void {
    if (ModelManager.instance) {
      ModelManager.instance.abortAll();
      ModelManager.instance = null;
    }
  }

  public setScreenCaptureService(service: ScreenCaptureService): void {
    this.screenCaptureService = service;
    for (const engine of this.engines.values()) {
      if (engine instanceof OllamaEngine || engine instanceof OpenAICompatibleEngine) {
        engine.setScreenCaptureService(service);
      }
    }
  }

  private loadConfig(): void {
    if (!this.configPath || !fs.existsSync(this.configPath)) return;
    try {
      const data = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
      if (data?.activeProviderId && this.engines.has(data.activeProviderId)) {
        this.activeProviderId = data.activeProviderId;
      }
      if (data?.activeModelId && typeof data.activeModelId === 'string') {
        this.activeModelId = data.activeModelId.trim();
        if (this.activeProviderId === 'ollama') {
          this.getOllamaEngine().saveConfig({ selectedModel: this.activeModelId });
        } else {
          const openAi = this.engines.get('local_openai') as OpenAICompatibleEngine;
          if (openAi) {
            openAi.setSelectedModel(this.activeModelId);
          }
        }
      }
      if (data?.customEndpoints && typeof data.customEndpoints === 'object') {
        for (const [providerId, ep] of Object.entries(data.customEndpoints)) {
          const engine = this.engines.get(providerId);
          if (engine && typeof ep === 'string') {
            engine.setEndpoint(ep);
          }
        }
      }
    } catch (err) {
      console.warn('[ModelManager] Could not read saved model manager config:', err);
    }
  }

  private saveConfig(): void {
    if (!this.configPath) return;
    try {
      const customEndpoints: Record<string, string> = {};
      for (const [id, engine] of this.engines.entries()) {
        customEndpoints[id] = engine.getEndpoint();
      }

      const payload: ModelManagerConfig = {
        activeProviderId: this.activeProviderId,
        activeModelId: this.activeModelId,
        customEndpoints,
      };

      const dir = path.dirname(this.configPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.configPath, JSON.stringify(payload, null, 2), 'utf8');
    } catch (err) {
      console.warn('[ModelManager] Could not save model manager config to disk:', err);
    }
  }

  public registerEngine(engine: InferenceEngine): void {
    this.engines.set(engine.providerId, engine);
  }

  public getEngine(providerId: string): InferenceEngine | undefined {
    return this.engines.get(providerId);
  }

  public getActiveEngine(): InferenceEngine {
    const engine = this.engines.get(this.activeProviderId);
    if (!engine) {
      // Fallback to ollama
      return this.engines.get('ollama')!;
    }
    return engine;
  }

  public getOllamaEngine(): OllamaEngine {
    return this.engines.get('ollama') as OllamaEngine;
  }

  public getActiveProviderId(): string {
    return this.activeProviderId;
  }

  public setActiveProvider(providerId: string): { success: boolean; error?: string } {
    if (!this.engines.has(providerId)) {
      return { success: false, error: `Provider "${providerId}" is not registered.` };
    }
    this.activeProviderId = providerId;
    this.activeModelId = this.getActiveModel();
    this.saveConfig();
    return { success: true };
  }

  public getActiveModel(): string {
    if (this.activeProviderId === 'ollama') {
      const ollama = this.getOllamaEngine();
      return ollama.getConfig().selectedModel || this.activeModelId;
    }
    const openAi = this.engines.get('local_openai') as OpenAICompatibleEngine;
    if (openAi) {
      return openAi.getSelectedModel() || this.activeModelId;
    }
    return this.activeModelId;
  }

  public setActiveModel(modelName: string): { success: boolean; error?: string } {
    if (!modelName || !modelName.trim()) {
      return { success: false, error: 'Model name cannot be empty.' };
    }
    const clean = modelName.trim();
    this.activeModelId = clean;

    if (this.activeProviderId === 'ollama') {
      const ollama = this.getOllamaEngine();
      ollama.saveConfig({ selectedModel: clean });
    } else {
      const openAi = this.engines.get('local_openai') as OpenAICompatibleEngine;
      if (openAi) {
        openAi.setSelectedModel(clean);
      }
    }

    this.saveConfig();
    return { success: true };
  }

  public async listProviders(): Promise<ProviderDescriptor[]> {
    const descriptors: ProviderDescriptor[] = [];

    for (const [id, engine] of this.engines.entries()) {
      let isAvailable = false;
      let status: 'CONNECTED' | 'DISCONNECTED' | 'CONNECTING' | 'ERROR' = 'DISCONNECTED';
      let version: string | undefined = undefined;

      try {
        const health = await engine.checkHealth();
        isAvailable = health.ok;
        status = health.ok ? 'CONNECTED' : 'DISCONNECTED';
        version = health.version;
      } catch {
        isAvailable = false;
        status = 'ERROR';
      }

      descriptors.push({
        id,
        name: engine.name,
        description:
          id === 'ollama'
            ? 'Local high-performance private inference via Ollama runtime'
            : 'Local OpenAI-compatible endpoints (vLLM, llama.cpp, LM Studio, etc.)',
        isLocal: true,
        defaultEndpoint: engine.defaultEndpoint,
        configuredEndpoint: engine.getEndpoint(),
        isAvailable,
        status,
        version,
        supportedProtocols: id === 'ollama' ? ['ollama'] : ['openai'],
      });
    }

    return descriptors;
  }

  public async discoverModels(providerId?: string): Promise<ModelDescriptor[]> {
    const targetProvider = providerId || this.activeProviderId;
    const engine = this.engines.get(targetProvider);
    if (!engine) return [];

    return await engine.listModels();
  }

  public async checkHealth(providerId?: string, customEndpoint?: string): Promise<EngineHealth> {
    const targetProvider = providerId || this.activeProviderId;
    const engine = this.engines.get(targetProvider);
    if (!engine) {
      return { ok: false, error: `Provider "${targetProvider}" not found.` };
    }
    return await engine.checkHealth(customEndpoint);
  }

  public getModelCapabilities(modelName?: string): ModelCapabilityProfile {
    const targetModel = modelName || this.getActiveModel();
    return CapabilityRegistry.getInstance().resolveCapabilities(targetModel);
  }

  public async selectModelForCapability(
    capability: ModelCapability,
    providerId?: string
  ): Promise<string | null> {
    const models = await this.discoverModels(providerId);
    const modelNames = models.map((m) => m.name);
    return CapabilityRegistry.getInstance().selectBestModel(
      modelNames,
      capability,
      this.getActiveModel()
    );
  }

  public setProviderEndpoint(providerId: string, endpoint: string): { ok: boolean; error?: string } {
    const engine = this.engines.get(providerId);
    if (!engine) {
      return { ok: false, error: `Provider "${providerId}" is not registered.` };
    }
    const res = engine.setEndpoint(endpoint);
    if (res.ok) {
      this.saveConfig();
    }
    return res;
  }

  /**
   * Routes chat streaming through the active engine to the Electron BrowserWindow.
   * Dispatches chunks to both 'ollama:chunk' (for existing adapters) and 'model:chunk'.
   */
  public async chatStream(
    window: BrowserWindow,
    params: {
      requestId: string;
      messages: any[];
      model?: string;
      captureId?: string;
      systemPrompt?: string;
    }
  ): Promise<{ started: boolean; error?: string }> {
    const engine = this.getActiveEngine();
    const effectiveModel = params.model || this.getActiveModel();

    const preflight = validateInferenceRequestCapabilitiesAndImages(
      { messages: params.messages, captureId: params.captureId, model: effectiveModel },
      effectiveModel
    );
    if (!preflight.valid) {
      return { started: false, error: preflight.error };
    }

    const inferenceParams: InferenceParams = {
      requestId: params.requestId,
      messages: params.messages,
      model: effectiveModel,
      captureId: params.captureId,
      systemPrompt: params.systemPrompt,
    };

    return await engine.streamChat(inferenceParams, (chunk: InferenceChunk) => {
      if (window && !window.isDestroyed()) {
        window.webContents.send('ollama:chunk', chunk);
        window.webContents.send('model:chunk', chunk);
      }
    });
  }

  public abortChat(requestId: string): void {
    this.abort(requestId);
  }

  public async streamChat(
    params: InferenceParams,
    onChunk: (chunk: InferenceChunk) => void
  ): Promise<{ started: boolean; error?: string }> {
    const engine = this.getActiveEngine();
    const effectiveModel = params.model || this.getActiveModel();
    const preflight = validateInferenceRequestCapabilitiesAndImages(
      { messages: params.messages, captureId: params.captureId, model: effectiveModel },
      effectiveModel
    );
    if (!preflight.valid) {
      return { started: false, error: preflight.error };
    }
    const effectiveParams: InferenceParams = {
      ...params,
      model: effectiveModel,
    };
    return await engine.streamChat(effectiveParams, onChunk);
  }

  public async generate(params: InferenceParams): Promise<InferenceResult> {
    const engine = this.getActiveEngine();
    const effectiveModel = params.model || this.getActiveModel();
    const preflight = validateInferenceRequestCapabilitiesAndImages(
      { messages: params.messages, captureId: params.captureId, model: effectiveModel },
      effectiveModel
    );
    if (!preflight.valid) {
      return {
        text: '',
        error: preflight.error,
      };
    }
    const effectiveParams: InferenceParams = {
      ...params,
      model: effectiveModel,
    };
    return await engine.generate(effectiveParams);
  }

  /**
   * Checks whether the designated local vision model (qwen3-vl:8b) is available in Ollama
   * without mutating the user's active chat model or provider.
   */
  public async getVisionModelStatus(
    targetModel: string = DEFAULT_VISION_MODEL_TAG
  ): Promise<VisionModelStatus> {
    const ollama = this.getOllamaEngine();
    const health = await ollama.checkHealth();
    if (!health.ok) {
      return {
        targetModel,
        ollamaReachable: false,
        available: false,
        loaded: false,
        inferenceTested: this.visionInferenceTested,
        providerId: ollama.providerId,
        error: health.error || 'Ollama is not reachable.',
      };
    }

    const models = await ollama.listModels();
    const targetLower = targetModel.toLowerCase();
    const matched = models.find(
      (m) =>
        m.name.toLowerCase() === targetLower ||
        m.name.toLowerCase().startsWith(`${targetLower}:`)
    );

    if (!matched) {
      return {
        targetModel,
        ollamaReachable: true,
        available: false,
        loaded: false,
        inferenceTested: this.visionInferenceTested,
        providerId: ollama.providerId,
        error: `Vision model "${targetModel}" is not installed in Ollama. Run "ollama pull ${targetModel}" to enable local vision analysis.`,
      };
    }

    // Query Ollama /api/ps to honestly detect if model is currently resident in memory & processor allocation
    let loaded = false;
    let processor: string | undefined = undefined;
    try {
      const psRes = await fetch(`${ollama.getEndpoint()}/api/ps`, {
        method: 'GET',
        redirect: 'error',
      });
      if (psRes.ok) {
        const psData: any = await psRes.json();
        const running = (psData?.models || []).find(
          (rm: any) => String(rm?.name || rm?.model || '').toLowerCase() === matched.name.toLowerCase()
        );
        if (running) {
          loaded = true;
          const vram = Number(running.size_vram) || 0;
          const total = Number(running.size) || 0;
          if (total > 0 && vram === 0) {
            processor = '100% CPU';
          } else if (vram > 0 && vram < total) {
            const gpuPct = Math.round((vram / total) * 100);
            processor = `${100 - gpuPct}% CPU / ${gpuPct}% GPU`;
          } else if (vram > 0) {
            processor = '100% GPU';
          }
        }
      }
    } catch {
      // Non-fatal: /api/ps is informational only
    }

    return {
      targetModel: matched.name,
      ollamaReachable: true,
      available: true,
      loaded,
      processor,
      inferenceTested: this.visionInferenceTested,
      providerId: ollama.providerId,
    };
  }

  /**
   * Executes streaming vision inference against Qwen3-VL 8B through Ollama without changing
   * the user's default chat model (qwen3.5:4b) or active provider.
   * Serializes vision requests to avoid simultaneous multi-model memory pressure on CPU.
   */
  public async runVisionStream(
    params: InferenceParams,
    onChunk: (chunk: InferenceChunk) => void,
    targetModel: string = DEFAULT_VISION_MODEL_TAG
  ): Promise<{ started: boolean; model?: string; error?: string }> {
    const imgValidation = validateInferenceRequestCapabilitiesAndImages(
      { messages: params.messages, captureId: params.captureId, model: targetModel },
      targetModel
    );
    if (!imgValidation.valid) {
      return { started: false, error: imgValidation.error };
    }

    const task = async (): Promise<{ started: boolean; model?: string; error?: string }> => {
      const status = await this.getVisionModelStatus(targetModel);
      if (!status.available) {
        return {
          started: false,
          model: targetModel,
          error: status.error || `Vision model "${targetModel}" is unavailable.`,
        };
      }

      const caps = CapabilityRegistry.getInstance().resolveCapabilities(status.targetModel);
      if (!caps.supportsVision) {
        return {
          started: false,
          model: status.targetModel,
          error: `Model "${status.targetModel}" is not registered as vision-capable.`,
        };
      }

      const ollama = this.getOllamaEngine();
      const startRes = await ollama.streamChat(
        {
          ...params,
          model: status.targetModel,
          options: {
            num_ctx: 4096,
            num_predict: 1536,
            keep_alive: '2m',
            ...(params.options || {}),
          },
        },
        (chunk) => {
          if (chunk.done && !chunk.error) {
            this.visionInferenceTested = true;
          }
          onChunk(chunk);
        }
      );
      return { ...startRes, model: status.targetModel };
    };

    const run = this.visionQueue.then(task, task);
    this.visionQueue = run.catch(() => {});
    return await run;
  }

  /**
   * Executes vision inference against Qwen3-VL 8B through Ollama without changing the user's
   * default chat model (qwen3.5:4b) or active provider.
   * Serializes vision requests to avoid simultaneous multi-model memory pressure.
   */
  public async runVisionInference(
    params: InferenceParams,
    targetModel: string = DEFAULT_VISION_MODEL_TAG
  ): Promise<InferenceResult> {
    const imgValidation = validateInferenceRequestCapabilitiesAndImages(
      { messages: params.messages, captureId: params.captureId, model: targetModel },
      targetModel
    );
    if (!imgValidation.valid) {
      return { text: '', error: imgValidation.error };
    }

    const task = async (): Promise<InferenceResult> => {
      const status = await this.getVisionModelStatus(targetModel);
      if (!status.available) {
        return {
          text: '',
          model: targetModel,
          error: status.error || `Vision model "${targetModel}" is unavailable.`,
        };
      }

      const caps = CapabilityRegistry.getInstance().resolveCapabilities(status.targetModel);
      if (!caps.supportsVision) {
        return {
          text: '',
          model: status.targetModel,
          error: `Model "${status.targetModel}" is not registered as vision-capable.`,
        };
      }

      const ollama = this.getOllamaEngine();
      return await ollama.generate({
        ...params,
        model: status.targetModel,
        options: {
          num_ctx: 4096,
          keep_alive: '2m',
          ...(params.options || {}),
        },
      });
    };

    // Serialize vision requests cleanly
    const run = this.visionQueue.then(task, task);
    this.visionQueue = run.catch(() => {});
    return await run;
  }

  public abort(requestId: string): void {
    for (const engine of this.engines.values()) {
      engine.abort(requestId);
    }
  }

  public abortAll(): void {
    for (const engine of this.engines.values()) {
      engine.abortAll();
    }
  }

  public getActiveRequestCount(): number {
    let count = 0;
    for (const engine of this.engines.values()) {
      count += engine.getActiveRequestCount();
    }
    return count;
  }

  /**
   * Authoritative required local model requirements derived from ModelManager defaults
   * and active Ollama configuration.
   */
  public getRequiredModelsSpec(): Array<{
    name: string;
    role: string;
    requiredFor: 'chat' | 'vision';
    required: boolean;
    description: string;
  }> {
    const configuredTextModel =
      this.getOllamaEngine().getConfig().selectedModel?.trim() || DEFAULT_TEXT_MODEL_TAG;
    const specs: Array<{
      name: string;
      role: string;
      requiredFor: 'chat' | 'vision';
      required: boolean;
      description: string;
    }> = [
      {
        name: configuredTextModel,
        role: 'Default Text & Chat Model',
        requiredFor: 'chat',
        required: true,
        description: 'Powers private local conversation, reasoning, planning, and assistant summaries.',
      },
      {
        name: DEFAULT_VISION_MODEL_TAG,
        role: 'Desktop Vision Intelligence Model',
        requiredFor: 'vision',
        required: false,
        description: 'Powers screenshot analysis, UI inspection, and Qwen3-VL visual understanding.',
      },
    ];

    return specs;
  }

  /**
   * Strict exact model identity comparison (never matches substrings).
   */
  public isExactModelInstalled(
    targetName: string,
    installedModels: ModelDescriptor[]
  ): ModelDescriptor | undefined {
    const expected = (targetName || '').trim().toLowerCase();
    if (!expected) return undefined;
    return installedModels.find(
      (m) => typeof m.name === 'string' && m.name.trim().toLowerCase() === expected
    );
  }

  /**
   * Inspects the host Ollama API (`/api/version`, `/api/tags`) and Windows installation paths
   * to report honest readiness status and per-model inventory.
   */
  public async checkEnvironmentReadiness(customEndpoint?: string): Promise<OllamaReadinessReport> {
    const ollama = this.getOllamaEngine();
    const endpoint = customEndpoint || ollama.getEndpoint();
    const specs = this.getRequiredModelsSpec();
    const health = await ollama.checkHealth(customEndpoint);

    if (!health.ok) {
      const execCheck = await ollama.detectWindowsExecutable();
      const installState: OllamaInstallState = execCheck.found
        ? 'service_not_running'
        : 'not_detected';
      const statusDetail = execCheck.found
        ? `Ollama executable was found at "${execCheck.path}", but the local service is not responding at ${endpoint}. Start Ollama and click Retry.`
        : `Ollama API is not responding at ${endpoint}, and no executable was detected in default Windows locations. If Ollama is installed elsewhere, start it and retry; otherwise install Ollama for Windows.`;

      return {
        checkedAt: Date.now(),
        endpoint,
        installState,
        reachable: false,
        executableDetected: execCheck.found,
        executablePath: execCheck.path,
        statusDetail,
        readinessLevel: 'ollama_unavailable',
        chatReady: false,
        visionReady: false,
        fullyReady: false,
        requiredModels: specs.map((spec) => ({
          ...spec,
          installed: false,
          pullCommand: `ollama pull ${spec.name}`,
        })),
        installedModelNames: [],
        downloadUrl: OLLAMA_WINDOWS_DOWNLOAD_URL,
      };
    }

    const installed = await ollama.listModels(customEndpoint);
    const requiredModels: ModelRequirementStatus[] = specs.map((spec) => {
      const match = this.isExactModelInstalled(spec.name, installed);
      return {
        ...spec,
        installed: Boolean(match),
        sizeBytes: typeof match?.size === 'number' ? match.size : undefined,
        pullCommand: `ollama pull ${spec.name}`,
      };
    });

    const chatEntry = requiredModels.find((m) => m.requiredFor === 'chat');
    const visionEntry = requiredModels.find((m) => m.requiredFor === 'vision');
    const chatReady = Boolean(chatEntry?.installed);
    const visionReady = Boolean(visionEntry?.installed);
    const fullyReady = chatReady && visionReady;

    const readinessLevel: OllamaReadinessLevel = fullyReady
      ? 'fully_ready'
      : chatReady
        ? 'chat_only_ready'
        : 'models_missing';

    const statusDetail = fullyReady
      ? `Ollama v${health.version || 'Unknown'} is running and all NOVA models are installed.`
      : chatReady
        ? `Ollama v${health.version || 'Unknown'} is running and local chat is ready (${chatEntry?.name}). Vision analysis remains unavailable until ${visionEntry?.name} is installed.`
        : `Ollama v${health.version || 'Unknown'} is running, but the required default chat model (${chatEntry?.name}) is not installed yet.`;

    return {
      checkedAt: Date.now(),
      endpoint,
      installState: 'available',
      reachable: true,
      ollamaVersion: health.version || 'Unknown',
      executableDetected: true,
      statusDetail,
      readinessLevel,
      chatReady,
      visionReady,
      fullyReady,
      requiredModels,
      installedModelNames: installed.map((m) => m.name),
      downloadUrl: OLLAMA_WINDOWS_DOWNLOAD_URL,
    };
  }

  /**
   * Downloads ONLY an allowlisted NOVA required model after explicit user confirmation.
   * Skips duplicate pulls if already installed and refreshes `/api/tags` upon completion.
   */
  public async pullRequiredModel(
    payload: { modelName: string; confirmed: boolean },
    window?: BrowserWindow | null
  ): Promise<{
    ok: boolean;
    alreadyInstalled?: boolean;
    cancelled?: boolean;
    error?: string;
    readiness?: OllamaReadinessReport;
  }> {
    if (!payload || payload.confirmed !== true) {
      return {
        ok: false,
        error: 'Explicit user confirmation is required before downloading any model.',
      };
    }

    const cleanModel = typeof payload.modelName === 'string' ? payload.modelName.trim() : '';
    const allowedModels = new Set(this.getRequiredModelsSpec().map((s) => s.name));
    if (!allowedModels.has(cleanModel)) {
      return {
        ok: false,
        error: `Security policy: arbitrary model pull "${cleanModel}" is not permitted.`,
      };
    }

    const initialReadiness = await this.checkEnvironmentReadiness();
    if (!initialReadiness.reachable) {
      return {
        ok: false,
        error: initialReadiness.statusDetail,
        readiness: initialReadiness,
      };
    }

    const targetSpec = initialReadiness.requiredModels.find((m) => m.name === cleanModel);
    if (targetSpec?.installed) {
      return {
        ok: true,
        alreadyInstalled: true,
        readiness: initialReadiness,
      };
    }

    const ollama = this.getOllamaEngine();
    const pullRes = await ollama.pullModel(cleanModel, (evt) => {
      if (window && !window.isDestroyed()) {
        window.webContents.send('model:pull-progress', evt);
      }
    });

    const refreshed = await this.checkEnvironmentReadiness();
    if (!pullRes.ok) {
      return {
        ok: false,
        cancelled: pullRes.cancelled,
        error: pullRes.error,
        readiness: refreshed,
      };
    }

    const verifiedInstalled = Boolean(
      refreshed.requiredModels.find((m) => m.name === cleanModel)?.installed
    );
    return {
      ok: verifiedInstalled,
      error: verifiedInstalled
        ? undefined
        : `Pull finished, but "${cleanModel}" was not verified in /api/tags.`,
      readiness: refreshed,
    };
  }

  public cancelModelPull(modelName: string): boolean {
    const clean = typeof modelName === 'string' ? modelName.trim() : '';
    const allowedModels = new Set(this.getRequiredModelsSpec().map((s) => s.name));
    if (!allowedModels.has(clean)) return false;
    return this.getOllamaEngine().abortModelPull(clean);
  }
}

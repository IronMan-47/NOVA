import { CapabilityRegistry } from '../intelligence/capabilityRegistry';
import { validateInferenceRequestCapabilitiesAndImages } from '../intelligence/imageValidation';
import { DEFAULT_VISION_MODEL_TAG, ModelManager } from '../intelligence/ModelManager';
import type {
  InferenceChunk,
  InferenceParams,
  InferenceResult,
  ModelCapability,
} from '../intelligence/types';
import type { ModelRoutingDecision } from '../../src/types/orchestrator';

export interface ModelSelectionRequest {
  requiredCapability: ModelCapability;
  preferredModel?: string;
  providerId?: string;
  hasImages?: boolean;
}

/**
 * Thin orchestration routing layer over ModelManager and CapabilityRegistry.
 *
 * Responsibilities:
 * - Select an appropriate existing model for a requested capability without
 *   altering the user's saved default provider or model.
 * - Route text/reasoning to the configured active text model (default qwen3.5:4b).
 * - Route vision exclusively to a verified vision-capable model (default qwen3-vl:8b)
 *   through ModelManager's serialized vision queue, never silently falling back
 *   to a text-only model.
 * - Propagate AbortSignal cancellation to ModelManager.
 */
export class OrchestratorModelRouter {
  private readonly modelManager: ModelManager;
  private readonly capabilityRegistry: CapabilityRegistry;

  constructor(deps?: {
    modelManager?: ModelManager;
    capabilityRegistry?: CapabilityRegistry;
  }) {
    this.modelManager = deps?.modelManager || ModelManager.getInstance();
    this.capabilityRegistry = deps?.capabilityRegistry || CapabilityRegistry.getInstance();
  }

  public getConfiguredDefaultModel(): { providerId: string; model: string } {
    return {
      providerId: this.modelManager.getActiveProviderId(),
      model: this.modelManager.getActiveModel(),
    };
  }

  /**
   * Selects a model satisfying the requested capability without mutating
   * ModelManager's saved activeModelId or activeProviderId.
   */
  public async selectModel(request: ModelSelectionRequest): Promise<ModelRoutingDecision> {
    const { requiredCapability, preferredModel, providerId, hasImages } = request;
    const activeProviderId = providerId || this.modelManager.getActiveProviderId();

    if (requiredCapability === 'vision' || hasImages) {
      const targetVisionModel = preferredModel?.trim() || DEFAULT_VISION_MODEL_TAG;
      const profile = this.capabilityRegistry.resolveCapabilities(targetVisionModel);

      if (!profile.supportsVision) {
        return {
          ok: false,
          requestedCapability: 'vision',
          reason: `Model "${targetVisionModel}" does not support vision. Refusing silent fallback to a text-only model.`,
        };
      }

      const visionStatus = await this.modelManager.getVisionModelStatus(targetVisionModel);
      if (!visionStatus.available) {
        return {
          ok: false,
          requestedCapability: 'vision',
          reason:
            visionStatus.error ||
            `Vision model "${targetVisionModel}" is not available. No text-only fallback permitted.`,
        };
      }

      const verifiedProfile = this.capabilityRegistry.resolveCapabilities(visionStatus.targetModel);
      if (!verifiedProfile.supportsVision) {
        return {
          ok: false,
          requestedCapability: 'vision',
          reason: `Resolved vision model "${visionStatus.targetModel}" is not registered as vision-capable.`,
        };
      }

      return {
        ok: true,
        requestedCapability: 'vision',
        model: visionStatus.targetModel,
        providerId: visionStatus.providerId,
        capabilities: verifiedProfile,
      };
    }

    // Non-vision capability: prefer explicitly requested or currently active configured model
    const configuredModel = preferredModel?.trim() || this.modelManager.getActiveModel();
    const configuredCaps = this.capabilityRegistry.resolveCapabilities(configuredModel);

    if (configuredCaps.capabilities.includes(requiredCapability)) {
      return {
        ok: true,
        requestedCapability: requiredCapability,
        model: configuredModel,
        providerId: activeProviderId,
        capabilities: configuredCaps,
      };
    }

    // Temporary selection from discovered models without modifying saved activeModelId
    const fallbackCapable = await this.modelManager.selectModelForCapability(
      requiredCapability,
      activeProviderId
    );
    if (fallbackCapable) {
      const resolvedCaps = this.capabilityRegistry.resolveCapabilities(fallbackCapable);
      if (resolvedCaps.capabilities.includes(requiredCapability)) {
        return {
          ok: true,
          requestedCapability: requiredCapability,
          model: fallbackCapable,
          providerId: activeProviderId,
          capabilities: resolvedCaps,
        };
      }
    }

    return {
      ok: false,
      requestedCapability: requiredCapability,
      reason: `No available model in provider "${activeProviderId}" satisfies capability "${requiredCapability}".`,
    };
  }

  /**
   * Executes non-streaming text/reasoning inference through ModelManager.
   * Rejects image-bearing requests unless routed as vision.
   */
  public async routeTextGenerate(
    params: InferenceParams,
    options?: {
      requiredCapability?: Exclude<ModelCapability, 'vision'>;
      abortSignal?: AbortSignal;
    }
  ): Promise<InferenceResult> {
    if (options?.abortSignal?.aborted) {
      return { text: '', error: 'Request cancelled before execution.' };
    }

    const hasExplicitImages = (params.messages || []).some(
      (m) => Array.isArray(m.images) && m.images.length > 0
    );
    if (hasExplicitImages || params.captureId) {
      return {
        text: '',
        error: 'Image-bearing requests must use vision routing (routeVisionInference/routeVisionStream).',
      };
    }

    const decision = await this.selectModel({
      requiredCapability: options?.requiredCapability || 'text',
      preferredModel: params.model,
    });

    if (!decision.ok || !decision.model) {
      return {
        text: '',
        error: decision.reason || 'Failed to select a text-capable model.',
      };
    }

    const preflight = validateInferenceRequestCapabilitiesAndImages(
      { messages: params.messages, captureId: params.captureId, model: decision.model },
      decision.model
    );
    if (!preflight.valid) {
      return { text: '', error: preflight.error };
    }

    return this.withAbortPropagation(params.requestId, options?.abortSignal, () =>
      this.modelManager.generate({
        ...params,
        model: decision.model,
      })
    );
  }

  /**
   * Executes streaming text/reasoning inference through ModelManager.
   */
  public async routeTextStream(
    params: InferenceParams,
    onChunk: (chunk: InferenceChunk) => void,
    options?: {
      requiredCapability?: Exclude<ModelCapability, 'vision'>;
      abortSignal?: AbortSignal;
    }
  ): Promise<{ started: boolean; model?: string; error?: string }> {
    if (options?.abortSignal?.aborted) {
      return { started: false, error: 'Request cancelled before execution.' };
    }

    const hasExplicitImages = (params.messages || []).some(
      (m) => Array.isArray(m.images) && m.images.length > 0
    );
    if (hasExplicitImages || params.captureId) {
      return {
        started: false,
        error: 'Image-bearing requests must use vision routing (routeVisionStream).',
      };
    }

    const decision = await this.selectModel({
      requiredCapability: options?.requiredCapability || 'text',
      preferredModel: params.model,
    });

    if (!decision.ok || !decision.model) {
      return {
        started: false,
        error: decision.reason || 'Failed to select a text-capable model.',
      };
    }

    const cleanup = this.attachAbortListener(params.requestId, options?.abortSignal);
    try {
      let streamCompleted = false;
      const startRes = await this.modelManager.streamChat(
        {
          ...params,
          model: decision.model,
        },
        (chunk) => {
          if (chunk.done || chunk.error) {
            streamCompleted = true;
            cleanup();
          }
          onChunk(chunk);
        }
      );
      if (!startRes.started && !streamCompleted) {
        cleanup();
      }
      return { ...startRes, model: decision.model };
    } catch (err) {
      cleanup();
      throw err;
    }
  }

  /**
   * Routes streaming vision inference through ModelManager.runVisionStream
   * without mutating the user's configured default model.
   */
  public async routeVisionStream(
    params: InferenceParams,
    onChunk: (chunk: InferenceChunk) => void,
    options?: {
      targetModel?: string;
      abortSignal?: AbortSignal;
    }
  ): Promise<{ started: boolean; model?: string; error?: string }> {
    if (options?.abortSignal?.aborted) {
      return { started: false, error: 'Vision request cancelled before execution.' };
    }

    const decision = await this.selectModel({
      requiredCapability: 'vision',
      preferredModel: options?.targetModel || params.model,
      hasImages: true,
    });

    if (!decision.ok || !decision.model) {
      return {
        started: false,
        error: decision.reason || 'Vision-capable model is unavailable.',
      };
    }

    const preflight = validateInferenceRequestCapabilitiesAndImages(
      { messages: params.messages, captureId: params.captureId, model: decision.model },
      decision.model
    );
    if (!preflight.valid) {
      return { started: false, error: preflight.error };
    }

    const cleanup = this.attachAbortListener(params.requestId, options?.abortSignal);
    try {
      let finished = false;
      const res = await this.modelManager.runVisionStream(
        params,
        (chunk) => {
          if (chunk.done || chunk.error) {
            finished = true;
            cleanup();
          }
          onChunk(chunk);
        },
        decision.model
      );
      if (!res.started && !finished) {
        cleanup();
      }
      return res;
    } catch (err) {
      cleanup();
      throw err;
    }
  }

  /**
   * Routes non-streaming vision inference through ModelManager.runVisionInference.
   */
  public async routeVisionInference(
    params: InferenceParams,
    options?: {
      targetModel?: string;
      abortSignal?: AbortSignal;
    }
  ): Promise<InferenceResult> {
    if (options?.abortSignal?.aborted) {
      return { text: '', error: 'Vision request cancelled before execution.' };
    }

    const decision = await this.selectModel({
      requiredCapability: 'vision',
      preferredModel: options?.targetModel || params.model,
      hasImages: true,
    });

    if (!decision.ok || !decision.model) {
      return {
        text: '',
        error: decision.reason || 'Vision-capable model is unavailable.',
      };
    }

    const preflight = validateInferenceRequestCapabilitiesAndImages(
      { messages: params.messages, captureId: params.captureId, model: decision.model },
      decision.model
    );
    if (!preflight.valid) {
      return { text: '', error: preflight.error };
    }

    return this.withAbortPropagation(params.requestId, options?.abortSignal, () =>
      this.modelManager.runVisionInference(params, decision.model)
    );
  }

  public abort(requestId: string): void {
    this.modelManager.abort(requestId);
  }

  private attachAbortListener(requestId: string, signal?: AbortSignal): () => void {
    if (!signal) {
      return () => {};
    }
    const onAbort = () => {
      this.modelManager.abort(requestId);
    };
    if (signal.aborted) {
      onAbort();
      return () => {};
    }
    signal.addEventListener('abort', onAbort, { once: true });
    return () => {
      signal.removeEventListener('abort', onAbort);
    };
  }

  private async withAbortPropagation<T>(
    requestId: string,
    signal: AbortSignal | undefined,
    fn: () => Promise<T>
  ): Promise<T> {
    const cleanup = this.attachAbortListener(requestId, signal);
    try {
      return await fn();
    } finally {
      cleanup();
    }
  }
}

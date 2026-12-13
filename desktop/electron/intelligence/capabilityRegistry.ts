import type { ModelCapability, ModelCapabilityProfile } from './types';

// Confirmed patterns for vision-capable models (strict family prefixes/bounds)
const VISION_MODEL_PATTERNS = [
  /(?:^|[\b/])qwen3\.5/i,
  /(?:^|[\b/])qwen3-vl/i,
  /(?:^|[\b/])qwen2\.5-vl/i,
  /llama3\.2.*vision/i,
  /\bllava\b/i,
  /\bbakllava\b/i,
  /\bmoondream\b/i,
  /\bminicpm-v\b/i,
];

// Confirmed patterns for reasoning-focused models (e.g. chain-of-thought)
const REASONING_MODEL_PATTERNS = [
  /\bdeepseek-r1\b/i,
  /\bqwq\b/i,
  /\bo1\b/i,
  /\bo3\b/i,
];

// Confirmed patterns for tool-calling / function-calling models
const TOOL_CALLING_PATTERNS = [
  /(?:^|[\b/])qwen3\.5/i,
  /(?:^|[\b/])qwen2\.5/i,
  /llama3\.[123]/i,
  /\bmistral\b/i,
  /\bhermes\b/i,
  /\bcommand-r\b/i,
  /\bfunctionary\b/i,
  /\bfirefunction\b/i,
];

export class CapabilityRegistry {
  private static instance: CapabilityRegistry;
  private customOverrides: Map<string, ModelCapability[]> = new Map();

  private constructor() {
    // Explicit capability seeds for known models
    this.customOverrides.set('qwen3.5:4b', ['text', 'vision', 'reasoning', 'tool_calling']);
    this.customOverrides.set('qwen3.5', ['text', 'vision', 'reasoning', 'tool_calling']);
    this.customOverrides.set('qwen3-vl:8b', ['text', 'vision', 'reasoning']);
    this.customOverrides.set('qwen3-vl', ['text', 'vision', 'reasoning']);
  }

  public static getInstance(): CapabilityRegistry {
    if (!CapabilityRegistry.instance) {
      CapabilityRegistry.instance = new CapabilityRegistry();
    }
    return CapabilityRegistry.instance;
  }

  /**
   * Resolves capabilities for a model name using explicit overrides,
   * model architecture metadata, and name heuristics.
   */
  public resolveCapabilities(modelName: string, details?: Record<string, any>): ModelCapabilityProfile {
    const normalized = (modelName || '').toLowerCase().trim();
    const explicit = this.customOverrides.get(normalized) || this.customOverrides.get(modelName);
    if (explicit) {
      return {
        supportsVision: explicit.includes('vision'),
        supportsTools: explicit.includes('tool_calling'),
        supportsReasoning: explicit.includes('reasoning'),
        supportsStreaming: true,
        capabilities: [...explicit],
      };
    }

    const capabilities: Set<ModelCapability> = new Set(['text']);

    // Check vision
    const isVision =
      VISION_MODEL_PATTERNS.some((p) => p.test(normalized)) ||
      Boolean(details?.families?.includes('clip') || details?.family === 'clip');
    if (isVision) {
      capabilities.add('vision');
    }

    // Check reasoning
    const isReasoning = REASONING_MODEL_PATTERNS.some((p) => p.test(normalized));
    if (isReasoning) {
      capabilities.add('reasoning');
    }

    // Check tool calling
    const isTool =
      TOOL_CALLING_PATTERNS.some((p) => p.test(normalized)) ||
      Boolean(details?.supports_tools || details?.function_calling);
    if (isTool) {
      capabilities.add('tool_calling');
    }

    const capsArray = Array.from(capabilities);
    return {
      supportsVision: capabilities.has('vision'),
      supportsTools: capabilities.has('tool_calling'),
      supportsReasoning: capabilities.has('reasoning'),
      supportsStreaming: true,
      capabilities: capsArray,
    };
  }

  public setModelOverride(modelName: string, capabilities: ModelCapability[]): void {
    const normalized = (modelName || '').toLowerCase().trim();
    this.customOverrides.set(normalized, [...capabilities]);
  }

  public supportsCapability(modelName: string, capability: ModelCapability): boolean {
    const profile = this.resolveCapabilities(modelName);
    return profile.capabilities.includes(capability);
  }

  /**
   * Selects the best candidate model among available models that satisfies a required capability.
   */
  public selectBestModel(
    availableModelNames: string[],
    requiredCapability: ModelCapability,
    currentSelected?: string
  ): string | null {
    // If current selected satisfies capability, prefer keeping it
    if (currentSelected && this.supportsCapability(currentSelected, requiredCapability)) {
      if (availableModelNames.includes(currentSelected)) {
        return currentSelected;
      }
    }

    // Search available models
    for (const name of availableModelNames) {
      if (this.supportsCapability(name, requiredCapability)) {
        return name;
      }
    }

    return null;
  }
}

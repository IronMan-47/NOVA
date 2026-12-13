import {
  OllamaEngine,
  DEFAULT_AURA_SYSTEM_PROMPT,
  VISION_SYSTEM_INSTRUCTION,
  VOICE_SUMMARY_SYSTEM_PROMPT,
  INACTIVITY_TIMEOUT_MS,
} from './intelligence/providers/OllamaEngine';
import type { ScreenCaptureService } from './screenCaptureService';

export {
  DEFAULT_AURA_SYSTEM_PROMPT,
  VISION_SYSTEM_INSTRUCTION,
  VOICE_SUMMARY_SYSTEM_PROMPT,
  INACTIVITY_TIMEOUT_MS,
  OllamaEngine,
};

/**
 * OllamaService: Backward-compatible subclass extending OllamaEngine.
 * Preserves 100% of existing IPC and test signatures while functioning
 * within the provider-independent InferenceEngine architecture.
 */
export class OllamaService extends OllamaEngine {
  constructor(screenCaptureService?: ScreenCaptureService) {
    super(screenCaptureService);
  }
}

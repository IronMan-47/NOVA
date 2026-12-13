import type {
  ActiveWindowInfo,
  OcrResult,
  UiElementCandidate,
  UiElementType,
} from '../../src/types/perception';
import type { RawUiaElement } from './ActiveWindowService';
import { redactSensitiveText } from './redaction';

const ALLOWED_UIA_TYPES: Set<UiElementType> = new Set([
  'text',
  'button',
  'input',
  'menu',
  'tab',
  'window',
  'region',
]);

const INTERACTABLE_TYPES: Set<UiElementType> = new Set([
  'button',
  'input',
  'menu',
  'tab',
]);

export class UiElementExtractor {
  /**
   * Builds structured UI element candidates from direct OS observations (ActiveWindow, UIA)
   * and OCR-derived text lines.
   *
   * Strict evidence rule:
   * - Only Windows UI Automation elements with verified control types are classified as buttons/inputs/menus/tabs.
   * - OCR-derived lines are strictly classified as 'text' and never promoted to clickable buttons.
   */
  public extract(params: {
    activeWindow: ActiveWindowInfo | null;
    rawUiaElements?: RawUiaElement[];
    ocrResult?: OcrResult | null;
    maxOcrElements?: number;
    maxUiaElements?: number;
  }): UiElementCandidate[] {
    const candidates: UiElementCandidate[] = [];
    const maxUia = params.maxUiaElements ?? 40;
    const maxOcr = params.maxOcrElements ?? 60;

    // 1. Observed active window bounds
    if (params.activeWindow && params.activeWindow.bounds.width > 0 && params.activeWindow.bounds.height > 0) {
      candidates.push({
        id: `win-${params.activeWindow.hwnd}`,
        type: 'window',
        label: params.activeWindow.windowTitle || params.activeWindow.processName,
        bounds: { ...params.activeWindow.bounds },
        coordinateSpace: 'screen',
        evidenceSource: 'window_bounds',
        confidence: 1.0,
        interactableHint: false,
      });
    }

    // 2. Observed Windows UI Automation elements (high-evidence interactive controls)
    if (Array.isArray(params.rawUiaElements)) {
      let uiaCount = 0;
      for (const el of params.rawUiaElements) {
        if (uiaCount >= maxUia) break;
        if (!el || !el.label || !el.bounds || el.bounds.width <= 0 || el.bounds.height <= 0) {
          continue;
        }
        const elType: UiElementType = ALLOWED_UIA_TYPES.has(el.type) ? el.type : 'region';
        candidates.push({
          id: `uia-${uiaCount}-${elType}`,
          type: elType,
          label: redactSensitiveText(el.label).redacted,
          bounds: { ...el.bounds },
          coordinateSpace: 'screen',
          evidenceSource: 'windows_uia',
          confidence: 0.9,
          interactableHint: INTERACTABLE_TYPES.has(elType),
        });
        uiaCount++;
      }
    }

    // 3. OCR-derived text regions (strictly typed as 'text', never 'button')
    if (params.ocrResult?.available && Array.isArray(params.ocrResult.lines)) {
      let ocrCount = 0;
      for (const line of params.ocrResult.lines) {
        if (ocrCount >= maxOcr) break;
        if (!line.text || !line.text.trim()) continue;
        if (!line.boundingBox || line.boundingBox.width <= 0 || line.boundingBox.height <= 0) {
          continue;
        }
        candidates.push({
          id: `ocr-line-${ocrCount}`,
          type: 'text',
          label: line.text.trim(),
          bounds: { ...line.boundingBox },
          coordinateSpace: 'capture',
          evidenceSource: 'ocr_text',
          confidence: line.confidence ?? 0.75,
          interactableHint: false,
        });
        ocrCount++;
      }
    }

    return candidates;
  }
}

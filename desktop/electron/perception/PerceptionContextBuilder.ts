import type {
  ActiveWindowInfo,
  CapabilityAvailability,
  OcrResult,
  PerceptionInferredContext,
  PerceptionSnapshot,
  ScreenDiffResult,
  UiElementCandidate,
} from '../../src/types/perception';
import { redactSensitiveText } from './redaction';

const PROCESS_CATEGORY_MAP: Array<{ patterns: RegExp[]; category: string }> = [
  {
    patterns: [/^code$/i, /^devenv$/i, /^idea64$/i, /^pycharm/i, /^webstorm/i, /^cursor$/i, /^windsurf$/i, /^antigravity$/i, /^opencode$/i, /^notepad\+\+$/i],
    category: 'code_editor',
  },
  {
    patterns: [/^chrome$/i, /^msedge$/i, /^firefox$/i, /^brave$/i, /^opera$/i, /^arc$/i],
    category: 'browser',
  },
  {
    patterns: [/^windowsterminal$/i, /^wt$/i, /^powershell$/i, /^pwsh$/i, /^cmd$/i, /^bash$/i],
    category: 'terminal',
  },
  {
    patterns: [/^slack$/i, /^teams$/i, /^discord$/i, /^outlook$/i, /^thunderbird$/i, /^whatsapp$/i],
    category: 'communication',
  },
  {
    patterns: [/^spotify$/i, /^vlc$/i],
    category: 'media',
  },
  {
    patterns: [/^winword$/i, /^excel$/i, /^powerpnt$/i, /^onenote$/i, /^notion$/i, /^obsidian$/i, /^notepad$/i],
    category: 'productivity',
  },
  {
    patterns: [/^explorer$/i, /^taskmgr$/i, /^settings$/i, /^systemsettings$/i],
    category: 'system',
  },
];

export function inferApplicationCategory(processName?: string): string {
  if (!processName) return 'unknown';
  const clean = processName.trim().toLowerCase();
  for (const entry of PROCESS_CATEGORY_MAP) {
    if (entry.patterns.some((p) => p.test(clean))) {
      return entry.category;
    }
  }
  return 'unknown';
}

export class PerceptionContextBuilder {
  public build(params: {
    captureId: string | null;
    sessionId?: string | null;
    previewDataUrl?: string;
    timestamp: number;
    activeWindow: ActiveWindowInfo | null;
    applicationName?: string | null;
    sourceId?: string | null;
    sourceName?: string | null;
    sourceType?: 'screen' | 'window';
    screenDimensions?: { width: number; height: number };
    screenDiff: ScreenDiffResult | null;
    ocrResult: OcrResult;
    uiElements: UiElementCandidate[];
    userInitiated: boolean;
    observationPaused: boolean;
    errors?: string[];
    unavailableCapabilities?: string[];
    capabilityDetails?: CapabilityAvailability[];
  }): PerceptionSnapshot {
    const errors = [...(params.errors || [])];
    const unavailableCapabilities = [...(params.unavailableCapabilities || [])];

    if (!params.ocrResult.available && !unavailableCapabilities.includes('local_ocr')) {
      unavailableCapabilities.push('local_ocr');
    }
    if (
      !params.activeWindow &&
      params.sourceType !== 'window' &&
      !unavailableCapabilities.includes('active_window')
    ) {
      unavailableCapabilities.push('active_window');
    }

    const trimmedOcrText = (params.ocrResult.redactedText || '').trim();
    const wordCount = params.ocrResult.lines.reduce(
      (sum, line) => sum + (line.words?.length || 0),
      0
    );
    const ocrStatus: OcrResult['status'] = !params.ocrResult.available
      ? 'unavailable'
      : params.ocrResult.error
      ? 'failed'
      : params.ocrResult.lines.length > 0 || trimmedOcrText.length > 0
      ? 'ready'
      : 'empty';

    const enrichedOcr: OcrResult = {
      ...params.ocrResult,
      status: params.ocrResult.status || ocrStatus,
      charCount: params.ocrResult.charCount ?? trimmedOcrText.length,
      lineCount: params.ocrResult.lineCount ?? params.ocrResult.lines.length,
      wordCount: params.ocrResult.wordCount ?? wordCount,
      confidenceNote:
        params.ocrResult.confidence === null && !params.ocrResult.confidenceNote
          ? 'Not provided by OCR engine'
          : params.ocrResult.confidenceNote,
    };

    const uiaCount = params.uiElements.filter((e) => e.evidenceSource === 'windows_uia').length;
    const capabilityDetails: CapabilityAvailability[] = params.capabilityDetails
      ? [...params.capabilityDetails]
      : [
          {
            capability: 'active_window',
            available: Boolean(params.activeWindow),
            reason: params.activeWindow
              ? undefined
              : params.sourceType === 'window'
              ? 'Selected window is not currently in foreground'
              : 'Foreground window metadata unavailable',
          },
          {
            capability: 'windows_uia',
            available: uiaCount > 0,
            reason:
              uiaCount > 0
                ? undefined
                : params.sourceType === 'window' && !params.activeWindow
                ? 'UIA inspection unavailable for non-foreground window'
                : 'No UI Automation elements exposed',
          },
          {
            capability: 'local_ocr',
            available: enrichedOcr.available,
            reason: enrichedOcr.available ? undefined : enrichedOcr.error || 'Windows.Media.Ocr unavailable',
          },
          {
            capability: 'screen_diff',
            available: Boolean(params.screenDiff?.hasPreviousCapture),
            reason: params.screenDiff?.hasPreviousCapture
              ? undefined
              : 'No baseline (first capture)',
          },
        ];

    const redactionCheck = redactSensitiveText(enrichedOcr.text || '');
    const inferredContext = this.buildInferredContext(
      params.activeWindow,
      enrichedOcr,
      params.uiElements
    );

    const resolvedAppName =
      params.applicationName ??
      (params.activeWindow?.isAuraWindow
        ? 'AURA'
        : params.activeWindow?.processName || null);

    return {
      captureId: params.captureId,
      sessionId: params.sessionId ?? null,
      previewDataUrl: params.previewDataUrl,
      timestamp: params.timestamp,
      observed: {
        activeWindow: params.activeWindow,
        applicationName: resolvedAppName,
        sourceId: params.sourceId ?? null,
        sourceName: params.sourceName ?? null,
        sourceType: params.sourceType ?? 'screen',
        screenDimensions: params.screenDimensions,
        screenDiff: params.screenDiff,
      },
      ocrDerived: enrichedOcr,
      uiElements: params.uiElements,
      inferredContext,
      privacy: {
        userInitiated: params.userInitiated,
        observationPaused: params.observationPaused,
        diskPersisted: false,
        redactionsApplied: redactionCheck.redactionCount,
      },
      errors,
      unavailableCapabilities,
      capabilityDetails,
    };
  }

  private buildInferredContext(
    activeWindow: ActiveWindowInfo | null,
    ocrResult: OcrResult,
    uiElements: UiElementCandidate[]
  ): PerceptionInferredContext {
    const notes: string[] = [
      'Inferred context is heuristic and must not be treated as guaranteed fact.',
    ];

    if (!activeWindow && !ocrResult.available) {
      return {
        applicationCategory: 'unknown',
        summary: 'Insufficient observable desktop context.',
        confidence: 'unavailable',
        notes,
      };
    }

    const category = inferApplicationCategory(activeWindow?.processName);
    const hasTitle = Boolean(activeWindow?.windowTitle);
    const hasOcr = Boolean(ocrResult.available && ocrResult.lines.length > 0);
    const uiaCount = uiElements.filter((e) => e.evidenceSource === 'windows_uia').length;

    let confidence: 'high' | 'medium' | 'low' | 'unavailable' = 'low';
    if (activeWindow && hasTitle && (hasOcr || uiaCount > 0)) {
      confidence = category !== 'unknown' ? 'high' : 'medium';
    } else if (activeWindow) {
      confidence = 'medium';
    }

    if (!ocrResult.available) {
      notes.push('Local OCR is unavailable; text-level context is missing.');
    } else if (ocrResult.lines.length === 0) {
      notes.push('No readable text lines detected by local OCR.');
    }

    const appLabel = activeWindow
      ? `${activeWindow.processName}${activeWindow.windowTitle ? ` ("${activeWindow.windowTitle}")` : ''}`
      : 'Unknown foreground window';

    const summary =
      category !== 'unknown'
        ? `User appears to be working in ${appLabel} (${category.replace('_', ' ')}).`
        : `Active foreground window observed: ${appLabel}.`;

    return {
      applicationCategory: category,
      summary,
      confidence,
      notes,
    };
  }
}

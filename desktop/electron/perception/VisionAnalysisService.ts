import type { BrowserWindow } from 'electron';
import type {
  ActiveWindowInfo,
  PerceptionSnapshot,
  ScreenDiffResult,
  UiElementCandidate,
  VisionAnalysisRequest,
  VisionAnalysisResult,
  VisionAnalysisStage,
  VisionPresetId,
  VisionProgressEvent,
} from '../../src/types/perception';
import type { ModelManager } from '../intelligence/ModelManager';
import type { ScreenCaptureService } from '../screenCaptureService';
import type { ActiveWindowService } from './ActiveWindowService';
import type { LocalOcrService } from './LocalOcrService';
import type { UiElementExtractor } from './UiElementExtractor';
import type { LiveScreenViewer } from './LiveScreenViewer';
import type { PerceptionService } from './PerceptionService';
import { PerceptionContextBuilder } from './PerceptionContextBuilder';

export const DEFAULT_VISION_TIMEOUT_MS = 300_000; // 300 seconds for CPU vision inference

export const VISION_ANALYSIS_SYSTEM_PROMPT =
  "You are AURA Vision Intelligence observing the user's Windows screen. " +
  'Describe ONLY what is directly visible in the image and window metadata. ' +
  'Distinguish observed facts from inferences, note uncertainty for blurry or cut-off details, ' +
  'never invent unseen UI or text, and never claim to perform actions. Be concise and direct.';

export const VISION_ANALYSIS_PRESETS: Record<
  VisionPresetId,
  { label: string; prompt: string }
> = {
  general_summary: {
    label: 'General Screen Summary',
    prompt:
      'Describe what is currently visible on this screen and summarize the important information, layout, and active content.',
  },
  explain_app: {
    label: 'Explain Active Application',
    prompt:
      'Explain what application is shown, how its interface is organized, and what workflow or task appears to be in progress.',
  },
  extract_text: {
    label: 'Extract Visible Text',
    prompt:
      'Read and organize the visible text on this screen clearly into structured sections without inventing unreadable text.',
  },
  find_errors: {
    label: 'Find Errors and Warnings',
    prompt:
      'Inspect this screen for any visible errors, warnings, stack traces, failed statuses, or debugging clues and explain them.',
  },
  explain_code: {
    label: 'Explain Code',
    prompt:
      'Explain the code, functions, syntax, or errors visible in the editor on this screen, noting any parts that are cut off.',
  },
  explain_diagram: {
    label: 'Explain Diagram or Chart',
    prompt:
      'Describe the visible diagram, architecture, or chart, including labels, relationships, and axes without inventing unseen details.',
  },
  ui_analysis: {
    label: 'UI Analysis',
    prompt:
      'Identify the major interface sections, navigation bars, buttons, inputs, and dialogs visible on this screen.',
  },
  custom: {
    label: 'Custom Question',
    prompt:
      'What is currently visible on my screen? Summarize the active application and any important details.',
  },
};

export function resolveVisionPrompt(request: VisionAnalysisRequest): string {
  const custom = (request.prompt || '').trim();
  if (request.presetId && request.presetId !== 'custom') {
    const preset = VISION_ANALYSIS_PRESETS[request.presetId];
    if (preset) {
      return custom ? `${preset.prompt}\n\nAdditional user question: ${custom}` : preset.prompt;
    }
  }
  return custom || VISION_ANALYSIS_PRESETS.general_summary.prompt;
}

export type VisionProgressListener = (event: VisionProgressEvent) => void;

export class VisionAnalysisService {
  private modelManager: ModelManager;
  private screenCaptureService: ScreenCaptureService;
  private activeWindowService: ActiveWindowService;
  private ocrService: LocalOcrService;
  private uiExtractor: UiElementExtractor;
  private liveViewer?: LiveScreenViewer;
  private perceptionService?: PerceptionService;
  private contextBuilder: PerceptionContextBuilder;

  private activeRequest: {
    requestId: string;
    cancelled: boolean;
    timedOut: boolean;
  } | null = null;

  private progressListeners: Set<VisionProgressListener> = new Set();

  constructor(deps: {
    modelManager: ModelManager;
    screenCaptureService: ScreenCaptureService;
    activeWindowService: ActiveWindowService;
    ocrService: LocalOcrService;
    uiExtractor: UiElementExtractor;
    liveViewer?: LiveScreenViewer;
    perceptionService?: PerceptionService;
    contextBuilder?: PerceptionContextBuilder;
  }) {
    this.modelManager = deps.modelManager;
    this.screenCaptureService = deps.screenCaptureService;
    this.activeWindowService = deps.activeWindowService;
    this.ocrService = deps.ocrService;
    this.uiExtractor = deps.uiExtractor;
    this.liveViewer = deps.liveViewer;
    this.perceptionService = deps.perceptionService;
    this.contextBuilder = deps.contextBuilder || new PerceptionContextBuilder();
  }

  public onProgress(listener: VisionProgressListener): () => void {
    this.progressListeners.add(listener);
    return () => this.progressListeners.delete(listener);
  }

  public isAnalyzing(): boolean {
    return this.activeRequest !== null;
  }

  public cancelAnalysis(requestId?: string): { cancelled: boolean; requestId: string | null } {
    if (!this.activeRequest) {
      return { cancelled: false, requestId: null };
    }
    if (requestId && this.activeRequest.requestId !== requestId) {
      return { cancelled: false, requestId: this.activeRequest.requestId };
    }
    const targetId = this.activeRequest.requestId;
    this.activeRequest.cancelled = true;
    this.modelManager.abort(targetId);
    return { cancelled: true, requestId: targetId };
  }

  private emitProgress(
    requestId: string,
    stage: VisionAnalysisStage,
    message: string,
    startMs: number,
    partialText?: string
  ): void {
    const evt: VisionProgressEvent = {
      requestId,
      stage,
      message,
      elapsedMs: Date.now() - startMs,
      partialText,
    };
    for (const listener of this.progressListeners) {
      try {
        listener(evt);
      } catch {}
    }
  }

  public async analyzeCurrentScreen(
    request: VisionAnalysisRequest = {},
    mainWindow?: BrowserWindow | null
  ): Promise<VisionAnalysisResult> {
    const startMs = Date.now();
    const timestamp = startMs;
    const requestId =
      request.requestId || `vision-${timestamp}-${Math.random().toString(36).substring(2, 7)}`;

    if (this.activeRequest) {
      return {
        ok: false,
        requestId,
        stage: 'failed',
        model: 'qwen3-vl:8b',
        analysis: '',
        observedApp: null,
        windowTitle: null,
        ocrSnippet: '',
        uiElementCount: 0,
        durationMs: 0,
        timestamp,
        error: 'A vision analysis request is already in progress. Cancel or wait for it to finish.',
      };
    }

    const reqState = { requestId, cancelled: false, timedOut: false };
    this.activeRequest = reqState;

    const timeoutMs =
      typeof request.timeoutMs === 'number' && request.timeoutMs > 0
        ? request.timeoutMs
        : DEFAULT_VISION_TIMEOUT_MS;

    let timeoutTimer: NodeJS.Timeout | null = null;
    let captureIdToDiscard: string | null = null;
    let imageBuffer: Buffer | null = null;

    try {
      this.emitProgress(requestId, 'capturing', 'Capturing screen...', startMs);

      const captureStart = Date.now();
      const winRes = await this.activeWindowService.getActiveWindow({ includeUiElements: true });
      const activeWindow: ActiveWindowInfo | null = winRes.activeWindow;

      if (reqState.cancelled) {
        this.emitProgress(requestId, 'cancelled', 'Analysis cancelled.', startMs);
        return this.makeTerminalResult('cancelled', requestId, startMs, timestamp, {
          error: 'Vision analysis cancelled by user.',
        });
      }

      if (activeWindow && !activeWindow.eligibleForCapture && !request.sourceId) {
        const reason =
          activeWindow.ineligibilityReason || 'Active window is not eligible for capture.';
        this.perceptionService?.clearContext();
        this.emitProgress(requestId, 'failed', reason, startMs);
        return this.makeTerminalResult('failed', requestId, startMs, timestamp, {
          observedApp: activeWindow.processName,
          windowTitle: activeWindow.windowTitle,
          error: reason,
        });
      }

      // Obtain fresh image buffer:
      // - Only reuse liveViewer frame if state === 'running' AND within 5s freshness TTL
      // - Otherwise always capture a fresh frame from the selected source (or primary display)
      let capturedSourceId: string | null = request.sourceId || null;
      let capturedSourceName: string | null = null;
      let sessionId: string = requestId;
      let captureId: string = requestId;
      let frameWidth = 0;
      let frameHeight = 0;
      let liveScreenDiff: ScreenDiffResult | null = null;

      const liveFrame =
        request.useLatestLiveFrame !== false
          ? this.liveViewer?.getLatestFrameForAnalysis()
          : null;

      if (liveFrame && (!request.sourceId || liveFrame.sourceId === request.sourceId)) {
        imageBuffer = liveFrame.buffer;
        capturedSourceId = liveFrame.sourceId;
        capturedSourceName = liveFrame.sourceName;
        sessionId = liveFrame.sessionId;
        captureId = `${liveFrame.sessionId}-f${liveFrame.sequence}`;
        frameWidth = liveFrame.width;
        frameHeight = liveFrame.height;
        liveScreenDiff = liveFrame.screenDiff;
      } else if (request.sourceId) {
        const frame = await this.screenCaptureService.captureSourceFrame(request.sourceId, {
          analysisMaxWidth: 1280,
          previewMaxWidth: 320,
          jpegQuality: 78,
        });
        imageBuffer = frame.buffer;
        capturedSourceId = request.sourceId;
        capturedSourceName = frame.sourceName;
        frameWidth = frame.width;
        frameHeight = frame.height;
        captureId = `vision-${requestId}`;
      } else {
        const cap = await this.screenCaptureService.capturePrimaryDisplay(mainWindow);
        captureIdToDiscard = cap.captureId;
        captureId = cap.captureId;
        frameWidth = cap.width;
        frameHeight = cap.height;
        const consumed = this.screenCaptureService.consumeCapture(cap.captureId);
        imageBuffer = consumed?.buffer ?? null;
      }

      const captureMs = Date.now() - captureStart;

      if (reqState.cancelled) {
        this.emitProgress(requestId, 'cancelled', 'Analysis cancelled.', startMs);
        return this.makeTerminalResult('cancelled', requestId, startMs, timestamp, {
          captureMs,
          error: 'Vision analysis cancelled by user.',
        });
      }

      if (!imageBuffer || imageBuffer.length === 0) {
        const err = 'No screen image could be captured for vision analysis.';
        this.perceptionService?.clearContext();
        this.emitProgress(requestId, 'failed', err, startMs);
        return this.makeTerminalResult('failed', requestId, startMs, timestamp, {
          captureMs,
          error: err,
        });
      }

      this.emitProgress(requestId, 'preparing', 'Preparing screenshot & local OCR...', startMs);
      const prepareStart = Date.now();

      const isSpecificWindow = Boolean(
        (capturedSourceId || request.sourceId || '').startsWith('window:')
      );
      const sourceType: 'screen' | 'window' = isSpecificWindow ? 'window' : 'screen';

      const activeMatchesSelectedWindow = Boolean(
        isSpecificWindow &&
          activeWindow &&
          !activeWindow.isAuraWindow &&
          capturedSourceName &&
          (activeWindow.windowTitle.toLowerCase().includes(capturedSourceName.toLowerCase()) ||
            capturedSourceName.toLowerCase().includes(activeWindow.windowTitle.toLowerCase()) ||
            capturedSourceName.toLowerCase().includes(activeWindow.processName.toLowerCase()))
      );

      const snapshotActiveWindow: ActiveWindowInfo | null = isSpecificWindow
        ? activeMatchesSelectedWindow
          ? activeWindow
          : null
        : activeWindow;

      const parsedWindowApp =
        capturedSourceName && capturedSourceName.includes(' - ')
          ? capturedSourceName.split(' - ').pop()?.trim() || capturedSourceName
          : capturedSourceName;

      const snapshotAppName = isSpecificWindow
        ? activeMatchesSelectedWindow && activeWindow
          ? activeWindow.processName
          : parsedWindowApp || 'Selected Window'
        : activeWindow?.isAuraWindow
        ? 'AURA (in foreground)'
        : activeWindow?.processName || capturedSourceName || 'Desktop';

      const effectiveObservedApp = isSpecificWindow
        ? capturedSourceName || activeWindow?.processName || 'Selected Window'
        : activeWindow?.isAuraWindow
        ? 'AURA (in foreground)'
        : activeWindow?.processName || capturedSourceName || 'Desktop';

      const effectiveWindowTitle = isSpecificWindow
        ? capturedSourceName || activeWindow?.windowTitle || null
        : activeWindow?.windowTitle || capturedSourceName || null;

      const ocrResult = await this.ocrService.recognizeBuffer(imageBuffer);
      const uiElements: UiElementCandidate[] = this.uiExtractor.extract({
        activeWindow: snapshotActiveWindow,
        rawUiaElements: isSpecificWindow && !activeMatchesSelectedWindow ? [] : winRes.rawUiElements,
        ocrResult,
      });

      let screenDiff: ScreenDiffResult | null = liveScreenDiff;
      if (!screenDiff && this.perceptionService && frameWidth > 0 && frameHeight > 0) {
        try {
          screenDiff = this.perceptionService.computeScreenDiffFromBuffer(
            imageBuffer,
            frameWidth,
            frameHeight,
            timestamp
          );
        } catch {
          screenDiff = null;
        }
      }

      const snapshotErrors: string[] = [];
      if (winRes.error && !isSpecificWindow) {
        snapshotErrors.push(winRes.error);
      }
      if (ocrResult.error) {
        snapshotErrors.push(ocrResult.error);
      }

      const snapshot: PerceptionSnapshot = this.contextBuilder.build({
        captureId,
        sessionId,
        timestamp,
        activeWindow: snapshotActiveWindow,
        applicationName: snapshotAppName,
        sourceId: capturedSourceId,
        sourceName: capturedSourceName || (sourceType === 'screen' ? 'Entire Screen' : null),
        sourceType,
        screenDimensions:
          frameWidth > 0 && frameHeight > 0 ? { width: frameWidth, height: frameHeight } : undefined,
        screenDiff,
        ocrResult,
        uiElements,
        userInitiated: true,
        observationPaused: false,
        errors: snapshotErrors,
      });

      this.perceptionService?.recordSnapshot(snapshot);

      const ocrSnippet = (ocrResult.redactedText || '').trim().slice(0, 1500);

      const uiaElements = uiElements
        .filter((e) => e.evidenceSource === 'windows_uia')
        .slice(0, 5)
        .map((e) => `- [${e.type}] ${e.label}`)
        .join('\n');

      const contextLines: string[] = [];
      if (isSpecificWindow && capturedSourceName) {
        contextLines.push(`Window: "${capturedSourceName}"`);
      } else if (activeWindow) {
        contextLines.push(
          `Active Application: ${effectiveObservedApp}`,
          `Window Title: "${activeWindow.windowTitle}"`
        );
      }
      if (uiaElements && !isSpecificWindow) {
        contextLines.push(`Visible UI Controls:\n${uiaElements}`);
      }

      const userPrompt = resolveVisionPrompt(request);
      const fullPrompt =
        contextLines.length > 0
          ? `${userPrompt}\n\n${contextLines.join('\n')}`
          : userPrompt;

      const base64Image = imageBuffer.toString('base64');
      // Release raw buffer immediately after encoding
      imageBuffer = null;
      const prepareMs = Date.now() - prepareStart;

      if (reqState.cancelled) {
        this.emitProgress(requestId, 'cancelled', 'Analysis cancelled.', startMs);
        return this.makeTerminalResult('cancelled', requestId, startMs, timestamp, {
          observedApp: effectiveObservedApp,
          windowTitle: effectiveWindowTitle,
          sourceName: capturedSourceName,
          ocrSnippet,
          uiElementCount: uiElements.length,
          captureMs,
          prepareMs,
          error: 'Vision analysis cancelled by user.',
        });
      }

      this.emitProgress(requestId, 'waiting_for_model', 'Waiting for Qwen3-VL (CPU)...', startMs);
      const modelStart = Date.now();

      const streamOutcome = await new Promise<{
        ok: boolean;
        model: string;
        text: string;
        error?: string;
      }>(async (resolve) => {
        let accumulated = '';
        let settled = false;
        let receivedFirstToken = false;
        let emittedAnalyzing = false;
        let lastDoneReason: string | undefined = undefined;

        const finish = (res: { ok: boolean; model: string; text: string; error?: string }) => {
          if (!settled) {
            settled = true;
            if (timeoutTimer) {
              clearTimeout(timeoutTimer);
              timeoutTimer = null;
            }
            resolve(res);
          }
        };

        timeoutTimer = setTimeout(() => {
          reqState.timedOut = true;
          this.modelManager.abort(requestId);
          finish({
            ok: false,
            model: 'qwen3-vl:8b',
            text: accumulated,
            error: `Vision analysis timed out after ${Math.round(timeoutMs / 1000)}s.`,
          });
        }, timeoutMs);

        const startRes = await this.modelManager.runVisionStream(
          {
            requestId,
            systemPrompt: VISION_ANALYSIS_SYSTEM_PROMPT,
            messages: [
              {
                role: 'user',
                content: fullPrompt,
                images: [base64Image],
              },
            ],
            temperature: 0.3,
            options: {
              num_ctx: 4096,
              num_predict: 1536,
              keep_alive: '2m',
              inactivityTimeoutMs: timeoutMs,
            },
          },
          (chunk) => {
            if (reqState.cancelled) {
              if (chunk.done || chunk.error) {
                finish({
                  ok: false,
                  model: chunk.model || 'qwen3-vl:8b',
                  text: accumulated,
                  error: 'Vision analysis cancelled by user.',
                });
              }
              return;
            }
            if (reqState.timedOut) {
              return;
            }
            if (chunk.error) {
              finish({
                ok: false,
                model: chunk.model || 'qwen3-vl:8b',
                text: accumulated,
                error: chunk.error,
              });
              return;
            }
            if (chunk.done_reason) {
              lastDoneReason = chunk.done_reason;
            }
            if (chunk.content) {
              accumulated += chunk.content;
              if (!receivedFirstToken) {
                receivedFirstToken = true;
              }
              this.emitProgress(
                requestId,
                'streaming_response',
                'Generating response...',
                startMs,
                accumulated
              );
            } else if (!chunk.done && !receivedFirstToken && !emittedAnalyzing) {
              emittedAnalyzing = true;
              this.emitProgress(
                requestId,
                'analyzing',
                'Qwen3-VL is analysing visual content (CPU)...',
                startMs
              );
            }
            if (chunk.done) {
              const finalText = accumulated.trim();
              if (!finalText && lastDoneReason === 'length') {
                finish({
                  ok: false,
                  model: chunk.model || 'qwen3-vl:8b',
                  text: '',
                  error: 'Qwen3-VL reached the output token limit before producing visible response text.',
                });
                return;
              }
              finish({
                ok: true,
                model: chunk.model || 'qwen3-vl:8b',
                text: finalText,
              });
            }
          }
        );

        if (!startRes.started) {
          finish({
            ok: false,
            model: startRes.model || 'qwen3-vl:8b',
            text: accumulated,
            error: startRes.error || 'Failed to start vision stream.',
          });
        }
      });

      const modelMs = Date.now() - modelStart;

      if (reqState.cancelled) {
        this.emitProgress(requestId, 'cancelled', 'Analysis cancelled.', startMs);
        return this.makeTerminalResult('cancelled', requestId, startMs, timestamp, {
          model: streamOutcome.model,
          observedApp: effectiveObservedApp,
          windowTitle: effectiveWindowTitle,
          sourceName: capturedSourceName,
          ocrSnippet,
          uiElementCount: uiElements.length,
          captureMs,
          prepareMs,
          modelMs,
          snapshot,
          error: 'Vision analysis cancelled by user.',
        });
      }

      if (reqState.timedOut) {
        this.emitProgress(requestId, 'timed_out', streamOutcome.error || 'Timed out.', startMs);
        return this.makeTerminalResult('timed_out', requestId, startMs, timestamp, {
          model: streamOutcome.model,
          analysis: streamOutcome.text,
          observedApp: effectiveObservedApp,
          windowTitle: effectiveWindowTitle,
          sourceName: capturedSourceName,
          ocrSnippet,
          uiElementCount: uiElements.length,
          captureMs,
          prepareMs,
          modelMs,
          snapshot,
          error: streamOutcome.error,
        });
      }

      if (!streamOutcome.ok || !streamOutcome.text) {
        const errMsg = streamOutcome.error || 'Qwen3-VL returned an empty response.';
        this.emitProgress(requestId, 'failed', errMsg, startMs);
        return this.makeTerminalResult('failed', requestId, startMs, timestamp, {
          model: streamOutcome.model,
          observedApp: effectiveObservedApp,
          windowTitle: effectiveWindowTitle,
          sourceName: capturedSourceName,
          ocrSnippet,
          uiElementCount: uiElements.length,
          captureMs,
          prepareMs,
          modelMs,
          snapshot,
          error: errMsg,
        });
      }

      this.emitProgress(requestId, 'completed', 'Vision analysis complete.', startMs, streamOutcome.text);
      return {
        ok: true,
        requestId,
        stage: 'completed',
        model: streamOutcome.model,
        analysis: streamOutcome.text,
        observedApp: effectiveObservedApp,
        windowTitle: effectiveWindowTitle,
        sourceName: capturedSourceName,
        ocrSnippet,
        uiElementCount: uiElements.length,
        captureMs,
        prepareMs,
        modelMs,
        durationMs: Date.now() - startMs,
        timestamp,
        snapshot,
      };
    } catch (err: any) {
      const msg = err?.message || String(err);
      this.emitProgress(requestId, 'failed', msg, startMs);
      return this.makeTerminalResult('failed', requestId, startMs, timestamp, { error: msg });
    } finally {
      if (timeoutTimer) {
        clearTimeout(timeoutTimer);
      }
      if (captureIdToDiscard) {
        this.screenCaptureService.discardCapture(captureIdToDiscard);
      }
      imageBuffer = null;
      if (this.activeRequest?.requestId === requestId) {
        this.activeRequest = null;
      }
    }
  }

  private makeTerminalResult(
    stage: VisionAnalysisStage,
    requestId: string,
    startMs: number,
    timestamp: number,
    partial: Partial<VisionAnalysisResult>
  ): VisionAnalysisResult {
    return {
      ok: false,
      requestId,
      stage,
      model: partial.model || 'qwen3-vl:8b',
      analysis: partial.analysis || '',
      observedApp: partial.observedApp ?? null,
      windowTitle: partial.windowTitle ?? null,
      sourceName: partial.sourceName ?? null,
      ocrSnippet: partial.ocrSnippet || '',
      uiElementCount: partial.uiElementCount ?? 0,
      captureMs: partial.captureMs,
      prepareMs: partial.prepareMs,
      modelMs: partial.modelMs,
      durationMs: Date.now() - startMs,
      timestamp,
      snapshot: partial.snapshot ?? null,
      error: partial.error,
    };
  }
}

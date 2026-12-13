import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChatService } from '../src/services/chat/chatService';
import { ConversationManager } from '../src/services/chat/conversationManager';
import type { ChatAdapter, Message, OrchestrationMessageMeta } from '../src/services/chat/types';
import {
  VoiceService,
  encodeWav16kMono,
  validateWavBuffer,
} from '../src/services/voice/voiceService';
import type { VoiceRecordingState } from '../src/types/voice';
import { VoiceRuntimeManager } from '../electron/voiceRuntimeManager';
import { MasterOrchestrator } from '../electron/orchestrator/MasterOrchestrator';
import { OrchestratorModelRouter } from '../electron/orchestrator/OrchestratorModelRouter';
import { registerOrchestratorIpcHandlers } from '../electron/orchestrator/orchestratorIpc';
import { ModelManager } from '../electron/intelligence/ModelManager';
import { ScreenCaptureService } from '../electron/screenCaptureService';
import { OrchestrationActivity } from '../src/components/chat/OrchestrationActivity';
import { ChatMessage } from '../src/components/chat/ChatMessage';
import { ChatInput } from '../src/components/chat/ChatInput';
import type { OrchestratorProgressEvent } from '../src/types/orchestrator';
import type { PerceptionSnapshot } from '../src/types/perception';

const VALID_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]);

function makeSnapshot(): PerceptionSnapshot {
  const now = Date.now();
  return {
    captureId: null,
    timestamp: now,
    observed: {
      sourceType: 'screen',
      sourceName: 'Entire screen',
      applicationName: 'Visual Studio Code',
      screenDimensions: { width: 1280, height: 720 },
      activeWindow: {
        hwnd: '0x1234',
        processName: 'Visual Studio Code',
        processId: 4242,
        windowTitle: 'OrchestrationActivity.tsx - AURA',
        bounds: { x: 0, y: 0, width: 1280, height: 720 },
        timestamp: now,
        eligibleForCapture: true,
        isAuraWindow: false,
      },
      screenDiff: null,
    },
    ocrDerived: {
      available: true,
      engine: 'Windows.Media.Ocr',
      language: 'en-US',
      status: 'ready',
      text: 'OrchestrationActivity',
      redactedText: 'OrchestrationActivity',
      lines: [],
      confidence: 0.95,
      confidenceNote: 'WinRT',
      durationMs: 12,
    },
    uiElements: [],
    inferredContext: {
      applicationCategory: 'ide',
      summary: 'Editing code',
      confidence: 'high',
      notes: [],
    },
    privacy: {
      userInitiated: true,
      observationPaused: false,
      diskPersisted: false,
      redactionsApplied: 0,
    },
    errors: [],
    unavailableCapabilities: [],
  };
}

function makeInMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
}

function createHarness() {
  const captureService = new ScreenCaptureService();
  const modelManager = ModelManager.getInstance(captureService);
  const modelRouter = new OrchestratorModelRouter({ modelManager });
  let flagEnabled = true;

  const progressListeners = new Set<(evt: OrchestratorProgressEvent) => void>();
  const orchestrator = new MasterOrchestrator({
    modelRouter,
    perceptionService: { getLatestSnapshot: () => makeSnapshot() },
    activeWindowService: {
      getActiveWindow: async () => ({
        activeWindow: {
          hwnd: '0x1234',
          processName: 'Visual Studio Code',
          processId: 4242,
          windowTitle: 'OrchestrationActivity.tsx - AURA',
          bounds: { x: 0, y: 0, width: 1280, height: 720 },
          timestamp: Date.now(),
          eligibleForCapture: true,
          isAuraWindow: false,
        },
        durationMs: 4,
      }),
    } as any,
    liveSearchService: {
      search: async (q: string) => ({
        success: true,
        query: q,
        provider: 'gemini',
        text: `Research result for ${q}`,
        formattedReport: `Research result for ${q}`,
        sources: [{ title: 'AURA Docs', url: 'https://example.org/aura' }],
      }),
    } as any,
    settingsStore: {
      get: (k: string) => (k === 'orchestrator_enabled' ? flagEnabled : undefined),
      set: (k: string, val: any) => {
        if (k === 'orchestrator_enabled') flagEnabled = Boolean(val);
      },
    } as any,
  });

  orchestrator.onProgress((evt) => {
    for (const cb of progressListeners) cb(evt);
  });

  const handlers = new Map<string, (e: any, p?: any) => Promise<any>>();
  const trustedSender = { id: 77 };
  registerOrchestratorIpcHandlers({
    ipcMain: { handle: (ch: string, fn: any) => handlers.set(ch, fn) } as any,
    getMainWindow: () => ({ isDestroyed: () => false, webContents: { id: 77, isDestroyed: () => false } } as any),
    getOrchestrator: () => orchestrator,
  });

  const electronAPI: any = {
    orchestratorRun: (p: any) => handlers.get('orchestrator:run')!({ sender: trustedSender }, p),
    orchestratorCancel: (p: any) => handlers.get('orchestrator:cancel')!({ sender: trustedSender }, p),
    orchestratorGetStatus: () => handlers.get('orchestrator:status')!({ sender: trustedSender }),
    onOrchestratorProgress: (cb: (evt: OrchestratorProgressEvent) => void) => {
      progressListeners.add(cb);
      return () => progressListeners.delete(cb);
    },
  };

  (globalThis as any).window = {
    ...(globalThis as any).window,
    electronAPI,
    localStorage: makeInMemoryStorage(),
    addEventListener: vi.fn(),
  };

  (ConversationManager as any).instance = undefined;

  vi.spyOn(global, 'fetch').mockImplementation(async (url: any, init: any) => {
    const u = String(url);
    if (u.includes('/api/version')) {
      return { ok: true, status: 200, json: async () => ({ version: '0.40.18' }) } as any;
    }
    if (u.includes('/api/tags')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ models: [{ name: 'qwen3.5:4b' }, { name: 'qwen3-vl:8b' }] }),
      } as any;
    }
    if (u.includes('/api/ps')) {
      return { ok: true, status: 200, json: async () => ({ models: [] }) } as any;
    }
    if (u.includes('/api/chat')) {
      const body = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          model: body.model,
          message: {
            role: 'assistant',
            content: String(body.model).includes('vl')
              ? 'Screen depicts VS Code showing OrchestrationActivity.tsx.'
              : '<AURA_SPOKEN>Done.</AURA_SPOKEN><AURA_WRITTEN>Screen analysis completed cleanly.</AURA_WRITTEN>',
          },
          done: true,
        }),
      } as any;
    }
    return { ok: false, status: 404 } as any;
  });

  const adapter: ChatAdapter = {
    name: 'TestAdapter',
    isMock: true,
    description: 'Mock chat adapter',
    sendMessage: vi.fn(async () => 'Ordinary chat response'),
  };

  return {
    chatService: new ChatService(adapter),
    captureService,
    orchestrator,
  };
}

describe('AURA M3.6 — Orchestration UI, Vision Guidance & Local STT Integration', () => {
  const originalWindow = (globalThis as any).window;
  const originalNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalMediaRecorder = (globalThis as any).MediaRecorder;

  const setMockNavigator = (value: any) => {
    Object.defineProperty(globalThis, 'navigator', {
      value,
      configurable: true,
      writable: true,
    });
  };

  beforeEach(() => {
    ModelManager.resetInstance();
    (VoiceService as any).instance = null;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    (ConversationManager as any).instance = undefined;
    (VoiceService as any).instance = null;
    (globalThis as any).window = originalWindow;
    if (originalNavigatorDesc) {
      Object.defineProperty(globalThis, 'navigator', originalNavigatorDesc);
    } else {
      delete (globalThis as any).navigator;
    }
    (globalThis as any).MediaRecorder = originalMediaRecorder;
    ModelManager.resetInstance();
    vi.restoreAllMocks();
  });

  describe('Part B — Orchestration Progress Telemetry, UI & Vision Capture Guidance', () => {
    it('1. streams live plan steps and phase progression into Message.orchestration without fabricating steps', async () => {
      const { chatService } = createHarness();
      const observedStages: string[] = [];

      const unsub = chatService.subscribe(() => {
        const last = chatService.getMessages().slice(-1)[0];
        if (last?.orchestration?.stageLabel) {
          observedStages.push(last.orchestration.stageLabel);
        }
      });

      await chatService.sendMessage('Which application is currently active?');
      unsub();

      const last = chatService.getMessages().slice(-1)[0];
      expect(last.status).toBe('complete');
      expect(last.orchestration).toBeDefined();
      expect(last.orchestration!.phase).toBe('completed');
      expect(last.orchestration!.steps).toHaveLength(1);
      expect(last.orchestration!.steps[0]).toMatchObject({
        stepId: 'step-1',
        agent: 'desktop_context',
        status: 'completed',
      });
      expect(last.orchestration!.events.some((e) => e.stage === 'planning')).toBe(true);
      expect(
        last.orchestration!.events.some((e) => e.stage.startsWith('desktop_context:'))
      ).toBe(true);
      expect(observedStages.length).toBeGreaterThan(1);
    });

    it('2. flags requiresVisionCapture guidance cleanly when user requests screen analysis without captureId', async () => {
      const { chatService, captureService } = createHarness();

      // Request screen analysis WITHOUT attaching captureId or sourceId
      await chatService.sendMessage('Describe what is visible on my screen.');

      const guideMsg = chatService.getMessages().slice(-1)[0];
      expect(guideMsg.status).toBe('complete');
      expect(guideMsg.orchestration?.requiresVisionCapture).toBe(true);
      expect(guideMsg.orchestration?.retryUserText).toBe('Describe what is visible on my screen.');
      expect(guideMsg.content).toContain('fresh screen capture is required');
      expect(guideMsg.content).not.toContain('[Plan Only — Not Executed]');

      // User explicitly captures screen & retries with single-use captureId
      const capId = `cap-${Date.now()}-retry1`;
      (captureService as any).captures.set(capId, {
        id: capId,
        buffer: VALID_JPEG,
        base64: VALID_JPEG.toString('base64'),
        previewDataUrl: 'data:image/jpeg;base64,dGVzdA==',
        width: 1280,
        height: 720,
        createdAt: Date.now(),
        expiresAt: Date.now() + 120_000,
      });

      await chatService.sendMessage(guideMsg.orchestration!.retryUserText!, {
        captureId: capId,
        previewDataUrl: 'data:image/jpeg;base64,dGVzdA==',
      });

      const retriedMsg = chatService.getMessages().slice(-1)[0];
      expect(retriedMsg.status).toBe('complete');
      expect(retriedMsg.orchestration?.requiresVisionCapture).toBe(false);
      expect(retriedMsg.content).toContain('VS Code showing OrchestrationActivity.tsx');
      expect(captureService.getCaptureCount()).toBe(0);
    });

    it('3. renders OrchestrationActivity, ChatMessage, and ChatInput cleanly without runtime errors', () => {
      const meta: OrchestrationMessageMeta = {
        requestId: 'ui-test-1',
        phase: 'executing',
        stageLabel: 'vision (running)',
        status: 'running',
        intent: 'multi_step',
        requiresVisionCapture: true,
        retryUserText: 'Analyze screen and research error',
        steps: [
          {
            stepId: 'step-1',
            sequence: 1,
            agent: 'vision',
            description: 'Inspect desktop screenshot',
            status: 'completed',
            executionAvailability: 'available',
            durationMs: 145,
          },
          {
            stepId: 'step-2',
            sequence: 2,
            agent: 'coding',
            description: 'Prepare code patch',
            status: 'deferred',
            executionAvailability: 'deferred_agent',
          },
        ],
        events: [
          { stage: 'received', message: 'Request accepted.', elapsedMs: 0 },
          { stage: 'planning', message: '2-step plan created.', elapsedMs: 3 },
        ],
        warnings: ['CodingAgent remains deferred until future milestone.'],
        sources: [],
        modelsUsed: ['qwen3-vl:8b'],
      };

      const actHtml = renderToStaticMarkup(
        React.createElement(OrchestrationActivity, {
          orchestration: meta,
          isLiveRunning: true,
          onRetryVisionCapture: vi.fn(),
        })
      );
      expect(actHtml).toContain('ORCHESTRATION');
      expect(actHtml).toContain('VisionAgent');
      expect(actHtml).toContain('CodingAgent');
      expect(actHtml).toContain('Deferred');
      expect(actHtml).toContain('1. Planning');
      expect(actHtml).toContain('2. Execution');

      const completedGuideHtml = renderToStaticMarkup(
        React.createElement(OrchestrationActivity, {
          orchestration: { ...meta, phase: 'completed', status: 'completed' },
          isLiveRunning: false,
          onRetryVisionCapture: vi.fn(),
        })
      );
      expect(completedGuideHtml).toContain('Capture Screen to Retry');

      const msg: Message = {
        id: 'asst-1',
        role: 'assistant',
        content: 'Final **synthesized** response.',
        timestamp: Date.now(),
        status: 'complete',
        orchestration: { ...meta, phase: 'completed', status: 'completed', requiresVisionCapture: false },
      };
      const msgHtml = renderToStaticMarkup(React.createElement(ChatMessage, { message: msg }));
      expect(msgHtml).toContain('Final');
      expect(msgHtml).toContain('ORCHESTRATION');

      const inputHtml = renderToStaticMarkup(
        React.createElement(ChatInput, {
          onSendMessage: vi.fn(),
          state: 'idle',
        })
      );
      expect(inputHtml).toContain('Start local speech-to-text recording');
    });
  });

  describe('Part C — Local faster-whisper Speech-to-Text Integration', () => {
    it('4. encodes 16kHz mono PCM WAV buffers accepted cleanly by validateWavBuffer', () => {
      const sampleRate = 48000;
      const samples = new Float32Array(sampleRate); // 1.0s audio @ 48kHz
      for (let i = 0; i < samples.length; i++) {
        samples[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.4;
      }

      const wavBuf = encodeWav16kMono(samples, sampleRate);
      const parsed = validateWavBuffer(new Uint8Array(wavBuf));

      expect(parsed.valid).toBe(true);
      expect(parsed.channels).toBe(1);
      expect(parsed.sampleRate).toBe(16000);
      expect(parsed.bitsPerSample).toBe(16);
      expect(parsed.duration).toBeGreaterThan(0.95);
      expect(parsed.duration).toBeLessThan(1.05);
    });

    it('5. tracks explicit VoiceService STT states (requesting_permission -> listening -> transcribing -> transcript_ready) without auto-sending', async () => {
      const stopTrackSpy = vi.fn();
      const fakeStream: any = { getTracks: () => [{ stop: stopTrackSpy }] };
      const transcribeSpy = vi.fn(async () => ({
        text: 'Check what error is on my VS Code screen',
        language: 'en',
        languageProbability: 0.99,
      }));

      (globalThis as any).window = {
        ...(globalThis as any).window,
        electronAPI: { voiceTranscribe: transcribeSpy },
      };
      setMockNavigator({
        mediaDevices: {
          getUserMedia: vi.fn(async () => fakeStream),
        },
      });

      class MockMediaRecorder {
        public mimeType = 'audio/webm';
        public state = 'inactive';
        public ondataavailable: ((ev: any) => void) | null = null;
        public onstop: (() => void) | null = null;
        static isTypeSupported() {
          return true;
        }
        start() {
          this.state = 'recording';
          this.ondataavailable?.({
            data: new Blob([new Uint8Array([1, 2, 3, 4, 5, 6])], { type: 'audio/webm' }),
          });
        }
        stop() {
          this.state = 'inactive';
          this.onstop?.();
        }
      }
      (globalThis as any).MediaRecorder = MockMediaRecorder;

      const voice = VoiceService.getInstance();
      const states: VoiceRecordingState[] = [];
      voice.onRecordingStateChange((st) => states.push(st));

      // Verify ChatService never auto-submits messages during STT flow
      const mockAdapter: ChatAdapter = {
        name: 'NoAutoSendAdapter',
        isMock: true,
        description: 'Ensures STT never auto-sends',
        sendMessage: vi.fn(),
      };
      const chatService = new ChatService(mockAdapter);

      await voice.startRecording();
      expect(voice.getRecordingState()).toBe('listening');

      const transcript = await voice.stopRecording();
      expect(transcript).toBe('Check what error is on my VS Code screen');
      expect(stopTrackSpy).toHaveBeenCalledTimes(1);
      expect(transcribeSpy).toHaveBeenCalledTimes(1);
      expect(states).toContain('requesting_permission');
      expect(states).toContain('listening');
      expect(states).toContain('transcribing');
      expect(states).toContain('transcript_ready');
      expect(mockAdapter.sendMessage).not.toHaveBeenCalled();
      expect(chatService.getMessages().filter((m) => m.role === 'user')).toHaveLength(0);
    });

    it('6. handles microphone permission denied and recording cancellation cleanly without invoking transcription', async () => {
      const transcribeSpy = vi.fn();
      (globalThis as any).window = {
        ...(globalThis as any).window,
        electronAPI: { voiceTranscribe: transcribeSpy },
      };

      // A. Permission denied
      const deniedErr = Object.assign(new Error('Permission denied by user'), {
        name: 'NotAllowedError',
      });
      setMockNavigator({
        mediaDevices: {
          getUserMedia: vi.fn(async () => {
            throw deniedErr;
          }),
        },
      });
      (globalThis as any).MediaRecorder = class {
        static isTypeSupported() {
          return true;
        }
      };

      const voice = VoiceService.getInstance();
      await expect(voice.startRecording()).rejects.toThrow('Microphone permission denied');
      expect(voice.getRecordingState()).toBe('permission_denied');

      // Reset for cancel test
      (VoiceService as any).instance = null;
      const stopTrackSpy = vi.fn();
      setMockNavigator({
        mediaDevices: {
          getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrackSpy }] })),
        },
      });
      class CancelMediaRecorder {
        public mimeType = 'audio/webm';
        public state = 'inactive';
        public ondataavailable: ((ev: any) => void) | null = null;
        public onstop: (() => void) | null = null;
        static isTypeSupported() {
          return true;
        }
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          this.onstop?.();
        }
      }
      (globalThis as any).MediaRecorder = CancelMediaRecorder;

      const voice2 = VoiceService.getInstance();
      await voice2.startRecording();
      voice2.cancelRecording();

      expect(voice2.getRecordingState()).toBe('cancelled');
      expect(stopTrackSpy).toHaveBeenCalled();
      expect(transcribeSpy).not.toHaveBeenCalled();
    });

    it('7. runs live VoiceRuntimeManager synthesize -> faster-whisper transcribe roundtrip when Python voice runtime is installed', async () => {
      const manager = new VoiceRuntimeManager();
      if (!manager.isAvailable()) {
        return;
      }

      const synth = await manager.synthesize('Open local voice transcription test for AURA.');
      expect(synth.audioBase64).toBeTruthy();

      const stt = await manager.transcribe(synth.audioBase64, 'en');
      expect(stt.text.toLowerCase()).toContain('voice transcription');
      expect(stt.language).toBe('en');

      await manager.shutdown();
    }, 60000);
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ChatService } from '../src/services/chat/chatService';
import { ConversationManager } from '../src/services/chat/conversationManager';
import type { ChatAdapter } from '../src/services/chat/types';
import { MasterOrchestrator } from '../electron/orchestrator/MasterOrchestrator';
import { OrchestratorModelRouter } from '../electron/orchestrator/OrchestratorModelRouter';
import { registerOrchestratorIpcHandlers } from '../electron/orchestrator/orchestratorIpc';
import { ModelManager } from '../electron/intelligence/ModelManager';
import { CapabilityRegistry } from '../electron/intelligence/capabilityRegistry';
import { ScreenCaptureService } from '../electron/screenCaptureService';
import { DesktopCommandRouter } from '../src/services/desktop/desktopCommandRouter';
import { InfoCommandRouter } from '../src/services/info/infoCommandRouter';
import type { OrchestratorProgressEvent } from '../src/types/orchestrator';
import type { PerceptionSnapshot } from '../src/types/perception';

const VALID_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]);

function makeSnapshot(overrides?: Partial<PerceptionSnapshot>): PerceptionSnapshot {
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
        windowTitle: 'chatService.ts - AURA',
        bounds: { x: 0, y: 0, width: 1280, height: 720 },
        timestamp: now,
        eligibleForCapture: true,
        isAuraWindow: false,
      },
      screenDiff: {
        hasPreviousCapture: true,
        changed: true,
        changeRatio: 0.031,
        changedRegionsCount: 1,
        resolutionChanged: false,
        currentDimensions: { width: 1280, height: 720 },
        timestamp: now,
        summary: 'Active editor updated',
      },
    },
    ocrDerived: {
      available: true,
      engine: 'Windows.Media.Ocr',
      language: 'en-US',
      status: 'ready',
      text: 'export class ChatService',
      redactedText: 'export class ChatService',
      lines: [],
      confidence: 0.96,
      confidenceNote: 'WinRT OCR',
      durationMs: 25,
    },
    uiElements: [],
    inferredContext: {
      applicationCategory: 'ide',
      summary: 'Editing TypeScript code in Visual Studio Code',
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
    ...overrides,
  };
}

function seedCapture(service: ScreenCaptureService, captureId: string, buf: Buffer = VALID_JPEG) {
  (service as any).captures.set(captureId, {
    id: captureId,
    buffer: buf,
    base64: buf.toString('base64'),
    previewDataUrl: 'data:image/jpeg;base64,dGVzdA==',
    width: 1280,
    height: 720,
    createdAt: Date.now(),
    expiresAt: Date.now() + 120_000,
  });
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

/**
 * Full real ChatService -> IPC handlers -> MasterOrchestrator -> TaskPlanner ->
 * SequentialPlanExecutor -> Specialist Agents -> ResponseSynthesizer test harness.
 * Only external network/IPC transport boundaries are simulated.
 */
function createEndToEndHarness(opts?: {
  initialEnabled?: boolean;
  perceptionSnapshot?: PerceptionSnapshot | null;
  weatherImpl?: (loc?: string) => Promise<any>;
  searchImpl?: (query: string) => Promise<any>;
  mcpImpl?: (req: any) => Promise<any>;
  chatAdapterImpl?: ChatAdapter['sendMessage'];
  captureService?: ScreenCaptureService;
  ollamaFetchOverride?: (url: string, init: any) => Promise<any>;
}) {
  let flagEnabled = opts?.initialEnabled ?? false;
  const fakeSettings = {
    get: vi.fn((k: string) => (k === 'orchestrator_enabled' ? flagEnabled : undefined)),
    set: vi.fn((k: string, val: any) => {
      if (k === 'orchestrator_enabled') {
        flagEnabled = Boolean(val);
      }
    }),
  };

  const captureService = opts?.captureService || new ScreenCaptureService();
  const modelManager = ModelManager.getInstance(captureService);
  const modelRouter = new OrchestratorModelRouter({ modelManager });

  const progressListeners = new Set<(evt: OrchestratorProgressEvent) => void>();
  const orchestrator = new MasterOrchestrator({
    modelRouter,
    perceptionService: {
      getLatestSnapshot: () =>
        opts?.perceptionSnapshot === undefined ? makeSnapshot() : opts.perceptionSnapshot,
    },
    activeWindowService: {
      getActiveWindow: async () => ({
        activeWindow: {
          hwnd: '0x1234',
          processName: 'Visual Studio Code',
          processId: 4242,
          windowTitle: 'chatService.ts - AURA',
          bounds: { x: 0, y: 0, width: 1280, height: 720 },
          timestamp: Date.now(),
          eligibleForCapture: true,
          isAuraWindow: false,
        },
        durationMs: 4,
      }),
    } as any,
    liveSearchService: {
      search:
        opts?.searchImpl ||
        (async (query: string) => ({
          success: true,
          query,
          provider: 'gemini',
          text: `Search verified findings for ${query}.`,
          formattedReport: `Search verified findings for ${query}.`,
          sources: [{ title: 'Official Electron Docs', url: 'https://electronjs.org/docs' }],
          spokenSummary: `Found verified information for ${query}.`,
        })),
    } as any,
    weatherService: {
      getWeather:
        opts?.weatherImpl ||
        (async (location?: string) => ({
          success: true,
          locationName: location || 'Tokyo',
          formattedReport: `Weather in ${location || 'Tokyo'}: Clear, 21°C.`,
          spokenSummary: `Currently 21 degrees and clear in ${location || 'Tokyo'}.`,
          current: { temperature: 21, weatherDescription: 'Clear' },
        })),
    } as any,
    mcpClientManager: {
      executeTool:
        opts?.mcpImpl ||
        (async () => ({
          success: true,
          toolName: 'search_threads',
          content: 'Inbox shows 3 unread messages about Q4 Roadmap.',
          data: { totalUnreadMessages: 3 },
        })),
      getAllTools: () => [],
      getServer: () => undefined,
    } as any,
    settingsStore: fakeSettings as any,
  });

  orchestrator.onProgress((evt) => {
    for (const cb of progressListeners) {
      cb(evt);
    }
  });

  // Register real IPC handlers with trusted vs untrusted sender verification
  const handlers = new Map<string, (event: any, arg?: any) => Promise<any>>();
  const trustedSender = { id: 101 };
  const untrustedSender = { id: 999 };
  const mockWindow: any = {
    isDestroyed: () => false,
    webContents: { id: 101, isDestroyed: () => false },
  };

  registerOrchestratorIpcHandlers({
    ipcMain: {
      handle: (channel: string, fn: any) => {
        handlers.set(channel, fn);
      },
    } as any,
    getMainWindow: () => mockWindow,
    getOrchestrator: () => orchestrator,
    settingsStore: fakeSettings as any,
  });

  // Expose preload-equivalent bridge on window.electronAPI
  const electronAPI: any = {
    orchestratorRun: (params: any) => handlers.get('orchestrator:run')!({ sender: trustedSender }, params),
    orchestratorCancel: (params: any) => handlers.get('orchestrator:cancel')!({ sender: trustedSender }, params),
    orchestratorGetStatus: () => handlers.get('orchestrator:status')!({ sender: trustedSender }),
    orchestratorSetEnabled: (params: any) =>
      handlers.get('orchestrator:set-enabled')!({ sender: trustedSender }, params),
    onOrchestratorProgress: (cb: (evt: OrchestratorProgressEvent) => void) => {
      progressListeners.add(cb);
      return () => progressListeners.delete(cb);
    },
    weatherGetCurrent: vi.fn(async (loc?: string) => ({
      success: true,
      locationName: loc || 'Tokyo',
      formattedReport: `Legacy Weather for ${loc || 'Tokyo'}: 21°C`,
      spokenSummary: 'Legacy weather report.',
    })),
    searchWeb: vi.fn(async (q: string) => ({
      success: true,
      formattedReport: `Legacy Search for ${q}`,
      spokenSummary: 'Legacy search report.',
    })),
  };

  (globalThis as any).window = {
    ...(globalThis as any).window,
    electronAPI,
    localStorage: makeInMemoryStorage(),
    addEventListener: vi.fn(),
  };

  // Reset ConversationManager singleton so each test gets an isolated clean store
  (ConversationManager as any).instance = undefined;

  const adapterSendSpy = vi.fn(
    opts?.chatAdapterImpl ||
      (async (_msgs, onChunk) => {
        onChunk?.('<AURA_SPOKEN>Hello from ordinary chat.</AURA_SPOKEN>');
        onChunk?.('<AURA_WRITTEN>Hello! Ordinary streaming response.</AURA_WRITTEN>');
        return '<AURA_SPOKEN>Hello from ordinary chat.</AURA_SPOKEN><AURA_WRITTEN>Hello! Ordinary streaming response.</AURA_WRITTEN>';
      })
  );

  const adapter: ChatAdapter = {
    name: 'TestStreamingAdapter',
    isMock: true,
    description: 'Adapter for M3.5 ChatService orchestration tests',
    sendMessage: adapterSendSpy,
    abort: vi.fn(),
  };

  // Spy Ollama HTTP API unless custom override supplied
  const ollamaChatCalls: any[] = [];
  vi.spyOn(global, 'fetch').mockImplementation(async (url: any, init: any) => {
    const u = String(url);
    if (opts?.ollamaFetchOverride) {
      return opts.ollamaFetchOverride(u, init);
    }
    if (u.includes('/api/version')) {
      return { ok: true, status: 200, json: async () => ({ version: '0.40.18' }) } as any;
    }
    if (u.includes('/api/tags')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          models: [{ name: 'qwen3.5:4b' }, { name: 'qwen3-vl:8b' }],
        }),
      } as any;
    }
    if (u.includes('/api/ps')) {
      return { ok: true, status: 200, json: async () => ({ models: [] }) } as any;
    }
    if (u.includes('/api/chat')) {
      const body = JSON.parse(init.body);
      ollamaChatCalls.push(body);
      const isVisionModel = String(body.model).includes('vl');
      const replyContent = isVisionModel
        ? 'The screen shows TypeScript code in VS Code with a Node module resolution error.'
        : [
            '<AURA_SPOKEN>Completed orchestrated synthesis for your request.</AURA_SPOKEN>',
            '<AURA_WRITTEN>Synthesized orchestrated answer incorporating verified agent findings.</AURA_WRITTEN>',
          ].join('\n');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          model: body.model,
          message: { role: 'assistant', content: replyContent },
          done: true,
        }),
      } as any;
    }
    return { ok: false, status: 404 } as any;
  });

  const chatService = new ChatService(adapter);

  return {
    chatService,
    adapterSendSpy,
    adapterAbortSpy: adapter.abort as ReturnType<typeof vi.fn>,
    orchestrator,
    captureService,
    electronAPI,
    handlers,
    trustedSender,
    untrustedSender,
    ollamaChatCalls,
    fakeSettings,
  };
}

describe('AURA 2.0 M3.5 — ChatService Integration & Live Orchestration', () => {
  const originalWindow = (globalThis as any).window;

  beforeEach(() => {
    ModelManager.resetInstance();
    CapabilityRegistry.getInstance().clearOverrides?.();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    (ConversationManager as any).instance = undefined;
    (globalThis as any).window = originalWindow;
    ModelManager.resetInstance();
    vi.restoreAllMocks();
  });

  it('1. preserves legacy chat and info commands when orchestration is disabled (default false)', async () => {
    const { chatService, adapterSendSpy, orchestrator, electronAPI } = createEndToEndHarness({
      initialEnabled: false,
    });
    const orchRunSpy = vi.spyOn(orchestrator, 'execute');

    await chatService.sendMessage('Hello AURA, explain closures briefly.');
    expect(adapterSendSpy).toHaveBeenCalledTimes(1);
    expect(orchRunSpy).not.toHaveBeenCalled();

    const msgs = chatService.getMessages();
    expect(msgs[msgs.length - 1].content).toContain('Ordinary streaming response');

    // Legacy info command runs handleInfoCommand when orchestration is disabled
    await chatService.sendMessage("What's the weather in Tokyo?");
    expect(electronAPI.weatherGetCurrent).toHaveBeenCalledTimes(1);
    expect(orchRunSpy).not.toHaveBeenCalled();
  });

  it('2. keeps ordinary conversational messages on streaming ChatService when orchestration is enabled', async () => {
    const { chatService, adapterSendSpy, orchestrator } = createEndToEndHarness({
      initialEnabled: true,
    });
    const orchRunSpy = vi.spyOn(orchestrator, 'execute');

    await chatService.sendMessage('Explain how hash tables handle collisions.');
    expect(adapterSendSpy).toHaveBeenCalledTimes(1);
    expect(orchRunSpy).not.toHaveBeenCalled();

    const msgs = chatService.getMessages();
    expect(msgs[msgs.length - 1].status).toBe('complete');
    expect(msgs[msgs.length - 1].content).toContain('Ordinary streaming response');
  });

  it('3. routes eligible desktop_context requests through ChatService -> MasterOrchestrator -> DesktopContextAgent -> ResponseSynthesizer', async () => {
    const { chatService, adapterSendSpy, orchestrator } = createEndToEndHarness({
      initialEnabled: true,
    });
    const orchExecSpy = vi.spyOn(orchestrator, 'execute');

    await chatService.sendMessage('Which application is currently active?');

    expect(adapterSendSpy).not.toHaveBeenCalled();
    expect(orchExecSpy).toHaveBeenCalledTimes(1);

    const msgs = chatService.getMessages();
    const last = msgs[msgs.length - 1];
    expect(last.role).toBe('assistant');
    expect(last.status).toBe('complete');
    expect(last.content).toContain('Visual Studio Code');
    expect(last.content).toContain('chatService.ts - AURA');
  });

  it('4. falls back unsupported standalone coding and simple prompts cleanly to normal ChatService without forcing specialist agents', async () => {
    const { chatService, adapterSendSpy, orchestrator } = createEndToEndHarness({
      initialEnabled: true,
    });
    const orchExecSpy = vi.spyOn(orchestrator, 'execute');

    await chatService.sendMessage('Write a TypeScript debounce function.');

    expect(orchExecSpy).not.toHaveBeenCalled();
    expect(adapterSendSpy).toHaveBeenCalledTimes(1);
    expect(chatService.getMessages().slice(-1)[0].content).toContain('Ordinary streaming response');
  });

  it('5. executes vision inference through ChatService using captureId (single-step) and VisionAgent without leaking base64', async () => {
    const capService = new ScreenCaptureService();
    const capId = `cap-${Date.now()}-chatvis1`;
    seedCapture(capService, capId, VALID_JPEG);
    const expectedB64 = VALID_JPEG.toString('base64');

    const { chatService, adapterSendSpy, ollamaChatCalls } = createEndToEndHarness({
      initialEnabled: true,
      captureService: capService,
    });

    await chatService.sendMessage('Describe what is currently on my screen.', {
      captureId: capId,
    });

    expect(adapterSendSpy).not.toHaveBeenCalled();
    expect(ollamaChatCalls.some((c) => c.model === 'qwen3-vl:8b')).toBe(true);

    const visionCall = ollamaChatCalls.find((c) => c.model === 'qwen3-vl:8b');
    expect(visionCall.messages.find((m: any) => m.role === 'user')?.images).toEqual([expectedB64]);

    const lastMsg = chatService.getMessages().slice(-1)[0];
    expect(lastMsg.status).toBe('complete');
    expect(lastMsg.content).toContain('TypeScript code in VS Code');
    expect(lastMsg.content).not.toContain(expectedB64);
    expect(capService.getCaptureCount()).toBe(0);
  });

  it('6. executes ResearchAgent through ChatService without duplicate legacy InfoCommand execution', async () => {
    const searchSpy = vi.fn(async (query: string) => ({
      success: true,
      query,
      provider: 'gemini',
      text: 'Electron 45 upgraded Chromium and Node LTS.',
      formattedReport: 'Electron 45 upgraded Chromium and Node LTS.',
      sources: [{ title: 'Electron Blog', url: 'https://electronjs.org/blog/electron-45' }],
      spokenSummary: 'Electron 45 upgraded Chromium.',
    }));

    const { chatService, adapterSendSpy, electronAPI } = createEndToEndHarness({
      initialEnabled: true,
      searchImpl: searchSpy,
    });

    await chatService.sendMessage('Search the web for Electron 45 release notes');

    expect(adapterSendSpy).not.toHaveBeenCalled();
    expect(electronAPI.searchWeb).not.toHaveBeenCalled(); // Zero duplicate execution!
    expect(searchSpy).toHaveBeenCalledTimes(1);

    const last = chatService.getMessages().slice(-1)[0];
    expect(last.status).toBe('complete');
    expect(last.content).toContain('https://electronjs.org/blog/electron-45');
  });

  it('7. runs multi-step Vision -> Research execution followed by ResponseSynthesizer via ChatService', async () => {
    const capService = new ScreenCaptureService();
    const capId = `cap-${Date.now()}-multi1`;
    seedCapture(capService, capId, VALID_JPEG);

    const searchSpy = vi.fn(async (q: string) => ({
      success: true,
      query: q,
      provider: 'gemini',
      text: 'Fix ESM exports by adding .js extension or moduleResolution bundler.',
      formattedReport: 'Fix ESM exports by adding .js extension or moduleResolution bundler.',
      sources: [{ title: 'TypeScript TS2835', url: 'https://typescriptlang.org/tsconfig' }],
    }));

    const { chatService, ollamaChatCalls } = createEndToEndHarness({
      initialEnabled: true,
      captureService: capService,
      searchImpl: searchSpy,
    });

    await chatService.sendMessage(
      'Look at my VS Code screen and research why that error occurs online.',
      { captureId: capId }
    );

    expect(ollamaChatCalls.some((c) => c.model === 'qwen3-vl:8b')).toBe(true);
    expect(searchSpy).toHaveBeenCalledTimes(1);
    expect(ollamaChatCalls.some((c) => c.model === 'qwen3.5:4b')).toBe(true);

    const last = chatService.getMessages().slice(-1)[0];
    expect(last.status).toBe('complete');
    expect(last.content).toContain('https://typescriptlang.org/tsconfig');
  });

  it('8. displays finalResponse in ChatService and persists user + assistant messages in ConversationManager', async () => {
    const { chatService } = createEndToEndHarness({ initialEnabled: true });
    const convId = ConversationManager.getInstance().getCurrentConversationId();

    await chatService.sendMessage('Which window is currently active?');

    const uiMessages = chatService.getMessages();
    const persistedConv = ConversationManager.getInstance()
      .getConversations()
      .find((c) => c.id === convId);

    expect(persistedConv).toBeDefined();
    expect(persistedConv!.messages).toHaveLength(uiMessages.length);
    const savedAssistant = persistedConv!.messages[persistedConv!.messages.length - 1];
    expect(savedAssistant.role).toBe('assistant');
    expect(savedAssistant.status).toBe('complete');
    expect(savedAssistant.content).toContain('Visual Studio Code');
  });

  it('9. handles failed specialist agent execution honestly without falling back to duplicate LLM calls', async () => {
    const failingSearch = vi.fn(async () => ({
      success: false,
      query: 'broken query',
      provider: 'gemini',
      text: '',
      sources: [],
      error: 'Search API quota exceeded',
    }));

    const { chatService, adapterSendSpy } = createEndToEndHarness({
      initialEnabled: true,
      searchImpl: failingSearch,
    });

    await chatService.sendMessage('Search the web for quantum computing breakthroughs');

    expect(failingSearch).toHaveBeenCalledTimes(1);
    expect(adapterSendSpy).not.toHaveBeenCalled();

    const last = chatService.getMessages().slice(-1)[0];
    expect(last.status).toBe('error');
    expect(last.content).toContain('Search API quota exceeded');
  });

  it('10. handles partially completed multi-step execution when CodingAgent remains deferred', async () => {
    const capService = new ScreenCaptureService();
    const capId = `cap-${Date.now()}-partial1`;
    seedCapture(capService, capId, VALID_JPEG);

    const { chatService } = createEndToEndHarness({
      initialEnabled: true,
      captureService: capService,
    });

    await chatService.sendMessage(
      'Look at my VS Code screen, research the bug, and write a fix for it.',
      { captureId: capId }
    );

    const last = chatService.getMessages().slice(-1)[0];
    expect(last.status).toBe('complete');
    expect(last.content).toContain('coding');
    expect(last.content.toLowerCase()).toContain('deferred');
  });

  it('11. cancels active orchestrated request cleanly via abortCurrentGeneration without late overwrites', async () => {
    let releaseSlowSearch!: (val: any) => void;
    const slowSearch = vi.fn(
      () =>
        new Promise((resolve) => {
          releaseSlowSearch = resolve;
        })
    );

    const { chatService, orchestrator } = createEndToEndHarness({
      initialEnabled: true,
      searchImpl: slowSearch,
    });
    const cancelSpy = vi.spyOn(orchestrator, 'cancel');

    const sendPromise = chatService.sendMessage('Search the web for latest AI benchmarks');
    await new Promise((r) => setTimeout(r, 25));

    expect(chatService.getState()).toBe('thinking');
    chatService.abortCurrentGeneration();
    expect(chatService.getState()).toBe('idle');
    expect(cancelSpy).toHaveBeenCalled();

    // Release underlying slow promise AFTER operator stopped it
    releaseSlowSearch?.({
      success: true,
      query: 'late',
      provider: 'gemini',
      text: 'Late arrival that must be ignored',
      sources: [],
    });
    await sendPromise;

    const last = chatService.getMessages().slice(-1)[0];
    expect(last.status).toBe('complete');
    expect(last.content).toBe('[Response generation stopped by operator]');
    expect(last.content).not.toContain('Late arrival');
  });

  it('12. handles synthesis timeout/error cleanly and preserves completed specialist findings', async () => {
    const capService = new ScreenCaptureService();
    const capId = `cap-${Date.now()}-synthfail`;
    seedCapture(capService, capId, VALID_JPEG);

    const { chatService } = createEndToEndHarness({
      initialEnabled: true,
      captureService: capService,
      ollamaFetchOverride: async (url: string, init: any) => {
        if (url.includes('/api/version')) {
          return { ok: true, status: 200, json: async () => ({ version: '0.40.18' }) };
        }
        if (url.includes('/api/tags')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ models: [{ name: 'qwen3.5:4b' }, { name: 'qwen3-vl:8b' }] }),
          };
        }
        if (url.includes('/api/ps')) {
          return { ok: true, status: 200, json: async () => ({ models: [] }) };
        }
        if (url.includes('/api/chat')) {
          const body = JSON.parse(init.body);
          if (String(body.model).includes('vl')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                model: 'qwen3-vl:8b',
                message: { role: 'assistant', content: 'Verified terminal stack trace finding.' },
                done: true,
              }),
            };
          }
          // Fail qwen3.5:4b synthesis call
          return { ok: false, status: 503, text: async () => 'Ollama temporarily busy' };
        }
        return { ok: false, status: 404 };
      },
    });

    await chatService.sendMessage(
      'Analyze my screen and research why that stack trace happens',
      { captureId: capId }
    );

    const last = chatService.getMessages().slice(-1)[0];
    expect(last.status).toBe('complete');
    // Deterministic ResponseSynthesizer fallback preserved VisionAgent's finding!
    expect(last.content).toContain('Verified terminal stack trace finding');
  });

  it('13. prevents duplicate concurrent execution from rapid double submissions or duplicate requestIds', async () => {
    let releaseSearch!: (v: any) => void;
    const controlledSearch = vi.fn(
      () =>
        new Promise((resolve) => {
          releaseSearch = resolve;
        })
    );

    const { chatService, orchestrator } = createEndToEndHarness({
      initialEnabled: true,
      searchImpl: controlledSearch,
    });
    const orchExecSpy = vi.spyOn(orchestrator, 'execute');

    const p1 = chatService.sendMessage('Search the web for duplicate guard test', {
      requestId: 'req-dup-check-1',
    });
    const p2 = chatService.sendMessage('Search the web for second blocked attempt', {
      requestId: 'req-dup-check-1',
    });

    await new Promise((r) => setTimeout(r, 25));
    expect(orchExecSpy).toHaveBeenCalledTimes(1);

    releaseSearch?.({
      success: true,
      query: 'duplicate guard test',
      provider: 'gemini',
      text: 'Single execution result.',
      sources: [],
    });
    await Promise.all([p1, p2]);

    // Exactly one user message + one assistant message inserted
    const userMsgs = chatService.getMessages().filter((m) => m.role === 'user');
    expect(userMsgs).toHaveLength(1);
    expect(userMsgs[0].content).toContain('duplicate guard test');
  });

  it('14. isolates delayed orchestration responses when user switches conversations mid-flight', async () => {
    let releaseConvASearch!: (v: any) => void;
    const slowSearch = vi.fn(
      () =>
        new Promise((resolve) => {
          releaseConvASearch = resolve;
        })
    );

    const { chatService } = createEndToEndHarness({
      initialEnabled: true,
      searchImpl: slowSearch,
    });

    const convMgr = ConversationManager.getInstance();
    const convAId = convMgr.getCurrentConversationId();
    const convB = convMgr.createNewConversation('Conversation B');
    convMgr.switchConversation(convAId);

    // Start orchestration in Conversation A
    const pendingConvA = chatService.sendMessage('Search the web for Conv A topic');
    await new Promise((r) => setTimeout(r, 25));
    expect(chatService.getState()).toBe('thinking');

    // User switches to Conversation B while Conv A orchestration is still running
    expect(chatService.loadConversation(convB.id)).toBe(true);
    expect(chatService.getState()).toBe('idle');
    const convBMessagesBefore = chatService.getMessages().length;

    // Conv B's Stop button must NOT cancel Conv A's active request
    chatService.abortCurrentGeneration();

    // Now Conv A finishes while user is still viewing Conv B
    releaseConvASearch?.({
      success: true,
      query: 'Conv A topic',
      provider: 'gemini',
      text: 'Confidential answer specifically for Conv A.',
      sources: [],
    });
    await pendingConvA;

    // Conv B UI messages MUST remain completely unpolluted
    expect(chatService.getMessages().length).toBe(convBMessagesBefore);
    expect(
      chatService.getMessages().some((m) => m.content.includes('Confidential answer specifically for Conv A'))
    ).toBe(false);

    // Switching back to Conv A reveals the persisted answer cleanly
    chatService.loadConversation(convAId);
    expect(
      chatService.getMessages().some((m) => m.content.includes('Synthesized orchestrated answer'))
    ).toBe(true);
  });

  it('15. enforces feature-flag enable/disable toggling and persistence via SettingsStore IPC', async () => {
    const { chatService, electronAPI, fakeSettings, orchestrator, adapterSendSpy } =
      createEndToEndHarness({ initialEnabled: false });
    const orchSpy = vi.spyOn(orchestrator, 'execute');

    // Starts disabled by default
    expect((await electronAPI.orchestratorGetStatus()).enabled).toBe(false);

    // Enable via validated IPC toggle
    const onSnap = await electronAPI.orchestratorSetEnabled({ enabled: true });
    expect(onSnap.enabled).toBe(true);
    expect(fakeSettings.set).toHaveBeenCalledWith('orchestrator_enabled', true);

    await chatService.sendMessage('Which window is currently active?');
    expect(orchSpy).toHaveBeenCalledTimes(1);

    // Disable via validated IPC toggle -> restores legacy behavior immediately
    const offSnap = await electronAPI.orchestratorSetEnabled({ enabled: false });
    expect(offSnap.enabled).toBe(false);

    await chatService.sendMessage("What's the weather in Tokyo?");
    expect(electronAPI.weatherGetCurrent).toHaveBeenCalledTimes(1);
    expect(orchSpy).toHaveBeenCalledTimes(1);
    expect(adapterSendSpy).not.toHaveBeenCalled();
  });

  it('16. keeps DesktopCommandRouter & InfoCommandRouter free of regressions', () => {
    expect(DesktopCommandRouter.parse('Open Spotify')).toMatchObject({
      isCommand: true,
      intent: 'OPEN_APPLICATION',
      targetApp: 'Spotify',
    });
    expect(DesktopCommandRouter.parse('Close all apps')).toMatchObject({
      isCommand: true,
      intent: 'BULK_OPERATION',
    });
    expect(InfoCommandRouter.parse("What's the weather in Paris?")).toMatchObject({
      isInfoIntent: true,
      type: 'weather',
      location: 'Paris',
    });
  });

  it('17. preserves welcome message separation and saves/loads multiple messages sequentially without corruption', async () => {
    const { chatService } = createEndToEndHarness({ initialEnabled: true });

    await chatService.sendMessage('Which application is currently active?');
    await chatService.sendMessage('Hello, summarize what we just checked.');

    const msgs = chatService.getMessages();
    const userCount = msgs.filter((m) => m.role === 'user').length;
    const nonWelcomeAssistantCount = msgs.filter(
      (m) => m.role === 'assistant' && !m.id.startsWith('msg-welcome-')
    ).length;

    expect(userCount).toBe(2);
    expect(nonWelcomeAssistantCount).toBe(2);
    expect(msgs.every((m) => m.status === 'complete')).toBe(true);
  });

  it('18. guarantees zero duplicate assistant messages across fallback or orchestration transitions', async () => {
    const { chatService, electronAPI } = createEndToEndHarness({ initialEnabled: true });

    // Flip flag off at main process WITHOUT notifying ChatService cache beforehand:
    // ChatService falls back cleanly once without inserting a second user or assistant message.
    await electronAPI.orchestratorSetEnabled({ enabled: false });
    await chatService.sendMessage('Which window is currently active?');

    const msgs = chatService.getMessages();
    const userMsgs = msgs.filter((m) => m.role === 'user');
    const asstMsgs = msgs.filter(
      (m) => m.role === 'assistant' && !m.id.startsWith('msg-welcome-')
    );
    expect(userMsgs).toHaveLength(1);
    expect(asstMsgs).toHaveLength(1);
    expect(asstMsgs[0].status).toBe('complete');
  });

  it('19. rejects unauthorized senders and invalid payloads on orchestrator:set-enabled and orchestrator:run IPC', async () => {
    const { handlers, trustedSender, untrustedSender, fakeSettings } = createEndToEndHarness({
      initialEnabled: false,
    });

    await expect(
      handlers.get('orchestrator:set-enabled')!({ sender: untrustedSender }, { enabled: true })
    ).rejects.toThrow('Unauthorized IPC sender');

    await expect(
      handlers.get('orchestrator:set-enabled')!({ sender: trustedSender }, { enabled: 'yes' })
    ).rejects.toThrow('boolean');

    await expect(
      handlers.get('orchestrator:set-enabled')!(
        { sender: trustedSender },
        { enabled: true, extraEvilField: 1 }
      )
    ).rejects.toThrow('Unexpected property');

    // Feature flag stayed safely false!
    expect(fakeSettings.get('orchestrator_enabled')).toBe(false);
  });

  it('20. preserves single-use capture security when unattached or non-vision request passes through ChatService', async () => {
    const capService = new ScreenCaptureService();
    const badCapId = `cap-${Date.now()}-bad`;
    seedCapture(capService, badCapId, Buffer.from('NOT_AN_IMAGE'));

    const { chatService, ollamaChatCalls } = createEndToEndHarness({
      initialEnabled: true,
      captureService: capService,
    });

    await chatService.sendMessage('Analyze my screen capture', { captureId: badCapId });

    // Rejected invalid image signature strictly before calling Ollama Vision!
    expect(ollamaChatCalls.some((c) => c.model === 'qwen3-vl:8b')).toBe(false);
    const last = chatService.getMessages().slice(-1)[0];
    expect(last.status).toBe('error');
    expect(last.content).toContain('valid JPEG, PNG, WebP, or GIF signature');
  });
});

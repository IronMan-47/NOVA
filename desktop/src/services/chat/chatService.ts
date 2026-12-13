import {
  Message,
  ChatAdapter,
  AssistantState,
  ResponseMetrics,
  OrchestrationMessageMeta,
  OrchestrationPhase,
  OrchestrationStepView,
} from './types';
import { OllamaChatAdapter } from './ollamaAdapter';
import type { OllamaStatus, OllamaModel, OllamaConfig } from '../ollama/types';
import { VoiceService } from '../voice/voiceService';
import { VoiceSummaryService } from '../voice/voiceSummaryService';
import { StreamingChannelParser } from './streamingChannelParser';
import { DEFAULT_NOVA_PERSONALITY_PROMPT } from './novaPersonality';
import { DesktopCommandRouter } from '../desktop/desktopCommandRouter';
import { DesktopAppService } from '../desktop/desktopAppService';
import { ConversationManager } from './conversationManager';
import { PersonalContextService } from '../personal/personalContextService';
import { McpCommandRouter, ParsedMcpIntent, EmailContextItem } from '../mcp/mcpCommandRouter';
import { InfoCommandRouter, ParsedInfoIntent } from '../info/infoCommandRouter';
import type { ProviderDescriptor } from '../../../electron/intelligence/types';
import { IntentClassifier } from '../../../electron/orchestrator/IntentClassifier';
import type {
  ConversationContextSnapshot,
  IntentDecision,
  OrchestratorProgressEvent,
  OrchestratorResult,
} from '../../types/orchestrator';
import type { VisionPresetId } from '../../types/perception';

export const DEFAULT_AURA_SYSTEM_PROMPT = DEFAULT_NOVA_PERSONALITY_PROMPT;

interface ActiveGeneration {
  id: string;
  conversationId: string;
  assistantMsgId: string;
  aborted: boolean;
  content: string;
}

interface ActiveOrchestration {
  requestId: string;
  conversationId: string;
  assistantMsgId: string;
  userText: string;
  startedAt: number;
  aborted: boolean;
  progressStage?: string;
  progressMessage?: string;
  unsubscribeProgress?: () => void;
}

export class ChatService {
  private adapter: ChatAdapter;
  private messages: Message[] = [];
  private state: AssistantState = 'idle';
  private backendStatus: OllamaStatus = 'CONNECTING';
  private selectedModel: string = 'qwen3.5:4b';
  private availableModels: OllamaModel[] = [];
  private ollamaVersion: string = '';
  private systemPrompt: string = DEFAULT_AURA_SYSTEM_PROMPT;
  private activeProvider: string = 'ollama';
  private availableProviders: ProviderDescriptor[] = [];

  // Active generation tracker (Milestone 2.1: Fix Cancellation Race)
  private activeGeneration: ActiveGeneration | null = null;
  // M3.5 Active orchestrations keyed by requestId (isolated per request & conversation)
  private activeOrchestrations: Map<string, ActiveOrchestration> = new Map();
  private orchestrationEnabled: boolean = false;
  private readonly intentClassifier = new IntentClassifier();

  // Active email context buffer for conversational follow-ups
  private lastRetrievedEmails: EmailContextItem[] = [];

  // Single-use Draft confirmation state (Priority 1)
  private pendingApprovalToken: string | null = null;
  private pendingDraftPayload: Record<string, any> | null = null;

  private listeners: Set<() => void> = new Set();
  private stateListeners: Set<(state: AssistantState) => void> = new Set();
  private statusListeners: Set<(status: OllamaStatus, info: { model: string; version: string; error?: string }) => void> = new Set();

  constructor(adapter?: ChatAdapter) {
    this.adapter = adapter || new OllamaChatAdapter();

    // Clean initial welcome message or load persisted active session
    const activeConv = ConversationManager.getInstance().getCurrentConversation();
    if (activeConv && activeConv.messages && activeConv.messages.length > 0) {
      this.messages = [...activeConv.messages];
    } else {
      this.messages = [
        {
          id: 'msg-welcome-0',
          role: 'assistant',
          content: `NOVA System v2.0 Initialized (Neural Orchestration and Visual Assistant).\nConnected to local Ollama instance (Private & Zero Telemetry).\n\nModel active: qwen3.5:4b\nHow may I assist your workflow today?`,
          timestamp: Date.now(),
          status: 'complete',
        },
      ];
    }

    // Wire voice runtime state into assistant state
    const voice = VoiceService.getInstance();
    voice.onRecordingStateChange((recState) => {
      if (this.state === 'idle' || this.state === 'listening' || this.state === 'transcribing') {
        if (recState === 'listening' || recState === 'requesting_permission') {
          this.setState('listening');
        } else if (recState === 'transcribing') {
          this.setState('transcribing');
        } else if (
          recState === 'idle' ||
          recState === 'transcript_ready' ||
          recState === 'permission_denied' ||
          recState === 'cancelled' ||
          recState === 'error'
        ) {
          this.setState('idle');
        }
      }
    });

    voice.onPlaybackChange((isPlaying) => {
      if (this.state === 'idle' || this.state === 'speaking') {
        this.setState(isPlaying ? 'speaking' : 'idle');
      }
    });

    // Milestone 4.2: Wire voice summary state into assistant state
    const summaryService = VoiceSummaryService.getInstance();
    summaryService.onSummarizingChange((isSummarizing) => {
      if (this.state === 'idle' || this.state === 'summarizing') {
        this.setState(isSummarizing ? 'summarizing' : 'idle');
      }
    });

    // Initialize Ollama connection check
    this.initializeConnection();

    // Cancel any active orchestration requests cleanly if renderer unloads/reloads
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('beforeunload', () => {
        for (const orch of this.activeOrchestrations.values()) {
          orch.aborted = true;
          orch.unsubscribeProgress?.();
          window.electronAPI
            ?.orchestratorCancel?.({ requestId: orch.requestId, reason: 'Renderer unloading.' })
            .catch(() => {});
        }
        this.activeOrchestrations.clear();
      });
    }
  }

  public async initializeConnection(): Promise<void> {
    this.setBackendStatus('CONNECTING');

    if (typeof window !== 'undefined' && window.electronAPI) {
      try {
        if (window.electronAPI.modelGetActiveProvider) {
          const prov = await window.electronAPI.modelGetActiveProvider();
          if (prov) this.activeProvider = prov;

          const provs = await window.electronAPI.modelListProviders();
          if (Array.isArray(provs)) this.availableProviders = provs;

          const activeModel = await window.electronAPI.modelGetActiveModel();
          if (activeModel) this.selectedModel = activeModel;

          if (window.electronAPI.orchestratorGetStatus) {
            window.electronAPI
              .orchestratorGetStatus()
              .then((st) => {
                this.orchestrationEnabled = Boolean(st?.enabled);
              })
              .catch(() => {});
          }

          if (window.electronAPI.ollamaGetConfig) {
            const config = await window.electronAPI.ollamaGetConfig();
            if (config?.systemPrompt) this.systemPrompt = config.systemPrompt;
          }

          const health = await window.electronAPI.modelCheckHealth({ providerId: this.activeProvider });
          if (health.ok) {
            this.ollamaVersion = health.version || '';
            const discovered = await window.electronAPI.modelDiscoverModels(this.activeProvider);
            this.availableModels = (discovered || []).map((m) => ({
              name: m.name,
              model: m.name,
              size: m.size,
              modified_at: m.modifiedAt,
              digest: m.digest,
              details: {
                parameter_size: m.parameterSize,
                quantization_level: m.quantizationLevel,
                family: m.family,
              },
            }));

            if (this.availableModels.length === 0) {
              this.setBackendStatus('MODEL NOT AVAILABLE');
            } else {
              this.setBackendStatus('CONNECTED');
            }
          } else {
            this.setBackendStatus('DISCONNECTED', health.error);
          }
          return;
        }

        if (window.electronAPI.ollamaCheckConnection) {
          const config = await window.electronAPI.ollamaGetConfig();
          if (config?.selectedModel) {
            this.selectedModel = config.selectedModel;
          }
          if (config?.systemPrompt) {
            this.systemPrompt = config.systemPrompt;
          }

          const conn = await window.electronAPI.ollamaCheckConnection();
          if (conn.ok) {
            this.ollamaVersion = conn.version || '';
            const modelsRes = await window.electronAPI.ollamaGetModels();
            this.availableModels = modelsRes.models || [];

            if (this.availableModels.length === 0) {
              this.setBackendStatus('MODEL NOT AVAILABLE');
            } else {
              this.setBackendStatus('CONNECTED');
            }
          } else {
            this.setBackendStatus('DISCONNECTED', conn.error);
          }
        }
      } catch (err: any) {
        this.setBackendStatus('DISCONNECTED', err?.message || String(err));
      }
    } else {
      // In tests or headless environment
      this.setBackendStatus('CONNECTED');
    }
  }

  public getActiveProvider(): string {
    return this.activeProvider;
  }

  public getAvailableProviders(): ProviderDescriptor[] {
    return [...this.availableProviders];
  }

  public async setActiveProvider(providerId: string): Promise<{ success: boolean; error?: string }> {
    if (!providerId || !providerId.trim()) {
      return { success: false, error: 'Provider ID cannot be empty.' };
    }
    const cleanId = providerId.trim();
    const previousProvider = this.activeProvider;
    const previousModel = this.selectedModel;

    if (typeof window !== 'undefined' && window.electronAPI?.modelSetProvider) {
      try {
        const res = await window.electronAPI.modelSetProvider(cleanId);
        if (!res.success) {
          this.activeProvider = previousProvider;
          this.selectedModel = previousModel;
          this.notifyStatus(res.error || `Failed to switch to provider "${cleanId}".`);
          return res;
        }

        this.activeProvider = cleanId;

        if (window.electronAPI.modelGetActiveModel) {
          const activeModel = await window.electronAPI.modelGetActiveModel();
          if (activeModel) {
            this.selectedModel = activeModel;
          }
        }

        await this.refreshModels();
        const health = await window.electronAPI.modelCheckHealth({ providerId: cleanId });
        if (health.ok) {
          this.ollamaVersion = health.version || '';
          this.setBackendStatus(this.availableModels.length > 0 ? 'CONNECTED' : 'MODEL NOT AVAILABLE');
        } else {
          this.setBackendStatus('DISCONNECTED', health.error);
        }

        this.notifyStatus();
        this.notify();
        return { success: true };
      } catch (err: any) {
        // Roll back state on unexpected failure
        this.activeProvider = previousProvider;
        this.selectedModel = previousModel;
        try {
          await window.electronAPI.modelSetProvider(previousProvider);
        } catch {}
        const errorMsg = err?.message || String(err);
        this.setBackendStatus('ERROR', errorMsg);
        this.notifyStatus(errorMsg);
        this.notify();
        return { success: false, error: errorMsg };
      }
    }

    this.activeProvider = cleanId;
    this.notifyStatus();
    this.notify();
    return { success: true };
  }

  public getMessages(): Message[] {
    return [...this.messages];
  }

  public getState(): AssistantState {
    return this.state;
  }

  public getBackendStatus(): OllamaStatus {
    return this.backendStatus;
  }

  public getSelectedModel(): string {
    return this.selectedModel;
  }

  public getAvailableModels(): OllamaModel[] {
    return [...this.availableModels];
  }

  public getOllamaVersion(): string {
    return this.ollamaVersion;
  }

  public getSystemPrompt(): string {
    return this.systemPrompt;
  }

  public getEffectiveSystemPrompt(): string {
    const contextBlock = PersonalContextService.getInstance().generateSystemPromptBlock();
    if (!contextBlock) return this.systemPrompt;
    return `${this.systemPrompt}\n${contextBlock}`;
  }

  public isOrchestrationEnabled(): boolean {
    return this.orchestrationEnabled;
  }

  public setOrchestrationEnabled(enabled: boolean): void {
    this.orchestrationEnabled = Boolean(enabled);
  }

  public getActiveOrchestrationCount(): number {
    return this.activeOrchestrations.size;
  }

  private getActiveOrchestrationForConversation(
    conversationId: string
  ): ActiveOrchestration | undefined {
    for (const entry of this.activeOrchestrations.values()) {
      if (!entry.aborted && entry.conversationId === conversationId) {
        return entry;
      }
    }
    return undefined;
  }

  private hasActiveRequestForConversation(conversationId: string): boolean {
    if (this.activeGeneration && this.activeGeneration.conversationId === conversationId) {
      return true;
    }
    return Boolean(this.getActiveOrchestrationForConversation(conversationId));
  }

  private syncStateForCurrentConversation(): void {
    const convId = ConversationManager.getInstance().getCurrentConversationId();
    const hasActiveGenHere =
      Boolean(this.activeGeneration) && this.activeGeneration?.conversationId === convId;
    const hasActiveOrchHere = Boolean(this.getActiveOrchestrationForConversation(convId));

    if (hasActiveGenHere || hasActiveOrchHere) {
      this.setState('thinking');
      this.setBackendStatus('GENERATING');
    } else {
      this.setState('idle');
      if (this.backendStatus === 'GENERATING') {
        this.setBackendStatus('CONNECTED');
      }
    }
  }

  public loadConversation(id: string): boolean {
    const conv = ConversationManager.getInstance().switchConversation(id);
    if (conv) {
      if (conv.messages.length > 0) {
        this.messages = [...conv.messages];
      } else {
        this.messages = [
          {
            id: `msg-welcome-${Date.now()}`,
            role: 'assistant',
            content: `NOVA System Initialized.\n\nModel active: ${this.selectedModel}\nHow may I assist you today?`,
            timestamp: Date.now(),
            status: 'complete',
          },
        ];
      }
      this.syncStateForCurrentConversation();
      this.notify();
      return true;
    }
    return false;
  }

  public newConversation(title?: string): void {
    ConversationManager.getInstance().createNewConversation(title);
    this.messages = [
      {
        id: `msg-welcome-${Date.now()}`,
        role: 'assistant',
        content: `New session initialized.\n\nModel active: ${this.selectedModel}\nWhat would you like to focus on today?`,
        timestamp: Date.now(),
        status: 'complete',
      },
    ];
    this.syncStateForCurrentConversation();
    this.notify();
  }

  public async setSystemPrompt(prompt: string): Promise<void> {
    if (typeof prompt !== 'string' || prompt.length > 8192) {
      throw new Error('System prompt must be a string up to 8192 characters.');
    }
    this.systemPrompt = prompt;
    if (typeof window !== 'undefined' && window.electronAPI?.ollamaSaveConfig) {
      await window.electronAPI.ollamaSaveConfig({ systemPrompt: prompt });
    }
  }

  public async setSelectedModel(modelName: string): Promise<void> {
    if (!modelName || !modelName.trim()) {
      throw new Error('Model name cannot be empty.');
    }
    const clean = modelName.trim();
    const previousModel = this.selectedModel;

    if (typeof window !== 'undefined' && window.electronAPI?.modelSetActiveModel) {
      try {
        const res = await window.electronAPI.modelSetActiveModel(clean);
        if (!res.success) {
          throw new Error(res.error || `Failed to activate model "${clean}".`);
        }
        this.selectedModel = clean;
        this.notifyStatus();
        this.notify();
      } catch (err: any) {
        this.selectedModel = previousModel;
        this.notifyStatus(err?.message || String(err));
        this.notify();
        throw err;
      }
    } else {
      this.selectedModel = clean;
      this.notifyStatus();
      this.notify();
    }
  }

  public async refreshModels(): Promise<OllamaModel[]> {
    if (typeof window !== 'undefined' && window.electronAPI) {
      try {
        if (window.electronAPI.modelDiscoverModels) {
          const discovered = await window.electronAPI.modelDiscoverModels(this.activeProvider);
          this.availableModels = (discovered || []).map((m) => ({
            name: m.name,
            model: m.name,
            size: m.size,
            modified_at: m.modifiedAt,
            digest: m.digest,
            details: {
              parameter_size: m.parameterSize,
              quantization_level: m.quantizationLevel,
              family: m.family,
            },
          }));

          const health = await window.electronAPI.modelCheckHealth({ providerId: this.activeProvider });
          if (health.ok) {
            this.setBackendStatus(this.availableModels.length > 0 ? 'CONNECTED' : 'MODEL NOT AVAILABLE');
          } else {
            this.setBackendStatus('DISCONNECTED', health.error);
          }
          this.notify();
          return this.availableModels;
        }

        if (window.electronAPI.ollamaGetModels) {
          const res = await window.electronAPI.ollamaGetModels();
          this.availableModels = res.models || [];
          if (this.availableModels.length > 0) {
            this.setBackendStatus('CONNECTED');
          } else {
            this.setBackendStatus('MODEL NOT AVAILABLE');
          }
          this.notify();
          return this.availableModels;
        }
      } catch (err: any) {
        this.setBackendStatus('ERROR', err?.message || String(err));
        return [];
      }
    }
    return this.availableModels;
  }

  public setAdapter(adapter: ChatAdapter) {
    this.adapter = adapter;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public subscribeState(listener: (state: AssistantState) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  public subscribeStatus(
    listener: (status: OllamaStatus, info: { model: string; version: string; error?: string }) => void
  ): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  private setState(newState: AssistantState) {
    this.state = newState;
    this.stateListeners.forEach((fn) => fn(newState));
  }

  private setBackendStatus(status: OllamaStatus, errorMsg?: string) {
    this.backendStatus = status;
    this.notifyStatus(errorMsg);
  }

  private notifyStatus(errorMsg?: string) {
    this.statusListeners.forEach((fn) =>
      fn(this.backendStatus, {
        model: this.selectedModel,
        version: this.ollamaVersion,
        error: errorMsg,
      })
    );
  }

  /**
   * Milestone 2.1 & M3.5: Robust Request-Scoped Cancellation
   * Cancels the active request (legacy generation or active MasterOrchestrator request)
   * scoped strictly to the current conversation so another conversation's request is unaffected.
   */
  public abortCurrentGeneration(): void {
    const currentConvId = ConversationManager.getInstance().getCurrentConversationId();
    const activeOrch = this.getActiveOrchestrationForConversation(currentConvId);

    if (activeOrch) {
      activeOrch.aborted = true;
      activeOrch.unsubscribeProgress?.();
      this.activeOrchestrations.delete(activeOrch.requestId);

      if (typeof window !== 'undefined' && window.electronAPI?.orchestratorCancel) {
        window.electronAPI
          .orchestratorCancel({
            requestId: activeOrch.requestId,
            reason: 'Cancelled by operator in Chat UI.',
          })
          .catch(() => {});
      }

      VoiceSummaryService.getInstance().abort();
      VoiceService.getInstance().stopAudio();

      const stoppedContent = '[Response generation stopped by operator]';
      const cancelEvent = {
        stage: 'cancelled',
        message: 'Cancelled by operator in Chat UI.',
        elapsedMs: Date.now() - activeOrch.startedAt,
      };
      const applyCancelledMeta = (existing?: OrchestrationMessageMeta): OrchestrationMessageMeta | undefined =>
        existing
          ? {
              ...existing,
              phase: 'cancelled',
              stageLabel: 'Cancelled by operator',
              status: 'cancelled',
              steps: existing.steps.map((s) =>
                s.status === 'running' || s.status === 'pending'
                  ? { ...s, status: 'cancelled', statusMessage: 'Cancelled by user.' }
                  : s
              ),
              events: [...existing.events, cancelEvent].slice(-24),
              durationMs: Date.now() - activeOrch.startedAt,
            }
          : undefined;

      const idx = this.messages.findIndex((m) => m.id === activeOrch.assistantMsgId);
      if (idx !== -1) {
        this.messages[idx] = {
          ...this.messages[idx],
          content: stoppedContent,
          status: 'complete',
          orchestration: applyCancelledMeta(this.messages[idx].orchestration),
        };
      }
      ConversationManager.getInstance().replaceMessageInConversation(
        currentConvId,
        activeOrch.assistantMsgId,
        (existing) => ({
          ...existing,
          content: stoppedContent,
          status: 'complete',
          orchestration: applyCancelledMeta(existing.orchestration),
        }),
        this.selectedModel
      );

      this.setState('idle');
      this.setBackendStatus('CONNECTED');
      this.notify();
      return;
    }

    if (
      !this.activeGeneration ||
      this.activeGeneration.conversationId !== currentConvId ||
      this.state === 'idle'
    ) {
      return;
    }

    const currentGen = this.activeGeneration;
    currentGen.aborted = true;
    this.activeGeneration = null;

    if (this.adapter.abort) {
      this.adapter.abort(currentGen.id);
    }

    VoiceSummaryService.getInstance().abort();
    VoiceService.getInstance().stopAudio();

    const idx = this.messages.findIndex((m) => m.id === currentGen.assistantMsgId);
    if (idx !== -1) {
      const existing = this.messages[idx];
      this.messages[idx] = {
        ...existing,
        content: currentGen.content || '[Response generation stopped by operator]',
        status: 'complete',
      };
    }

    this.setState('idle');
    this.setBackendStatus('CONNECTED');
    this.notify();
  }

  public async sendMessage(
    content: string,
    options?: {
      captureId?: string;
      previewDataUrl?: string;
      sourceId?: string;
      presetId?: VisionPresetId;
      requestId?: string;
    }
  ): Promise<void> {
    const trimmedContent = content.trim();
    const convManager = ConversationManager.getInstance();
    const originConvId = convManager.getCurrentConversationId();

    if (!trimmedContent || this.state !== 'idle' || this.hasActiveRequestForConversation(originConvId)) {
      return;
    }

    const explicitReqId =
      typeof options?.requestId === 'string' && options.requestId.trim()
        ? options.requestId.trim()
        : '';
    if (explicitReqId && this.activeOrchestrations.has(explicitReqId)) {
      return;
    }

    const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const generationId = explicitReqId || `gen-${uniqueSuffix}`;
    const assistantMessageId = `asst-${uniqueSuffix}`;

    const userMessage: Message = {
      id: `user-${uniqueSuffix}`,
      role: 'user',
      content: trimmedContent,
      timestamp: Date.now(),
      status: 'complete',
      hasScreenshot: Boolean(options?.captureId),
      screenshotPreview: options?.previewDataUrl,
    };

    const initialAssistantMessage: Message = {
      id: assistantMessageId,
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
      status: 'sending',
    };

    this.messages.push(userMessage, initialAssistantMessage);
    this.notify();

    // Handle Pending Single-Use Draft Confirmation/Rejection (Priority 1)
    if (this.pendingApprovalToken && this.pendingDraftPayload) {
      const clean = trimmedContent.toLowerCase();
      const isConfirm = /^(?:yes|confirm|proceed|save|save\s+draft|do\s+it|please\s+save|sure|ok|okay|send|save\s+it)\b/i.test(clean);
      const isCancel = /^(?:no|cancel|abort|stop|don't\s+save|never\s*mind|discard)\b/i.test(clean);

      if (isConfirm) {
        const token = this.pendingApprovalToken;
        const payload = this.pendingDraftPayload;
        this.pendingApprovalToken = null;
        this.pendingDraftPayload = null;
        return this.handleMcpCommand(
          {
            isMcpIntent: true,
            serverId: 'gmail',
            toolName: 'create_draft',
            parameters: { ...payload, approvalToken: token },
            description: 'Execute confirmed draft creation',
          },
          userMessage,
          initialAssistantMessage
        );
      } else if (isCancel) {
        this.pendingApprovalToken = null;
        this.pendingDraftPayload = null;
        return this.handleDeterministicNotice(
          'Draft creation cancelled. The draft has not been saved in Gmail.',
          'Draft creation cancelled.',
          userMessage,
          initialAssistantMessage
        );
      }
    }

    // M3.5 MasterOrchestrator Integration (gated by main-process feature flag `orchestrator_enabled`, default false)
    const hasOrchestratorBridge =
      typeof window !== 'undefined' && typeof window.electronAPI?.orchestratorRun === 'function';

    if (hasOrchestratorBridge) {
      const preflightEntry: ActiveOrchestration = {
        requestId: generationId,
        conversationId: originConvId,
        assistantMsgId: assistantMessageId,
        userText: trimmedContent,
        startedAt: Date.now(),
        aborted: false,
      };
      this.activeOrchestrations.set(generationId, preflightEntry);
      this.setState('thinking');
      this.setBackendStatus('GENERATING');

      let serverEnabled = this.orchestrationEnabled;
      try {
        if (window.electronAPI?.orchestratorGetStatus) {
          const statusSnap = await window.electronAPI.orchestratorGetStatus();
          serverEnabled = Boolean(statusSnap?.enabled);
          this.orchestrationEnabled = serverEnabled;
        }
      } catch {
        serverEnabled = this.orchestrationEnabled;
      }

      if (preflightEntry.aborted) {
        this.activeOrchestrations.delete(generationId);
        return;
      }

      if (serverEnabled) {
        const intentDecision = this.intentClassifier.classify({
          userText: trimmedContent,
          captureId: options?.captureId,
          sourceId: options?.sourceId,
        });

        if (this.isEligibleForOrchestration(trimmedContent, intentDecision, options)) {
          const outcome = await this.executeOrchestratedRequest(
            preflightEntry,
            userMessage,
            options
          );
          if (outcome !== 'fallback_disabled') {
            return;
          }
          // Main-process flag turned off concurrently before any execution occurred: proceed once via legacy path
        }
      }

      this.activeOrchestrations.delete(generationId);
      if (ConversationManager.getInstance().getCurrentConversationId() === originConvId) {
        this.setBackendStatus('CONNECTED');
      }
    }

    await this.continueLegacySendMessage(
      generationId,
      originConvId,
      userMessage,
      initialAssistantMessage,
      options
    );
  }

  /**
   * Determines deterministically from a single IntentClassifier classification whether a request
   * should execute through MasterOrchestrator (reusing existing routers without double execution).
   */
  public isEligibleForOrchestration(
    content: string,
    decision: IntentDecision,
    _options?: { captureId?: string; sourceId?: string }
  ): boolean {
    if (decision.intent === 'desktop_context') {
      return true;
    }

    if (decision.intent === 'vision' || decision.intent === 'multi_step') {
      return true;
    }

    if (decision.intent === 'research') {
      if (decision.matchedRouter === 'mcp') {
        // Keep indexed email follow-ups relying on renderer cached lastRetrievedEmails in ChatService
        const mcpIntent = McpCommandRouter.parse(content, this.lastRetrievedEmails);
        if (typeof mcpIntent.parameters?.autoSummarizeIndex === 'number') {
          return false;
        }
      }
      return true;
    }

    if (decision.intent === 'action_proposal' && decision.matchedRouter === 'desktop') {
      // Keep explicit single-app launch/close working via DesktopAppService;
      // route destructive compound action proposals safely to MasterOrchestrator (plan_only).
      const desktopCmd = DesktopCommandRouter.parse(content);
      return !desktopCmd.isCommand;
    }

    return false;
  }

  private buildBoundedConversationSnapshot(
    originConvId: string,
    excludeMessageIds: Set<string>
  ): ConversationContextSnapshot {
    const conv = ConversationManager.getInstance()
      .getConversations()
      .find((c) => c.id === originConvId);
    const sourceMessages = conv?.messages ?? this.messages;

    const priorMessages = sourceMessages
      .filter(
        (m) =>
          !excludeMessageIds.has(m.id) &&
          !m.id.startsWith('msg-welcome-') &&
          typeof m.content === 'string' &&
          m.content.trim().length > 0
      )
      .slice(-20)
      .map((m) => ({
        id: m.id.slice(0, 128),
        role: m.role,
        content: m.content.slice(0, 16000),
        timestamp: typeof m.timestamp === 'number' ? m.timestamp : Date.now(),
        hasScreenshot: Boolean(m.hasScreenshot),
      }));

    return {
      conversationId: originConvId,
      title: conv?.title?.slice(0, 120),
      selectedModel: this.selectedModel,
      messages: priorMessages,
      totalMessageCount: sourceMessages.length,
      capturedAt: Date.now(),
    };
  }

  private mapStageToPhaseAndLabel(stage: string): {
    phase: OrchestrationPhase;
    label: string;
  } {
    switch (stage) {
      case 'received':
        return { phase: 'planning', label: 'Request accepted' };
      case 'classifying':
        return { phase: 'planning', label: 'Classifying request intent' };
      case 'context_assembly':
      case 'building_context':
        return { phase: 'planning', label: 'Assembling execution context' };
      case 'planning':
        return { phase: 'planning', label: 'Plan generated' };
      case 'routing':
        return { phase: 'executing', label: 'Selecting model & agent route' };
      case 'queued':
        return { phase: 'executing', label: 'Queued for sequential inference' };
      case 'running':
      case 'running_step':
        return { phase: 'executing', label: 'Executing specialist step' };
      case 'synthesizing':
        return { phase: 'synthesizing', label: 'Synthesizing final response' };
      case 'completed':
        return { phase: 'completed', label: 'Completed' };
      case 'cancelled':
        return { phase: 'cancelled', label: 'Cancelled' };
      case 'timed_out':
        return { phase: 'timed_out', label: 'Timed out' };
      case 'failed':
        return { phase: 'failed', label: 'Execution failed' };
      default:
        return { phase: 'planning', label: 'Processing' };
    }
  }

  private async executeOrchestratedRequest(
    entry: ActiveOrchestration,
    userMessage: Message,
    options?: {
      captureId?: string;
      previewDataUrl?: string;
      sourceId?: string;
      presetId?: VisionPresetId;
    }
  ): Promise<'handled' | 'fallback_disabled'> {
    const { requestId, conversationId, assistantMsgId, userText, startedAt } = entry;

    if (typeof window === 'undefined' || !window.electronAPI?.orchestratorRun) {
      this.activeOrchestrations.delete(requestId);
      return 'fallback_disabled';
    }

    const excludeIds = new Set<string>([userMessage.id, assistantMsgId]);
    const snapshot = this.buildBoundedConversationSnapshot(conversationId, excludeIds);

    let liveMeta: OrchestrationMessageMeta = {
      requestId,
      phase: 'planning',
      stageLabel: 'Request accepted',
      status: 'received',
      retryUserText: userText,
      steps: [],
      events: [{ stage: 'received', message: 'Request accepted.', elapsedMs: 0 }],
      warnings: [],
      sources: [],
      modelsUsed: [],
    };

    const syncLiveMetaToViewAndStore = (nextMeta: OrchestrationMessageMeta) => {
      liveMeta = nextMeta;
      ConversationManager.getInstance().replaceMessageInConversation(
        conversationId,
        assistantMsgId,
        (existing) => ({
          ...existing,
          orchestration: nextMeta,
        })
      );
      if (ConversationManager.getInstance().getCurrentConversationId() === conversationId) {
        const idx = this.messages.findIndex((m) => m.id === assistantMsgId);
        if (idx !== -1) {
          this.messages[idx] = {
            ...this.messages[idx],
            orchestration: nextMeta,
          };
          this.notify();
        }
      }
    };

    // Initialize live orchestration metadata on placeholder message before invoking IPC
    const initIdx = this.messages.findIndex((m) => m.id === assistantMsgId);
    if (initIdx !== -1) {
      this.messages[initIdx] = {
        ...this.messages[initIdx],
        orchestration: liveMeta,
      };
    }

    // Persist user turn + pending assistant placeholder in the exact originating conversation
    ConversationManager.getInstance().updateConversationMessagesFor(
      conversationId,
      this.messages,
      this.selectedModel,
      userMessage.content
    );
    this.notify();

    if (window.electronAPI.onOrchestratorProgress) {
      entry.unsubscribeProgress = window.electronAPI.onOrchestratorProgress(
        (evt: OrchestratorProgressEvent) => {
          if (!evt || evt.requestId !== requestId || entry.aborted) {
            return;
          }
          entry.progressStage = evt.stage;
          entry.progressMessage = evt.message;

          const mapped = this.mapStageToPhaseAndLabel(evt.stage);
          let nextSteps = liveMeta.steps;
          let nextIntent = liveMeta.intent;
          let nextMode = liveMeta.executionMode;
          let nextWarnings = liveMeta.warnings;

          if (evt.stage === 'planning' && evt.taskPlan) {
            nextSteps = evt.taskPlan.steps.map(
              (s): OrchestrationStepView => ({
                stepId: s.stepId,
                sequence: s.sequence,
                agent: s.agent,
                description: s.description,
                status: s.status,
                executionAvailability: s.executionAvailability,
              })
            );
            nextMode = evt.taskPlan.executionMode;
            if (evt.intentSummary) {
              nextIntent = evt.intentSummary.intent;
            }
            if (evt.taskPlan.warnings.length > 0) {
              nextWarnings = Array.from(new Set([...nextWarnings, ...evt.taskPlan.warnings]));
            }
          }

          if (evt.stage === 'running_step') {
            nextSteps = nextSteps.map((s) =>
              s.stepId === evt.stepId
                ? {
                    ...s,
                    status: evt.stepStatus || 'running',
                    statusMessage: evt.message,
                    durationMs: evt.durationMs ?? s.durationMs,
                    error: evt.error ?? s.error,
                    warning: evt.warning ?? s.warning,
                  }
                : s
            );
          }

          const nextEvents = [
            ...liveMeta.events,
            {
              stage:
                evt.stage === 'running_step'
                  ? `${evt.agent}:${evt.stepStatus || 'running'}`
                  : evt.stage,
              message: evt.message,
              elapsedMs: evt.elapsedMs,
            },
          ].slice(-24);

          syncLiveMetaToViewAndStore({
            ...liveMeta,
            phase: mapped.phase,
            stageLabel:
              evt.stage === 'running_step'
                ? `${evt.agent} (${evt.stepStatus || 'running'})`
                : mapped.label,
            status:
              evt.stage === 'running_step'
                ? evt.stepStatus || 'running'
                : evt.stage === 'completed' ||
                  evt.stage === 'failed' ||
                  evt.stage === 'cancelled' ||
                  evt.stage === 'timed_out'
                ? evt.stage
                : 'running',
            intent: nextIntent,
            executionMode: nextMode,
            steps: nextSteps,
            events: nextEvents,
            warnings: nextWarnings,
          });

          if (ConversationManager.getInstance().getCurrentConversationId() === conversationId) {
            if (
              evt.stage !== 'completed' &&
              evt.stage !== 'failed' &&
              evt.stage !== 'cancelled' &&
              evt.stage !== 'timed_out'
            ) {
              this.setState('thinking');
            }
          }
        }
      );
    }

    try {
      const result: OrchestratorResult = await window.electronAPI.orchestratorRun({
        requestId,
        conversationId,
        userText,
        conversationSnapshot: snapshot,
        captureId: options?.captureId,
        sourceId: options?.sourceId,
        presetId: options?.presetId,
      });

      if (entry.aborted) {
        return 'handled';
      }

      // If main-process feature flag was disabled before any specialist step ran, cleanly fall back once
      if (
        !result.ok &&
        result.steps.length === 0 &&
        result.errors.some((e) => e.includes('disabled by feature flag'))
      ) {
        this.orchestrationEnabled = false;
        return 'fallback_disabled';
      }

      const requiresVisionCapture = Boolean(
        !options?.captureId &&
          !options?.sourceId &&
          ((result.intent?.requiresVision && result.taskPlan?.executionMode === 'plan_only') ||
            result.steps.some(
              (s) =>
                s.agent === 'vision' &&
                s.status === 'failed' &&
                /(?:capture|captureId|snapshot|image)/i.test(s.error || '')
            ))
      );

      const finalSteps: OrchestrationStepView[] = (result.taskPlan?.steps || []).map((planStep) => {
        const execStep = result.steps.find((st) => st.stepId === planStep.stepId);
        const liveStep = liveMeta.steps.find((ls) => ls.stepId === planStep.stepId);
        return {
          stepId: planStep.stepId,
          sequence: planStep.sequence,
          agent: planStep.agent,
          description: planStep.description,
          status: execStep?.status ?? planStep.status ?? liveStep?.status ?? 'pending',
          executionAvailability: planStep.executionAvailability,
          statusMessage:
            execStep?.agentResult?.summary ||
            execStep?.error ||
            liveStep?.statusMessage,
          durationMs: execStep?.durationMs ?? liveStep?.durationMs,
          warning: execStep?.agentResult?.warnings?.[0] ?? liveStep?.warning,
          error: execStep?.error ?? execStep?.agentResult?.error ?? liveStep?.error,
        };
      });

      const finalPhase: OrchestrationPhase =
        result.status === 'cancelled'
          ? 'cancelled'
          : result.status === 'timed_out'
          ? 'timed_out'
          : result.status === 'failed'
          ? 'failed'
          : 'completed';

      const totalDurationMs =
        typeof result.durationMs === 'number' ? result.durationMs : Date.now() - startedAt;

      const finalOrchestrationMeta: OrchestrationMessageMeta = {
        ...liveMeta,
        phase: finalPhase,
        stageLabel:
          result.status === 'partially_completed'
            ? 'Partially completed'
            : finalPhase === 'completed'
            ? 'Response synthesized'
            : this.mapStageToPhaseAndLabel(finalPhase).label,
        status: result.status,
        intent: result.intent?.intent ?? liveMeta.intent,
        executionMode: result.taskPlan?.executionMode ?? liveMeta.executionMode,
        requiresVisionCapture,
        retryUserText: userText,
        steps: finalSteps.length > 0 ? finalSteps : liveMeta.steps,
        events: [
          ...liveMeta.events,
          {
            stage: result.status,
            message: result.ok ? 'Final response ready.' : result.errors[0] || result.status,
            elapsedMs: totalDurationMs,
          },
        ].slice(-24),
        warnings: Array.from(
          new Set([...(result.warnings || []), ...(result.synthesis?.warnings || [])])
        ),
        sources: result.synthesis?.sources || [],
        modelsUsed: result.modelsUsed || [],
        durationMs: totalDurationMs,
        usedModel: result.synthesis?.usedModel,
        usedFallback: result.synthesis?.usedFallback,
      };

      let finalText =
        (result.finalResponse && result.finalResponse.trim()) ||
        (result.status === 'cancelled'
          ? '[Response generation stopped by operator]'
          : result.errors?.length
          ? `[Orchestration Error]: ${result.errors.join(' | ')}`
          : '[No output returned from orchestrator]');

      if (requiresVisionCapture) {
        finalText =
          'A fresh screen capture is required before NOVA can analyze your screen.\n\n' +
          'For privacy, NOVA never silently captures screenshots or guesses screen contents. ' +
          'Use **Capture Screen to Retry** below to grant permission, review the preview, and run the vision request cleanly.';
      }

      const finalSpoken = result.spokenSummary?.trim() || undefined;
      const msgStatus: Message['status'] =
        result.status === 'cancelled' || result.ok ? 'complete' : 'error';

      const metrics: ResponseMetrics = {
        requestStartMs: startedAt,
        totalDurationMs,
        ollamaRequestCount: result.modelsUsed?.length ?? 0,
      };

      // Persist into the EXACT originating conversation even if user switched tabs mid-flight
      ConversationManager.getInstance().replaceMessageInConversation(
        conversationId,
        assistantMsgId,
        (existing) => ({
          ...existing,
          content: finalText,
          spokenSummary: finalSpoken,
          metrics,
          orchestration: finalOrchestrationMeta,
          status: msgStatus,
        }),
        this.selectedModel
      );

      if (finalSpoken) {
        VoiceSummaryService.getInstance().setCachedSummary(
          assistantMsgId,
          finalText,
          finalSpoken
        );
      }

      // Only update live view state if the user is still viewing the originating conversation
      if (ConversationManager.getInstance().getCurrentConversationId() === conversationId) {
        const msgIdx = this.messages.findIndex((m) => m.id === assistantMsgId);
        if (msgIdx !== -1) {
          this.messages[msgIdx] = {
            ...this.messages[msgIdx],
            content: finalText,
            spokenSummary: finalSpoken,
            metrics,
            orchestration: finalOrchestrationMeta,
            status: msgStatus,
          };
        }
        this.setBackendStatus('CONNECTED');
        this.notify();

        const voice = VoiceService.getInstance();
        if (
          voice.getAutoSpokenResponses() &&
          finalSpoken &&
          !finalSpoken.startsWith('[') &&
          msgStatus === 'complete' &&
          !requiresVisionCapture
        ) {
          voice.speakText(finalSpoken).catch((err) => {
            console.warn('[ChatService] Orchestrated spoken feedback error:', err);
          });
        }
      }

      return 'handled';
    } catch (err: any) {
      if (entry.aborted) {
        return 'handled';
      }
      const errMsg = `[Orchestration Error]: ${err?.message || String(err)}`;
      const failedMeta: OrchestrationMessageMeta = {
        ...liveMeta,
        phase: 'failed',
        stageLabel: 'Orchestration error',
        status: 'failed',
        durationMs: Date.now() - startedAt,
        events: [
          ...liveMeta.events,
          { stage: 'failed', message: err?.message || String(err), elapsedMs: Date.now() - startedAt },
        ].slice(-24),
      };
      ConversationManager.getInstance().replaceMessageInConversation(
        conversationId,
        assistantMsgId,
        (existing) => ({
          ...existing,
          content: errMsg,
          orchestration: failedMeta,
          status: 'error',
        }),
        this.selectedModel
      );

      if (ConversationManager.getInstance().getCurrentConversationId() === conversationId) {
        const msgIdx = this.messages.findIndex((m) => m.id === assistantMsgId);
        if (msgIdx !== -1) {
          this.messages[msgIdx] = {
            ...this.messages[msgIdx],
            content: errMsg,
            orchestration: failedMeta,
            status: 'error',
          };
          this.notify();
        }
        this.setBackendStatus('ERROR', err?.message || String(err));
      }
      return 'handled';
    } finally {
      entry.unsubscribeProgress?.();
      this.activeOrchestrations.delete(requestId);
      if (ConversationManager.getInstance().getCurrentConversationId() === conversationId) {
        this.setState('idle');
      }
    }
  }

  private async continueLegacySendMessage(
    generationId: string,
    originConvId: string,
    userMessage: Message,
    initialAssistantMessage: Message,
    options?: { captureId?: string; previewDataUrl?: string }
  ): Promise<void> {
    const content = userMessage.content;
    const assistantMessageId = initialAssistantMessage.id;

    // Milestone 5.0, 5.1 & 5.2: Check for explicit desktop commands
    const command = DesktopCommandRouter.parse(content);
    if (command.isCommand) {
      if (command.intent === 'OPEN_APPLICATION' && command.targetApp) {
        return this.handleOpenApplicationCommand(
          command.targetApp,
          userMessage,
          initialAssistantMessage
        );
      }
      if (command.intent === 'CLOSE_APPLICATION' && command.targetApp) {
        return this.handleCloseApplicationCommand(
          command.targetApp,
          userMessage,
          initialAssistantMessage
        );
      }
      if (command.intent === 'MULTIPLE_TARGETS') {
        const text = command.targets && command.targets.length > 0
          ? `I identified multiple applications (${command.targets.join(' and ')}). For safety, I can manage one application at a time. Please tell me which one to open or close first.`
          : 'I identified multiple applications in that request. For safety, I can manage one application at a time. Please tell me which one to open or close first.';
        return this.handleDeterministicNotice(
          text,
          'Please specify one application at a time.',
          userMessage,
          initialAssistantMessage
        );
      }
      if (command.intent === 'BULK_OPERATION') {
        return this.handleDeterministicNotice(
          "I can't close all applications at once. That could interrupt unsaved work. Please specify one application.",
          "I can't close all applications at once. That could interrupt unsaved work. Please specify one application.",
          userMessage,
          initialAssistantMessage
        );
      }
      if (command.intent === 'VAGUE_TARGET') {
        const isOpen = /\b(open|launch|start|run)\b/i.test(content);
        const isClose = /\b(close|quit|exit|terminate|kill)\b/i.test(content);
        const questionText = isOpen
          ? 'Which application would you like me to open? Please specify the name.'
          : isClose
          ? 'Which application would you like me to close? Please specify the name.'
          : 'Which application would you like me to manage? Please specify the name.';
        return this.handleDeterministicNotice(
          questionText,
          questionText,
          userMessage,
          initialAssistantMessage
        );
      }
    }

    // Milestone 6: Check for explicit MCP integration commands (e.g. Gmail)
    const mcpIntent = McpCommandRouter.parse(content, this.lastRetrievedEmails);
    if (mcpIntent.isMcpIntent) {
      return this.handleMcpCommand(mcpIntent, userMessage, initialAssistantMessage);
    }

    // Phase 2: Check for Weather & Brave Web Search / Latest News
    const infoIntent = InfoCommandRouter.parse(content);
    if (infoIntent.isInfoIntent) {
      return this.handleInfoCommand(infoIntent, userMessage, initialAssistantMessage);
    }

    // Performance Instrumentation
    const requestStartMs = Date.now();
    let firstTokenMs: number | undefined;
    let spokenReadyMs: number | undefined;
    let piperDurationMs: number | undefined;
    let lastAccumulated = '';
    let receivedFirstChunk = false;

    // Track active generation scoped to originating conversation
    this.activeGeneration = {
      id: generationId,
      conversationId: originConvId,
      assistantMsgId: assistantMessageId,
      aborted: false,
      content: '',
    };

    // Milestone 4.3: Streaming Dual-Channel Parser with Parallel TTS Synthesis
    const parser = new StreamingChannelParser({
      onSpokenComplete: (cleanSpoken) => {
        spokenReadyMs = Date.now() - requestStartMs;
        console.log(`[AURA Dual-Channel] Spoken summary ready in ${spokenReadyMs}ms: "${cleanSpoken}"`);

        const mIdx = this.messages.findIndex((m) => m.id === assistantMessageId);
        if (mIdx !== -1) {
          this.messages[mIdx] = {
            ...this.messages[mIdx],
            spokenSummary: cleanSpoken,
          };
          this.notify();
        }

        // Cache pre-extracted spoken summary
        VoiceSummaryService.getInstance().setCachedSummary(
          assistantMessageId,
          '',
          cleanSpoken
        );

        // Parallel Piper speech synthesis!
        // Dispatch synthesis immediately while the written channel continues streaming
        const voice = VoiceService.getInstance();
        if (voice.getAutoSpokenResponses() && cleanSpoken && !cleanSpoken.startsWith('[')) {
          const synthStart = Date.now();
          console.log(`[AURA Dual-Channel] Dispatching parallel Piper TTS at +${spokenReadyMs}ms while written continues streaming`);
          voice
            .speakText(cleanSpoken)
            .then(() => {
              piperDurationMs = Date.now() - synthStart;
              console.log(
                `[AURA Dual-Channel] Spoken playback complete (synthesis + audio duration: ${piperDurationMs}ms)`
              );
            })
            .catch((err) => {
              console.warn('[AURA Dual-Channel] Parallel spoken playback error:', err);
            });
        }
      },
      onWrittenChunk: (writtenChunk) => {
        if (!receivedFirstChunk) {
          receivedFirstChunk = true;
          this.setState('responding');
        }

        const mIdx = this.messages.findIndex((m) => m.id === assistantMessageId);
        if (mIdx !== -1) {
          const currentContent = this.messages[mIdx].content || '';
          const newContent = currentContent + writtenChunk;
          this.messages[mIdx] = {
            ...this.messages[mIdx],
            content: newContent,
            status: 'streaming',
          };
          if (this.activeGeneration) {
            this.activeGeneration.content = newContent;
          }
          this.notify();
        }
      },
    });

    // 1. Thinking / Generating phase
    this.setState('thinking');
    this.setBackendStatus('GENERATING');

    try {
      // 2. Stream real response from Ollama
      const fullResponse = await this.adapter.sendMessage(
        this.messages.slice(0, -1),
        (accumulatedChunk) => {
          // Stale chunk check: discard if this generation is no longer active or was aborted
          if (
            !this.activeGeneration ||
            this.activeGeneration.id !== generationId ||
            this.activeGeneration.aborted
          ) {
            return;
          }

          if (!receivedFirstChunk) {
            receivedFirstChunk = true;
            this.setState('responding');
          }

          if (firstTokenMs === undefined) {
            firstTokenMs = Date.now() - requestStartMs;
            console.log(`[AURA Dual-Channel] First token arrived at ${firstTokenMs}ms`);
          }

          // Calculate delta handling both accumulated and delta chunk patterns
          let delta = '';
          if (accumulatedChunk.startsWith(lastAccumulated)) {
            delta = accumulatedChunk.slice(lastAccumulated.length);
            lastAccumulated = accumulatedChunk;
          } else {
            delta = accumulatedChunk;
            lastAccumulated += accumulatedChunk;
          }

          parser.ingestChunk(delta);
        },
        {
          requestId: generationId,
          model: this.selectedModel,
          systemPrompt: this.getEffectiveSystemPrompt(),
          captureId: options?.captureId,
        }
      );

      // Verify generation is still active and was not aborted during streaming
      if (
        !this.activeGeneration ||
        this.activeGeneration.id !== generationId ||
        this.activeGeneration.aborted
      ) {
        return;
      }

      // Finalize channel parsing
      const { spokenText, writtenText } = parser.finalize();

      let finalizedContent = writtenText;
      if (fullResponse && fullResponse !== writtenText) {
        if (fullResponse.includes('<AURA_WRITTEN>')) {
          const match = fullResponse.match(/<AURA_WRITTEN>([\s\S]*?)(?:<\/AURA_WRITTEN>|$)/i);
          if (match && match[1].trim()) {
            finalizedContent = match[1].trim();
          }
        } else if (!fullResponse.includes('<AURA_SPOKEN>')) {
          // Unstructured plain text response (e.g. from mock adapter or test mocks)
          finalizedContent = fullResponse;
        }
      }

      if (!finalizedContent) {
        finalizedContent = this.activeGeneration.content || '[No content returned from model]';
      }

      const totalDurationMs = Date.now() - requestStartMs;
      const metrics: ResponseMetrics = {
        requestStartMs,
        firstTokenMs,
        spokenReadyMs,
        piperDurationMs,
        totalDurationMs,
        ollamaRequestCount: 1, // Strict single-pass verification
      };

      const msgIdx = this.messages.findIndex((m) => m.id === assistantMessageId);
      const isViewingOrigin =
        ConversationManager.getInstance().getCurrentConversationId() === originConvId;
      const finalSpoken =
        spokenText || (msgIdx !== -1 ? this.messages[msgIdx].spokenSummary : undefined);

      ConversationManager.getInstance().replaceMessageInConversation(
        originConvId,
        assistantMessageId,
        (existing) => ({
          ...existing,
          content: finalizedContent,
          spokenSummary: finalSpoken ?? existing.spokenSummary,
          metrics,
          status: 'complete',
        }),
        this.selectedModel
      );

      if (finalSpoken) {
        VoiceSummaryService.getInstance().setCachedSummary(
          assistantMessageId,
          finalizedContent,
          finalSpoken
        );
      }

      if (isViewingOrigin && msgIdx !== -1) {
        this.messages[msgIdx] = {
          ...this.messages[msgIdx],
          content: finalizedContent,
          spokenSummary: finalSpoken,
          metrics,
          status: 'complete',
        };
        this.notify();
        ConversationManager.getInstance().updateConversationMessagesFor(
          originConvId,
          this.messages,
          this.selectedModel,
          userMessage.content
        );
      }
      if (isViewingOrigin) {
        this.setBackendStatus('CONNECTED');
      }
    } catch (err: any) {
      // If this generation was aborted, ignore the error and do NOT overwrite the message
      if (
        !this.activeGeneration ||
        this.activeGeneration.id !== generationId ||
        this.activeGeneration.aborted
      ) {
        return;
      }

      const isViewingOrigin =
        ConversationManager.getInstance().getCurrentConversationId() === originConvId;
      const msgIdx = this.messages.findIndex((m) => m.id === assistantMessageId);
      const isConnectionError =
        err?.message?.includes('Failed to connect') ||
        err?.message?.includes('fetch failed') ||
        err?.message?.includes('ECONNREFUSED');

      const friendlyError = isConnectionError
        ? `[Ollama Connection Error]: Unable to communicate with Ollama at 127.0.0.1:11434.\nEnsure the Ollama service is running on your system.`
        : `[Ollama Error]: ${err?.message || err}`;

      ConversationManager.getInstance().replaceMessageInConversation(
        originConvId,
        assistantMessageId,
        (existing) => ({
          ...existing,
          content: friendlyError,
          status: 'error',
        }),
        this.selectedModel
      );

      if (isViewingOrigin && msgIdx !== -1) {
        this.messages[msgIdx] = {
          ...this.messages[msgIdx],
          content: friendlyError,
          status: 'error',
        };
        this.notify();
      }

      if (isViewingOrigin) {
        this.setBackendStatus(isConnectionError ? 'DISCONNECTED' : 'ERROR', err?.message || String(err));
      }
    } finally {
      // Only clean up state if this specific generation is still the active one
      if (this.activeGeneration && this.activeGeneration.id === generationId) {
        this.activeGeneration = null;
        if (ConversationManager.getInstance().getCurrentConversationId() === originConvId) {
          this.setState('idle');
        }
      }
    }
  }

  /**
   * Milestone 5.0 & 5.2: Controlled Windows Application Launching
   * Executes deterministic application launch without invoking Ollama LLM.
   */
  private async handleOpenApplicationCommand(
    targetAppQuery: string,
    userMessage: Message,
    assistantMessage: Message
  ): Promise<void> {
    const startTime = Date.now();
    this.setState('thinking');
    this.setBackendStatus('CONNECTED');

    try {
      const desktopService = DesktopAppService.getInstance();
      const launchResult = await desktopService.launch({ query: targetAppQuery });

      let writtenContent = '';
      let spokenContent = '';

      switch (launchResult.status) {
        case 'LAUNCHED': {
          const appName = launchResult.displayName || targetAppQuery;
          writtenContent = `Opening ${appName}. Windows accepted the launch request.`;
          spokenContent = `Opening ${appName}.`;
          break;
        }

        case 'NOT_FOUND': {
          writtenContent = `I couldn't find that application among your installed applications.`;
          spokenContent = `I couldn't find that application among your installed applications.`;
          break;
        }

        case 'AMBIGUOUS': {
          const candidateList =
            launchResult.candidates && launchResult.candidates.length > 0
              ? launchResult.candidates.map((c) => `• ${c.displayName}`).join('\n')
              : '';
          writtenContent = `I found multiple matching applications for "${targetAppQuery}":\n\n${candidateList}\n\nPlease specify which one you would like to open.`;
          spokenContent = `I found multiple matching applications. Please specify which one you would like to open.`;
          break;
        }

        case 'FAILED':
        default: {
          const appName = launchResult.displayName || targetAppQuery;
          const errorMsg = launchResult.error || launchResult.message || 'Unknown error';
          writtenContent = `Unable to open ${appName}.\n\nWindows reported: ${errorMsg}`;
          spokenContent = `Unable to open ${appName}.`;
          break;
        }
      }

      const msgIdx = this.messages.findIndex((m) => m.id === assistantMessage.id);
      if (msgIdx !== -1) {
        this.messages[msgIdx] = {
          ...this.messages[msgIdx],
          content: writtenContent,
          spokenSummary: spokenContent,
          status: 'complete',
          metrics: {
            requestStartMs: startTime,
            totalDurationMs: Date.now() - startTime,
            ollamaRequestCount: 0, // Deterministic operation (0 LLM inference requests)
          },
        };

        // Cache spoken summary for speaker button replay
        VoiceSummaryService.getInstance().setCachedSummary(
          assistantMessage.id,
          writtenContent,
          spokenContent
        );

        this.notify();
        ConversationManager.getInstance().updateConversationMessages(
          this.messages,
          this.selectedModel,
          userMessage.content
        );

        // Optional Piper TTS speech when Auto-Spoken Responses is enabled
        const voice = VoiceService.getInstance();
        if (voice.getAutoSpokenResponses() && spokenContent) {
          voice.speakText(spokenContent).catch((err) => {
            console.warn('[ChatService] Spoken feedback error for application command:', err);
          });
        }
      }
    } finally {
      this.setState('idle');
    }
  }

  /**
   * Milestone 5.1 & 5.2: Graceful Application Closing
   * Executes deterministic graceful close via WM_CLOSE / CloseMainWindow without invoking Ollama LLM.
   */
  private async handleCloseApplicationCommand(
    targetAppQuery: string,
    userMessage: Message,
    assistantMessage: Message
  ): Promise<void> {
    const startTime = Date.now();
    this.setState('thinking');
    this.setBackendStatus('CONNECTED');

    try {
      const desktopService = DesktopAppService.getInstance();
      const closeResult = await desktopService.close({ query: targetAppQuery });

      let writtenContent = '';
      let spokenContent = '';

      switch (closeResult.status) {
        case 'CLOSED': {
          const appName = closeResult.displayName || targetAppQuery;
          writtenContent = `${appName} has closed.`;
          spokenContent = `${appName} has closed.`;
          break;
        }

        case 'CLOSE_REQUESTED': {
          const appName = closeResult.displayName || targetAppQuery;
          writtenContent = `I sent ${appName} a close request. It may still be waiting for you to save unsaved changes.`;
          spokenContent = `I sent ${appName} a close request.`;
          break;
        }

        case 'NOT_RUNNING': {
          const appName = closeResult.displayName || targetAppQuery;
          writtenContent = `${appName} isn't running right now.`;
          spokenContent = `${appName} isn't running right now.`;
          break;
        }

        case 'NOT_FOUND': {
          writtenContent = `I couldn't find that application among your installed applications.`;
          spokenContent = `I couldn't find that application among your installed applications.`;
          break;
        }

        case 'AMBIGUOUS': {
          const appName = closeResult.displayName || targetAppQuery;
          if (closeResult.candidates && closeResult.candidates.length > 0) {
            const candidateList = closeResult.candidates.map((c) => `• ${c.displayName}`).join('\n');
            writtenContent = `I found multiple ${appName} instances. Please select which one to close:\n\n${candidateList}`;
            spokenContent = `I found multiple ${appName} instances. Please select which one to close.`;
          } else {
            writtenContent = `I found multiple ${appName} instances. Please select which one to close.`;
            spokenContent = `I found multiple ${appName} instances. Please select which one to close.`;
          }
          break;
        }

        case 'UNSUPPORTED': {
          const appName = closeResult.displayName || targetAppQuery;
          writtenContent = closeResult.message || `I can't safely identify the running ${appName} process, so I haven't attempted to close it.`;
          spokenContent = closeResult.message || `I can't safely identify the running ${appName} process, so I haven't attempted to close it.`;
          break;
        }

        case 'FAILED':
        default: {
          const appName = closeResult.displayName || targetAppQuery;
          const errorMsg = closeResult.error || closeResult.message || 'Unknown error occurred.';
          writtenContent = `Unable to close ${appName}.\n\n${errorMsg}`;
          spokenContent = `Unable to close ${appName}.`;
          break;
        }
      }

      const msgIdx = this.messages.findIndex((m) => m.id === assistantMessage.id);
      if (msgIdx !== -1) {
        this.messages[msgIdx] = {
          ...this.messages[msgIdx],
          content: writtenContent,
          spokenSummary: spokenContent,
          status: 'complete',
          metrics: {
            requestStartMs: startTime,
            totalDurationMs: Date.now() - startTime,
            ollamaRequestCount: 0, // Zero LLM calls for deterministic computer operations
          },
        };

        // Cache spoken summary for speaker button replay
        VoiceSummaryService.getInstance().setCachedSummary(
          assistantMessage.id,
          writtenContent,
          spokenContent
        );

        this.notify();
        ConversationManager.getInstance().updateConversationMessages(
          this.messages,
          this.selectedModel,
          userMessage.content
        );

        // Optional Piper TTS speech when Auto-Spoken Responses is enabled
        const voice = VoiceService.getInstance();
        if (voice.getAutoSpokenResponses() && spokenContent) {
          voice.speakText(spokenContent).catch((err) => {
            console.warn('[ChatService] Spoken feedback error for close application command:', err);
          });
        }
      }
    } finally {
      this.setState('idle');
    }
  }

  /**
   * Milestone 5.2: Deterministic Notice Handler
   * Responds immediately to bulk-operation, multi-target, or vague requests with 0 LLM calls.
   */
  private async handleDeterministicNotice(
    writtenContent: string,
    spokenContent: string,
    userMessage: Message,
    assistantMessage: Message
  ): Promise<void> {
    const startTime = Date.now();
    this.setState('thinking');
    this.setBackendStatus('CONNECTED');

    try {
      const msgIdx = this.messages.findIndex((m) => m.id === assistantMessage.id);
      if (msgIdx !== -1) {
        this.messages[msgIdx] = {
          ...this.messages[msgIdx],
          content: writtenContent,
          spokenSummary: spokenContent,
          status: 'complete',
          metrics: {
            requestStartMs: startTime,
            totalDurationMs: Date.now() - startTime,
            ollamaRequestCount: 0, // Strict zero LLM inference requests
          },
        };

        VoiceSummaryService.getInstance().setCachedSummary(
          assistantMessage.id,
          writtenContent,
          spokenContent
        );

        this.notify();
        ConversationManager.getInstance().updateConversationMessages(
          this.messages,
          this.selectedModel,
          userMessage.content
        );

        const voice = VoiceService.getInstance();
        if (voice.getAutoSpokenResponses() && spokenContent) {
          voice.speakText(spokenContent).catch((err) => {
            console.warn('[ChatService] Spoken feedback error for deterministic notice:', err);
          });
        }
      }
    } finally {
      this.setState('idle');
    }
  }

  /**
   * Milestone 6: MCP Integration Tool Command Handler
   * Dispatches tool executions to the Electron main MCP Host with security checks & prompt-injection defense.
   */
  private async handleMcpCommand(
    intent: ParsedMcpIntent,
    userMessage: Message,
    assistantMessage: Message
  ): Promise<void> {
    const startTime = Date.now();
    this.setState('thinking');
    this.setBackendStatus('CONNECTED');

    try {
      if (typeof window !== 'undefined' && window.electronAPI?.mcpExecuteTool) {
        let res = await window.electronAPI.mcpExecuteTool({
          serverId: intent.serverId || 'gmail',
          toolName: intent.toolName || '',
          parameters: intent.parameters || {},
          approvalToken: intent.parameters?.approvalToken,
        });

        // Check if intent requested automatic summarization of a specific email index
        if (
          res.success &&
          res.data?.threads &&
          typeof intent.parameters?.autoSummarizeIndex === 'number'
        ) {
          const target = res.data.threads[intent.parameters.autoSummarizeIndex];
          if (target?.id) {
            const summaryRes = await window.electronAPI.mcpExecuteTool({
              serverId: intent.serverId || 'gmail',
              toolName: 'get_thread',
              parameters: { threadId: target.id },
            });
            if (summaryRes.success) {
              res = summaryRes;
            }
          }
        }

        // Cache retrieved threads for subsequent conversational follow-up queries
        if (res.success && res.data?.threads && Array.isArray(res.data.threads)) {
          this.lastRetrievedEmails = res.data.threads;
        }

        let written = '';
        let spoken = '';

        if (!res.success) {
          if (res.requiresConfirmation) {
            this.pendingApprovalToken = res.approvalToken || null;
            this.pendingDraftPayload = res.previewData || intent.parameters || null;
            written = `${res.confirmationPrompt || 'Sir, I have prepared this email draft.'}\n\n**Draft Details:**\n• **To:** ${intent.parameters?.to || ''}\n• **Subject:** ${intent.parameters?.subject || ''}\n• **Body Preview:**\n${intent.parameters?.body || ''}\n\n*Reply **"Yes, confirm"** to save to Gmail, or **"Cancel"** to abort.*`;
            spoken = 'Sir, I have prepared the draft. Please confirm to save it in Gmail.';
          } else {
            written = res.error || 'MCP tool execution failed.';
            spoken = 'Unable to complete the requested operation with Gmail.';
          }
        } else {
          // Defensively strip any internal XML envelopes from user-facing text
          written = (res.content || 'Operation completed successfully.')
            .replace(/<\/?UNTRUSTED_EXTERNAL_CONTENT[^>]*>/gi, '')
            .replace(/<\/?USER_CONTEXT[^>]*>/gi, '')
            .trim();

          if (res.toolName === 'create_draft') {
            spoken = 'Draft created in Gmail. Please review it on your screen.';
          } else if (res.toolName === 'get_thread') {
            const subj = res.data?.subject || 'selected email';
            spoken = `Sir, here is the summary of the email regarding ${subj}.`;
          } else if (res.toolName === 'search_threads') {
            if (res.data?.totalUnreadMessages) {
              spoken = `Sir, you have ${res.data.totalUnreadMessages.toLocaleString()} unread emails in your primary inbox.`;
            } else {
              spoken = 'Email information retrieved. You can review the details on your screen.';
            }
          } else {
            spoken = 'Operation completed successfully.';
          }
        }

        const msgIdx = this.messages.findIndex((m) => m.id === assistantMessage.id);
        if (msgIdx !== -1) {
          this.messages[msgIdx] = {
            ...this.messages[msgIdx],
            content: written,
            spokenSummary: spoken,
            status: 'complete',
            metrics: {
              requestStartMs: startTime,
              totalDurationMs: Date.now() - startTime,
              ollamaRequestCount: 0,
            },
          };

          VoiceSummaryService.getInstance().setCachedSummary(
            assistantMessage.id,
            written,
            spoken
          );

          this.notify();
          ConversationManager.getInstance().updateConversationMessages(
            this.messages,
            this.selectedModel,
            userMessage.content
          );

          const voice = VoiceService.getInstance();
          if (voice.getAutoSpokenResponses() && spoken) {
            voice.speakText(spoken).catch(() => {});
          }
        }
      } else {
        const msgIdx = this.messages.findIndex((m) => m.id === assistantMessage.id);
        if (msgIdx !== -1) {
          this.messages[msgIdx] = {
            ...this.messages[msgIdx],
            content: `[MCP Integration]: Executing ${intent.toolName} on server ${intent.serverId}.`,
            status: 'complete',
          };
          this.notify();
        }
      }
    } finally {
      this.setState('idle');
    }
  }

  /**
   * Phase 2: Weather & Brave Web Search Command Handler
   */
  private async handleInfoCommand(
    intent: ParsedInfoIntent,
    userMessage: Message,
    assistantMessage: Message
  ): Promise<void> {
    const startTime = Date.now();
    this.setState('thinking');
    this.setBackendStatus('CONNECTED');

    try {
      let written = '';
      let spoken = '';

      if (intent.type === 'weather') {
        if (typeof window !== 'undefined' && window.electronAPI?.weatherGetCurrent) {
          const res = await window.electronAPI.weatherGetCurrent(intent.location);
          if (res.success) {
            written = res.formattedReport || `Weather retrieved for ${res.locationName}.`;
            spoken = res.spokenSummary || `Current temperature in ${res.locationName} is ${res.current?.temperature}°C.`;
          } else {
            written = `⚠️ Unable to retrieve weather: ${res.error || 'Unknown error'}`;
            spoken = 'I was unable to retrieve the weather information for that location.';
          }
        } else {
          written = `Weather report for ${intent.location || 'your area'}: Currently clear and 24°C.`;
          spoken = 'Weather retrieved.';
        }
      } else if (intent.type === 'web_search') {
        if (typeof window !== 'undefined' && window.electronAPI?.searchWeb) {
          const res = await window.electronAPI.searchWeb(intent.query || '', intent.freshness);
          if (res.success) {
            written = res.formattedReport || res.text || 'Search completed.';
            spoken = res.spokenSummary || `Sir, I found relevant results for ${intent.query}.`;
          } else {
            written = res.error || 'Live search failed.';
            spoken = 'Sir, I was unable to retrieve live search results at this moment. Please check your Gemini or Groq API credentials in Settings.';
          }
        } else {
          written = `Live search results for "${intent.query}": Search completed.`;
          spoken = 'Search results ready.';
        }
      }

      const msgIdx = this.messages.findIndex((m) => m.id === assistantMessage.id);
      if (msgIdx !== -1) {
        this.messages[msgIdx] = {
          ...this.messages[msgIdx],
          content: written,
          spokenSummary: spoken,
          status: 'complete',
          metrics: {
            requestStartMs: startTime,
            totalDurationMs: Date.now() - startTime,
            ollamaRequestCount: 0,
          },
        };

        VoiceSummaryService.getInstance().setCachedSummary(
          assistantMessage.id,
          written,
          spoken
        );

        this.notify();
        ConversationManager.getInstance().updateConversationMessages(
          this.messages,
          this.selectedModel,
          userMessage.content
        );

        const voice = VoiceService.getInstance();
        if (voice.getAutoSpokenResponses() && spoken) {
          voice.speakText(spoken).catch(() => {});
        }
      }
    } finally {
      this.setState('idle');
    }
  }

  public clearHistory(): void {
    this.messages = [
      {
        id: `msg-welcome-${Date.now()}`,
        role: 'assistant',
        content: `NOVA conversation context cleared.\nConnected to local model: ${this.selectedModel}.\nHow may I help you?`,
        timestamp: Date.now(),
        status: 'complete',
      },
    ];
    this.notify();
  }
}

// Global Singleton for the application
export const defaultChatService = new ChatService();

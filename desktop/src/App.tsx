import React, { useState, useEffect, useMemo } from 'react';
import type { WindowMode } from './types/window';
import { FloatingWidget } from './components/widget/FloatingWidget';
import { CompactAssistant } from './components/compact/CompactAssistant';
import { FullscreenAssistant } from './components/fullscreen/FullscreenAssistant';
import { OnboardingWizard } from './components/onboarding/OnboardingWizard';
import type { OrbExtendedState } from './components/orb/NovaOrb3D';
import { defaultChatService } from './services/chat/chatService';
import { PersonalContextService } from './services/personal/personalContextService';
import type { OnboardingStateSnapshot } from './types/onboarding';
import { Message, AssistantState } from './services/chat/types';
import type { OllamaStatus, OllamaModel } from './services/ollama/types';

export const App: React.FC = () => {
  const [mode, setMode] = useState<WindowMode>('widget');
  const [onboardingState, setOnboardingState] = useState<OnboardingStateSnapshot | null>(null);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(false);
  const [isReopenedOnboarding, setIsReopenedOnboarding] = useState<boolean>(false);
  const [messages, setMessages] = useState<Message[]>(defaultChatService.getMessages());
  const [assistantState, setAssistantState] = useState<AssistantState>(defaultChatService.getState());
  const [backendStatus, setBackendStatus] = useState<OllamaStatus>(defaultChatService.getBackendStatus());
  const [selectedModel, setSelectedModel] = useState<string>(defaultChatService.getSelectedModel());
  const [availableModels, setAvailableModels] = useState<OllamaModel[]>(defaultChatService.getAvailableModels());
  const [ollamaVersion, setOllamaVersion] = useState<string>(defaultChatService.getOllamaVersion());
  const isElectron = Boolean(window.electronAPI);

  // Sync with Electron window manager & first-launch onboarding state
  useEffect(() => {
    if (window.electronAPI) {
      PersonalContextService.getInstance().hydrateFromMainProcess().catch(() => {});

      window.electronAPI.onboardingGetState?.().then((snap) => {
        if (snap) {
          setOnboardingState(snap);
          if (snap.needsOnboarding) {
            setShowOnboarding(true);
            setIsReopenedOnboarding(false);
            window.electronAPI?.setWindowMode('fullscreen').catch(() => {});
          }
        }
      }).catch(() => {});

      // Get initial mode
      window.electronAPI.getWindowMode().then((initialMode) => {
        if (initialMode) setMode(initialMode);
      }).catch((err) => {
        console.error('Failed to get initial window mode:', err);
      });

      // Listen for mode changes from main process
      const unsubscribeMode = window.electronAPI.onModeChanged((newMode) => {
        setMode(newMode);
      });

      // Listen for global shortcut
      const unsubscribeShortcut = window.electronAPI.onShortcutTriggered(() => {
        // Main process toggles mode and notifies via onModeChanged
      });

      return () => {
        unsubscribeMode();
        unsubscribeShortcut();
      };
    }
  }, []);

  // Sync with ChatService
  useEffect(() => {
    const unsubMessages = defaultChatService.subscribe(() => {
      setMessages(defaultChatService.getMessages());
      setAvailableModels(defaultChatService.getAvailableModels());
    });

    const unsubState = defaultChatService.subscribeState((newState) => {
      setAssistantState(newState);
    });

    const unsubStatus = defaultChatService.subscribeStatus((newStatus, info) => {
      setBackendStatus(newStatus);
      setSelectedModel(info.model);
      setOllamaVersion(info.version);
      setAvailableModels(defaultChatService.getAvailableModels());
    });

    return () => {
      unsubMessages();
      unsubState();
      unsubStatus();
    };
  }, []);

  // Global keydown handler (Escape to collapse, except when typing)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const target = e.target as HTMLElement | null;
        if (target) {
          const isTextInput =
            target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable ||
            target.getAttribute('contenteditable') === 'true';

          if (isTextInput) {
            // Do not collapse the window if user is focused on an input/textarea/contenteditable
            return;
          }
        }

        if (mode === 'fullscreen') {
          handleSetMode('compact');
        } else if (mode === 'compact') {
          handleSetMode('widget');
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode]);

  const handleSetMode = async (newMode: WindowMode) => {
    if (window.electronAPI) {
      try {
        await window.electronAPI.setWindowMode(newMode);
        setMode(newMode);
      } catch (err) {
        console.error(`Failed to transition window to ${newMode}:`, err);
      }
    } else {
      setMode(newMode);
    }
  };

  const handleSendMessage = (
    text: string,
    options?: { captureId?: string; previewDataUrl?: string }
  ) => {
    defaultChatService.sendMessage(text, options);
  };

  const handleStopGeneration = () => {
    defaultChatService.abortCurrentGeneration();
  };

  const handleSelectModel = (modelName: string) => {
    defaultChatService.setSelectedModel(modelName);
  };

  const handleRefreshModels = async () => {
    await defaultChatService.refreshModels();
  };

  const handleRefreshConnection = async () => {
    await defaultChatService.initializeConnection();
  };

  const handleMinimize = () => {
    handleSetMode('widget');
  };

  const handleExpandFullscreen = () => {
    handleSetMode('fullscreen');
  };

  const handleCollapseCompact = () => {
    handleSetMode('compact');
  };

  const handleClose = async () => {
    if (window.electronAPI) {
      try {
        await window.electronAPI.closeWindow();
        setMode('widget');
      } catch (err) {
        console.error('Failed to close window:', err);
      }
    } else {
      handleSetMode('widget');
    }
  };

  const orbState: OrbExtendedState = useMemo(() => {
    if (assistantState === 'listening') return 'listening';
    if (assistantState === 'transcribing') return 'transcribing';
    if (assistantState === 'speaking') return 'speaking';
    if (assistantState === 'summarizing') return 'summarizing';

    const lastMsg = messages[messages.length - 1];
    if (lastMsg?.role === 'assistant') {
      if (lastMsg.status === 'error' && assistantState === 'idle') {
        return 'error';
      }
      if (lastMsg.orchestration && lastMsg.status === 'sending') {
        const runningStep = lastMsg.orchestration.steps?.find((s) => s.status === 'running');
        if (runningStep?.agent === 'vision') return 'vision';
        if (runningStep?.agent === 'research') return 'research';
        if (runningStep?.agent === 'desktop_context') return 'executing';
        if (lastMsg.orchestration.phase === 'planning') return 'planning';
        if (lastMsg.orchestration.phase === 'synthesizing') return 'synthesizing';
        if (lastMsg.orchestration.phase === 'executing') return 'executing';
      }
    }

    if (assistantState === 'thinking' || assistantState === 'responding') {
      return assistantState;
    }

    if (backendStatus === 'ERROR' || backendStatus === 'DISCONNECTED') {
      return 'offline';
    }

    return assistantState;
  }, [assistantState, backendStatus, messages]);

  return (
    <div className={`app-root mode-${mode}`}>
      {/* Browser dev-only preview mode-switcher when NOT inside Electron */}
      {!isElectron && (
        <div style={{
          position: 'fixed',
          top: 10,
          right: 10,
          zIndex: 9999,
          background: 'rgba(5,8,17,0.9)',
          border: '1px solid #00f0ff',
          borderRadius: 8,
          padding: '4px 8px',
          display: 'flex',
          gap: 6,
          fontSize: 11
        }}>
          <span style={{ color: '#00f0ff', alignSelf: 'center' }}>[NOVA Browser Preview]:</span>
          <button style={{ color: mode === 'widget' ? '#00f0ff' : '#94a3b8' }} onClick={() => setMode('widget')}>Widget</button>
          <button style={{ color: mode === 'compact' ? '#00f0ff' : '#94a3b8' }} onClick={() => setMode('compact')}>Compact</button>
          <button style={{ color: mode === 'fullscreen' ? '#00f0ff' : '#94a3b8' }} onClick={() => setMode('fullscreen')}>Fullscreen</button>
        </div>
      )}

      {showOnboarding ? (
        <OnboardingWizard
          initialState={onboardingState}
          isReopened={isReopenedOnboarding}
          onCancelReopen={() => {
            setShowOnboarding(false);
            setIsReopenedOnboarding(false);
          }}
          onComplete={({ snapshot }) => {
            setOnboardingState(snapshot);
            PersonalContextService.getInstance().saveProfile(snapshot.profile);
            setShowOnboarding(false);
            setIsReopenedOnboarding(false);
            handleSetMode('fullscreen');
            defaultChatService.initializeConnection();
            defaultChatService.refreshModels();
          }}
        />
      ) : (
        <>
          {mode === 'widget' && (
            <FloatingWidget
              state={orbState}
              assistantState={assistantState}
              backendStatus={backendStatus}
              selectedModel={selectedModel}
              onSendMessage={handleSendMessage}
              onStopGeneration={handleStopGeneration}
              onExpand={() => handleSetMode('compact')}
              onExpandFullscreen={() => handleSetMode('fullscreen')}
            />
          )}

          {mode === 'compact' && (
            <CompactAssistant
              messages={messages}
              state={assistantState}
              orbState={orbState}
              backendStatus={backendStatus}
              selectedModel={selectedModel}
              onSendMessage={handleSendMessage}
              onStopGeneration={handleStopGeneration}
              onMinimize={handleMinimize}
              onExpandFullscreen={handleExpandFullscreen}
              onClose={handleClose}
            />
          )}

          {mode === 'fullscreen' && (
            <FullscreenAssistant
              messages={messages}
              state={assistantState}
              orbState={orbState}
              backendStatus={backendStatus}
              selectedModel={selectedModel}
              availableModels={availableModels}
              ollamaVersion={ollamaVersion}
              onSendMessage={handleSendMessage}
              onStopGeneration={handleStopGeneration}
              onSelectModel={handleSelectModel}
              onRefreshModels={handleRefreshModels}
              onRefreshConnection={handleRefreshConnection}
              onCollapseCompact={handleCollapseCompact}
              onCollapseWidget={handleMinimize}
              onClose={handleClose}
              onReopenOnboarding={() => {
                window.electronAPI?.onboardingGetState?.().then((snap) => {
                  if (snap) setOnboardingState(snap);
                }).catch(() => {});
                setIsReopenedOnboarding(true);
                setShowOnboarding(true);
              }}
            />
          )}
        </>
      )}
    </div>
  );
};

export default App;

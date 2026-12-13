import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ChatService } from '../src/services/chat/chatService';
import { DesktopAppService } from '../src/services/desktop/desktopAppService';
import type { ChatAdapter, Message } from '../src/services/chat/types';
import type { DiscoveredApplication } from '../src/types/desktop';

describe('Application Launch Integration with Chat & Voice (Milestone 5.0)', () => {
  let mockAdapter: ChatAdapter;
  let chatService: ChatService;

  const mockDiscoveredApps: DiscoveredApplication[] = [
    {
      id: 'app_spotify',
      displayName: 'Spotify',
      normalizedName: 'spotify',
      shortcutPath: 'C:\\Users\\Mock\\Start Menu\\Programs\\Spotify.lnk',
      extension: '.lnk',
      locationType: 'user_start_menu',
      aliases: ['spotify', 'spotify music'],
      discoveredAt: Date.now(),
    },
    {
      id: 'app_visual_studio_code',
      displayName: 'Visual Studio Code',
      normalizedName: 'visual studio code',
      shortcutPath: 'C:\\Users\\Mock\\Start Menu\\Programs\\Visual Studio Code.lnk',
      extension: '.lnk',
      locationType: 'user_start_menu',
      aliases: ['vscode', 'vs code', 'visual studio code', 'code'],
      discoveredAt: Date.now(),
    },
    {
      id: 'app_calculator',
      displayName: 'Calculator',
      normalizedName: 'calculator',
      shortcutPath: 'C:\\Users\\Mock\\Start Menu\\Programs\\Calculator.lnk',
      extension: '.lnk',
      locationType: 'user_start_menu',
      aliases: ['calc', 'calculator'],
      discoveredAt: Date.now(),
    },
  ];

  beforeEach(() => {
    vi.restoreAllMocks();

    mockAdapter = {
      name: 'Mock LLM Adapter',
      isMock: true,
      description: 'Mock adapter to verify LLM is not called on desktop actions',
      sendMessage: vi.fn().mockResolvedValue('Mock LLM response'),
    };

    chatService = new ChatService(mockAdapter);

    // Set up mock apps in DesktopAppService
    DesktopAppService.getInstance().setCachedApplications(mockDiscoveredApps);
  });

  it('executes explicit application launch with 0 Ollama LLM requests', async () => {
    const launchSpy = vi.spyOn(DesktopAppService.getInstance(), 'launch').mockResolvedValue({
      operationId: 'op_test_1',
      appId: 'app_spotify',
      displayName: 'Spotify',
      requestedQuery: 'Spotify',
      requestedTime: Date.now(),
      status: 'LAUNCHED',
      message: 'Windows accepted launch request for Spotify.',
    });

    await chatService.sendMessage('Open Spotify.');

    const messages = chatService.getMessages();
    const lastMsg = messages[messages.length - 1];

    expect(lastMsg.role).toBe('assistant');
    expect(lastMsg.status).toBe('complete');
    expect(lastMsg.content).toContain('Opening Spotify.');
    expect(lastMsg.content).toContain('Windows accepted the launch request');
    expect(lastMsg.spokenSummary).toBe('Opening Spotify.');
    expect(lastMsg.metrics?.ollamaRequestCount).toBe(0); // Zero LLM inference requests!

    // Verify Ollama was NOT invoked
    expect(mockAdapter.sendMessage).not.toHaveBeenCalled();
    expect(launchSpy).toHaveBeenCalledWith({ query: 'Spotify' });
  });

  it('handles missing application gracefully with 0 Ollama calls', async () => {
    await chatService.sendMessage('Launch NonExistentGameStudioApp');

    const messages = chatService.getMessages();
    const lastMsg = messages[messages.length - 1];

    expect(lastMsg.role).toBe('assistant');
    expect(lastMsg.content).toContain("I couldn't find that application among your installed applications.");
    expect(lastMsg.spokenSummary).toContain("I couldn't find that application");
    expect(lastMsg.metrics?.ollamaRequestCount).toBe(0);

    // Verify Ollama was NOT called
    expect(mockAdapter.sendMessage).not.toHaveBeenCalled();
  });

  it('routes normal conversational questions to Ollama LLM without triggering launch', async () => {
    const launchSpy = vi.spyOn(DesktopAppService.getInstance(), 'launch');

    await chatService.sendMessage('What is Spotify and how does streaming work?');

    // Verify launch was NOT triggered
    expect(launchSpy).not.toHaveBeenCalled();

    // Verify Ollama LLM WAS called
    expect(mockAdapter.sendMessage).toHaveBeenCalled();
  });

  it('routes explanatory questions about applications to Ollama LLM', async () => {
    const launchSpy = vi.spyOn(DesktopAppService.getInstance(), 'launch');

    await chatService.sendMessage('How do I open Visual Studio Code from the command line?');

    expect(launchSpy).not.toHaveBeenCalled();
    expect(mockAdapter.sendMessage).toHaveBeenCalled();
  });

  it('executes explicit application close with 0 Ollama LLM requests', async () => {
    const closeSpy = vi.spyOn(DesktopAppService.getInstance(), 'close').mockResolvedValue({
      operationId: 'op_close_test_1',
      appId: 'app_spotify',
      displayName: 'Spotify',
      requestedQuery: 'Spotify',
      requestedTime: Date.now(),
      status: 'CLOSED',
      message: 'Spotify closed successfully.',
    });

    await chatService.sendMessage('Close Spotify.');

    const messages = chatService.getMessages();
    const lastMsg = messages[messages.length - 1];

    expect(lastMsg.role).toBe('assistant');
    expect(lastMsg.status).toBe('complete');
    expect(lastMsg.content).toContain('Spotify has closed.');
    expect(lastMsg.spokenSummary).toBe('Spotify has closed.');
    expect(lastMsg.metrics?.ollamaRequestCount).toBe(0); // Zero LLM calls!

    // Verify Ollama was NOT invoked
    expect(mockAdapter.sendMessage).not.toHaveBeenCalled();
    expect(closeSpy).toHaveBeenCalledWith({ query: 'Spotify' });
  });

  it('handles CLOSE_REQUESTED status when user has unsaved work', async () => {
    vi.spyOn(DesktopAppService.getInstance(), 'close').mockResolvedValue({
      operationId: 'op_close_test_2',
      appId: 'app_notepad',
      displayName: 'Notepad',
      requestedQuery: 'Notepad',
      requestedTime: Date.now(),
      status: 'CLOSE_REQUESTED',
      message: 'Close request delivered to Notepad. If you have unsaved changes, please save them.',
    });

    await chatService.sendMessage('Please close Notepad');

    const messages = chatService.getMessages();
    const lastMsg = messages[messages.length - 1];

    expect(lastMsg.role).toBe('assistant');
    expect(lastMsg.content).toContain('I sent Notepad a close request.');
    expect(lastMsg.content).toContain('unsaved changes');
    expect(lastMsg.spokenSummary).toBe('I sent Notepad a close request.');
    expect(lastMsg.metrics?.ollamaRequestCount).toBe(0);

    expect(mockAdapter.sendMessage).not.toHaveBeenCalled();
  });

  describe('Milestone 5.2 Deterministic Safety Rejections & 0 LLM Calls', () => {
    it('safely rejects multiple targets with 0 LLM requests', async () => {
      await chatService.sendMessage('Close OpenCode and Antigravity');

      const messages = chatService.getMessages();
      const lastMsg = messages[messages.length - 1];

      expect(lastMsg.role).toBe('assistant');
      expect(lastMsg.content).toContain('identified multiple applications');
      expect(lastMsg.content).toContain('one application at a time');
      expect(lastMsg.metrics?.ollamaRequestCount).toBe(0);
      expect(mockAdapter.sendMessage).not.toHaveBeenCalled();
    });

    it('safely rejects bulk closing requests with 0 LLM requests', async () => {
      await chatService.sendMessage('Close all apps');

      const messages = chatService.getMessages();
      const lastMsg = messages[messages.length - 1];

      expect(lastMsg.role).toBe('assistant');
      expect(lastMsg.content).toContain("can't close all applications at once");
      expect(lastMsg.content).toContain('unsaved work');
      expect(lastMsg.metrics?.ollamaRequestCount).toBe(0);
      expect(mockAdapter.sendMessage).not.toHaveBeenCalled();
    });

    it('requests clarification on vague targets with 0 LLM requests', async () => {
      await chatService.sendMessage('Close both');

      const messages = chatService.getMessages();
      const lastMsg = messages[messages.length - 1];

      expect(lastMsg.role).toBe('assistant');
      expect(lastMsg.content).toContain('Which application would you like me to close?');
      expect(lastMsg.metrics?.ollamaRequestCount).toBe(0);
      expect(mockAdapter.sendMessage).not.toHaveBeenCalled();
    });

    it('requests clarification on vague open directives with 0 LLM requests', async () => {
      await chatService.sendMessage('Open it');

      const messages = chatService.getMessages();
      const lastMsg = messages[messages.length - 1];

      expect(lastMsg.role).toBe('assistant');
      expect(lastMsg.content).toContain('Which application would you like me to open?');
      expect(lastMsg.metrics?.ollamaRequestCount).toBe(0);
      expect(mockAdapter.sendMessage).not.toHaveBeenCalled();
    });
  });
});

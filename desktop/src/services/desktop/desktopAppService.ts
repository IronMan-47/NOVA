import type { DiscoveredApplication, AppLaunchResult, AppCloseResult, AppCandidate } from '../../types/desktop';
import { normalizeAppName } from './applicationAliases';

export class DesktopAppService {
  private static instance: DesktopAppService | null = null;
  private cachedApps: DiscoveredApplication[] = [];
  private isLoaded = false;

  private constructor() {
    this.init();
  }

  public static getInstance(): DesktopAppService {
    if (!DesktopAppService.instance) {
      DesktopAppService.instance = new DesktopAppService();
    }
    return DesktopAppService.instance;
  }

  public async init(): Promise<DiscoveredApplication[]> {
    if (typeof window !== 'undefined' && window.electronAPI?.desktopGetApplications) {
      try {
        this.cachedApps = await window.electronAPI.desktopGetApplications();
        this.isLoaded = true;
      } catch (err) {
        console.warn('[DesktopAppService] Failed to load discovered applications:', err);
      }
    }
    return this.cachedApps;
  }

  public async getApplications(forceRefresh = false): Promise<DiscoveredApplication[]> {
    if (!this.isLoaded || forceRefresh) {
      if (typeof window !== 'undefined' && window.electronAPI?.desktopRefreshApplications) {
        try {
          this.cachedApps = await window.electronAPI.desktopRefreshApplications();
          this.isLoaded = true;
        } catch (err) {
          console.warn('[DesktopAppService] Failed to refresh applications:', err);
        }
      }
    }
    return [...this.cachedApps];
  }

  public getCachedApplications(): DiscoveredApplication[] {
    return [...this.cachedApps];
  }

  /**
   * Sets cached applications directly (useful for tests or mock environments).
   */
  public setCachedApplications(apps: DiscoveredApplication[]): void {
    this.cachedApps = [...apps];
    this.isLoaded = true;
  }

  /**
   * Dispatches launch request through secure Electron IPC.
   */
  public async launch(target: { appId?: string; query?: string }): Promise<AppLaunchResult> {
    if (typeof window !== 'undefined' && window.electronAPI?.desktopLaunchApplication) {
      return await window.electronAPI.desktopLaunchApplication(target);
    }

    // Headless / Test fallback
    const query = target.query || target.appId || '';
    const match = this.cachedApps.find(
      (a) =>
        a.id === target.appId ||
        a.normalizedName === normalizeAppName(query) ||
        a.aliases.includes(normalizeAppName(query))
    );

    if (match) {
      return {
        operationId: `mock_op_${Date.now()}`,
        appId: match.id,
        displayName: match.displayName,
        requestedQuery: query,
        requestedTime: Date.now(),
        status: 'LAUNCHED',
        message: `[MOCK] Windows accepted launch request for ${match.displayName}.`,
      };
    }

    return {
      operationId: `mock_op_${Date.now()}`,
      requestedQuery: query,
      requestedTime: Date.now(),
      status: 'NOT_FOUND',
      message: `[MOCK] Application "${query}" not found in discovered application registry.`,
    };
  }

  /**
   * Dispatches graceful close request through secure Electron IPC.
   */
  public async close(target: { appId?: string; query?: string }): Promise<AppCloseResult> {
    if (typeof window !== 'undefined' && window.electronAPI?.desktopCloseApplication) {
      return await window.electronAPI.desktopCloseApplication(target);
    }

    // Headless / Test fallback
    const query = target.query || target.appId || '';
    const match = this.cachedApps.find(
      (a) =>
        a.id === target.appId ||
        a.normalizedName === normalizeAppName(query) ||
        a.aliases.includes(normalizeAppName(query))
    );

    if (match) {
      return {
        operationId: `mock_close_${Date.now()}`,
        appId: match.id,
        displayName: match.displayName,
        requestedQuery: query,
        requestedTime: Date.now(),
        status: 'CLOSED',
        message: `[MOCK] ${match.displayName} closed successfully.`,
      };
    }

    return {
      operationId: `mock_close_${Date.now()}`,
      requestedQuery: query,
      requestedTime: Date.now(),
      status: 'NOT_FOUND',
      message: `[MOCK] Application "${query}" not found in discovered application registry.`,
    };
  }

  /**
   * Checks whether an application is currently running.
   */
  public async checkRunning(target: { appId?: string; query?: string }): Promise<{
    isRunning: boolean;
    runningCount: number;
    instances: Array<{ pid: number; title?: string }>;
  }> {
    if (typeof window !== 'undefined' && window.electronAPI?.desktopCheckRunning) {
      return await window.electronAPI.desktopCheckRunning(target);
    }

    return {
      isRunning: false,
      runningCount: 0,
      instances: [],
    };
  }
}

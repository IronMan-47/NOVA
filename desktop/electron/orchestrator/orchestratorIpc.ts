import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import type { MasterOrchestrator } from './MasterOrchestrator';
import type { SettingsStore } from '../settingsStore';
import {
  validateOrchestratorCancelParams,
  validateOrchestratorRunParams,
  validateOrchestratorSetEnabledParams,
} from '../validation';
import type { OrchestratorResult, OrchestratorStatusSnapshot } from '../../src/types/orchestrator';

export interface OrchestratorIpcDeps {
  ipcMain: Pick<IpcMain, 'handle'>;
  getMainWindow: () => BrowserWindow | null;
  getOrchestrator: () => MasterOrchestrator | null;
  settingsStore?: Pick<SettingsStore, 'get' | 'set'> | null;
}

/**
 * Verifies that an IPC invoke event originated from AURA's trusted main BrowserWindow.
 */
export function isAuthorizedOrchestratorSender(
  event: Pick<IpcMainInvokeEvent, 'sender'> | null | undefined,
  mainWindow: BrowserWindow | null
): boolean {
  if (!event?.sender || !mainWindow || mainWindow.isDestroyed()) {
    return false;
  }
  const winContents = mainWindow.webContents;
  if (!winContents || winContents.isDestroyed()) {
    return false;
  }
  return event.sender.id === winContents.id;
}

/**
 * Registers narrowly scoped, validated IPC handlers for the M3.1 MasterOrchestrator.
 */
export function registerOrchestratorIpcHandlers(deps: OrchestratorIpcDeps): void {
  const { ipcMain, getMainWindow, getOrchestrator, settingsStore } = deps;

  const assertAuthorized = (event: IpcMainInvokeEvent) => {
    if (!isAuthorizedOrchestratorSender(event, getMainWindow())) {
      throw new Error('Unauthorized IPC sender for orchestrator operation.');
    }
  };

  const makeDefaultStatus = (enabled: boolean): OrchestratorStatusSnapshot => ({
    enabled,
    activeRequestId: null,
    activeRequestIds: [],
    scheduler: {
      activeTask: null,
      queuedCount: 0,
      queuedTaskIds: [],
      completedCount: 0,
      cancelledCount: 0,
      failedCount: 0,
      timedOutCount: 0,
    },
  });

  ipcMain.handle(
    'orchestrator:run',
    async (event, params: unknown): Promise<OrchestratorResult> => {
      assertAuthorized(event);

      const val = validateOrchestratorRunParams(params);
      if (!val.valid || !val.value) {
        throw new Error(val.error || 'Invalid orchestrator request payload.');
      }

      const orchestrator = getOrchestrator();
      if (!orchestrator) {
        throw new Error('MasterOrchestrator is not initialized.');
      }

      return await orchestrator.execute(val.value);
    }
  );

  ipcMain.handle(
    'orchestrator:cancel',
    async (event, params: unknown): Promise<{ cancelled: boolean; requestId: string }> => {
      assertAuthorized(event);

      const val = validateOrchestratorCancelParams(params);
      if (!val.valid || !val.value) {
        throw new Error(val.error || 'Invalid orchestrator cancellation parameters.');
      }

      const orchestrator = getOrchestrator();
      if (!orchestrator) {
        return { cancelled: false, requestId: val.value.requestId };
      }

      return orchestrator.cancel(val.value.requestId, val.value.reason);
    }
  );

  ipcMain.handle(
    'orchestrator:status',
    async (event): Promise<OrchestratorStatusSnapshot> => {
      assertAuthorized(event);

      const orchestrator = getOrchestrator();
      if (!orchestrator) {
        return makeDefaultStatus(false);
      }

      return orchestrator.getStatus();
    }
  );

  ipcMain.handle(
    'orchestrator:set-enabled',
    async (event, params: unknown): Promise<OrchestratorStatusSnapshot> => {
      assertAuthorized(event);

      const val = validateOrchestratorSetEnabledParams(params);
      if (!val.valid || !val.value) {
        throw new Error(val.error || 'Invalid orchestrator feature-flag payload.');
      }

      if (settingsStore) {
        settingsStore.set('orchestrator_enabled', val.value.enabled);
      }

      const orchestrator = getOrchestrator();
      return orchestrator ? orchestrator.getStatus() : makeDefaultStatus(val.value.enabled);
    }
  );
}

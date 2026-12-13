import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApplicationCloser } from '../electron/applicationCloser';
import { ApplicationRegistry } from '../electron/applicationRegistry';
import { validateClosePayload, validateAppId } from '../electron/validation';

describe('ApplicationCloser & IPC Validation (Milestone 5.1)', () => {
  let closer: ApplicationCloser;
  let registry: ApplicationRegistry;

  beforeEach(() => {
    vi.restoreAllMocks();
    registry = ApplicationRegistry.getInstance();
    closer = ApplicationCloser.getInstance();
  });

  describe('IPC Validation', () => {
    it('validates canonical application IDs correctly', () => {
      expect(validateAppId('app_spotify').valid).toBe(true);
      expect(validateAppId('app_visual_studio_code').valid).toBe(true);
      expect(validateAppId('app_notepad').valid).toBe(true);

      // Rejects malicious input
      expect(validateAppId('../notepad.exe').valid).toBe(false);
      expect(validateAppId('app; taskkill /f').valid).toBe(false);
      expect(validateAppId('').valid).toBe(false);
    });

    it('validates close payload structure', () => {
      expect(validateClosePayload({ appId: 'app_spotify' }).valid).toBe(true);
      expect(validateClosePayload({ query: 'Notepad' }).valid).toBe(true);
      expect(validateClosePayload({ appId: 'app_spotify', query: 'Spotify' }).valid).toBe(true);

      // Rejects empty or invalid payloads
      expect(validateClosePayload({}).valid).toBe(false);
      expect(validateClosePayload(null).valid).toBe(false);
      expect(validateClosePayload({ query: 'close spotify; format c:' }).valid).toBe(false);
    });
  });

  describe('Security & Guardrails', () => {
    it('blocks attempting to close Windows system processes and AURA', async () => {
      const protectedTargets = ['explorer', 'svchost', 'system', 'csrss', 'aura', 'personal assistant'];
      for (const target of protectedTargets) {
        const res = await closer.close({ query: target });
        expect(res.status).toBe('UNSUPPORTED');
        expect(res.message).toMatch(/(strictly prohibited|not permitted)/i);
      }
    });

    it('returns UNSUPPORTED for applications where close is not supported (fail-closed)', async () => {
      vi.spyOn(registry, 'resolveApplication').mockReturnValue({
        matchType: 'exact',
        app: {
          id: 'app_custom_tool',
          displayName: 'Unsupported Tool',
          normalizedName: 'unsupported tool',
          shortcutPath: 'C:\\test\\tool.lnk',
          extension: '.lnk',
          locationType: 'user_start_menu',
          aliases: [],
          discoveredAt: Date.now(),
        },
      });

      const res = await closer.close({ query: 'Unsupported Tool' });
      expect(res.status).toBe('UNSUPPORTED');
      expect(res.message).toContain('does not support programmatic graceful closing');
    });

    it('returns NOT_FOUND when target does not exist in registry', async () => {
      const res = await closer.close({ query: 'CompletelyNonexistentApp999' });
      expect(res.status).toBe('NOT_FOUND');
      expect(res.message).toContain('not found in discovered application registry');
    });
  });

  describe('Graceful Close Execution & Honest Reporting', () => {
    it('returns NOT_RUNNING honestly when application is not active', async () => {
      // Mock executeHelper returning NOT_RUNNING
      vi.spyOn(closer as any, 'executeHelper').mockResolvedValue({
        status: 'NOT_RUNNING',
        message: 'No running instances found.',
        runningInstances: [],
      });

      const res = await closer.close({ query: 'Visual Studio Code' });
      expect(res.status).toBe('NOT_RUNNING');
      expect(res.message).toMatch(/(isn't running right now|is not currently running)/i);
    });

    it('returns CLOSED when processes exit within grace period', async () => {
      vi.spyOn(closer as any, 'executeHelper').mockResolvedValue({
        status: 'CLOSED',
        message: 'Application closed successfully.',
        runningInstances: [],
      });

      const res = await closer.close({ query: 'Notepad' });
      expect(res.status).toBe('CLOSED');
      expect(res.message).toMatch(/(has closed|closed successfully)/i);
    });

    it('returns CLOSE_REQUESTED when close message was delivered but process awaits user exit', async () => {
      vi.spyOn(closer as any, 'executeHelper').mockResolvedValue({
        status: 'CLOSE_REQUESTED',
        message: 'Close request delivered to application window. Awaiting exit.',
        runningInstances: [{ pid: 1234, windowTitle: 'Untitled - Notepad' }],
      });

      const res = await closer.close({ query: 'Notepad' });
      expect(res.status).toBe('CLOSE_REQUESTED');
      expect(res.message).toMatch(/(close request|Close request delivered)/i);
      expect(res.message).toContain('changes');
    });

    it('supports graceful closing for OpenCode with verified executable identity (Milestone 5.3)', async () => {
      vi.spyOn(closer as any, 'executeHelper').mockResolvedValue({
        status: 'CLOSED',
        message: 'OpenCode closed successfully.',
        runningInstances: [],
      });

      const res = await closer.close({ query: 'OpenCode' });
      expect(res.status).toBe('CLOSED');
      expect(res.message).toContain('OpenCode has closed');
    });

    it('supports graceful closing for Antigravity with verified executable identity (Milestone 5.3)', async () => {
      vi.spyOn(closer as any, 'executeHelper').mockResolvedValue({
        status: 'CLOSED',
        message: 'Antigravity closed successfully.',
        runningInstances: [],
      });

      const res = await closer.close({ query: 'Antigravity' });
      expect(res.status).toBe('CLOSED');
      expect(res.message).toContain('Antigravity has closed');
    });
  });
});

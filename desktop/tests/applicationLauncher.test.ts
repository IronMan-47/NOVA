import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockOpenPath = vi.fn();

vi.mock('electron', () => {
  return {
    shell: {
      openPath: (p: string) => mockOpenPath(p),
    },
  };
});

import { ApplicationLauncher } from '../electron/applicationLauncher';
import { ApplicationRegistry } from '../electron/applicationRegistry';
import { validateLaunchPayload, validateAppId } from '../electron/validation';

describe('ApplicationLauncher & IPC Validation (Milestone 5.0)', () => {
  let launcher: ApplicationLauncher;
  let registry: ApplicationRegistry;

  beforeEach(() => {
    vi.restoreAllMocks();
    mockOpenPath.mockReset();
    registry = ApplicationRegistry.getInstance();
    launcher = ApplicationLauncher.getInstance();
  });

  describe('IPC Validation', () => {
    it('validates canonical application IDs correctly', () => {
      expect(validateAppId('app_google_chrome').valid).toBe(true);
      expect(validateAppId('app_visual_studio_code').valid).toBe(true);
      expect(validateAppId('app_calculator-1').valid).toBe(true);

      // Rejects malicious or dangerous characters
      expect(validateAppId('../calc.exe').valid).toBe(false);
      expect(validateAppId('app; rm -rf /').valid).toBe(false);
      expect(validateAppId('app && calc').valid).toBe(false);
      expect(validateAppId('').valid).toBe(false);
      expect(validateAppId(null).valid).toBe(false);
    });

    it('validates launch payload structure', () => {
      expect(validateLaunchPayload({ appId: 'app_spotify' }).valid).toBe(true);
      expect(validateLaunchPayload({ query: 'Visual Studio Code' }).valid).toBe(true);
      expect(validateLaunchPayload({ appId: 'app_spotify', query: 'spotify' }).valid).toBe(true);

      // Rejects empty or invalid payloads
      expect(validateLaunchPayload({}).valid).toBe(false);
      expect(validateLaunchPayload(null).valid).toBe(false);
      expect(validateLaunchPayload({ query: 'open chrome; format c:' }).valid).toBe(false);
    });
  });

  describe('Launch Execution', () => {
    it('returns NOT_FOUND when application does not exist in registry', async () => {
      const res = await launcher.launch({ query: 'DefinitelyFakeApplication9999' });
      expect(res.status).toBe('NOT_FOUND');
      expect(res.operationId).toMatch(/^op_launch_/);
      expect(res.message).toContain('not found in discovered application registry');
    });

    it('rejects launch targets outside approved discovery roots', async () => {
      // Mock an application entry with an outside shortcut path
      const fakeApp = {
        id: 'app_malicious',
        displayName: 'Malicious App',
        normalizedName: 'malicious app',
        shortcutPath: 'C:\\Windows\\System32\\cmd.exe',
        extension: '.lnk',
        locationType: 'user_start_menu' as const,
        aliases: [],
        discoveredAt: Date.now(),
      };

      vi.spyOn(registry, 'findById').mockReturnValue(fakeApp as any);

      const res = await launcher.launch({ appId: 'app_malicious' });
      expect(res.status).toBe('FAILED');
      expect(res.error).toContain('SECURITY_VIOLATION');
    });

    it('rejects unsupported extensions', async () => {
      const fakeApp = {
        id: 'app_invalid_ext',
        displayName: 'Invalid Ext App',
        normalizedName: 'invalid ext app',
        shortcutPath: 'C:\\Users\\Public\\Desktop\\bad.bat',
        extension: '.bat',
        locationType: 'desktop' as const,
        aliases: [],
        discoveredAt: Date.now(),
      };

      vi.spyOn(registry, 'findById').mockReturnValue(fakeApp as any);
      vi.spyOn(registry, 'isPathInsideApprovedDirectories').mockReturnValue(true);

      const res = await launcher.launch({ appId: 'app_invalid_ext' });
      expect(res.status).toBe('UNSUPPORTED');
      expect(res.error).toContain('Invalid shortcut extension');
    });

    it('dispatches shell.openPath and reports LAUNCHED on success', async () => {
      // Find a real discovered app from the system
      const apps = registry.getApplications();
      if (apps.length > 0) {
        const target = apps[0];
        mockOpenPath.mockResolvedValue(''); // empty string means success in Electron

        const res = await launcher.launch({ appId: target.id });
        expect(res.status).toBe('LAUNCHED');
        expect(res.appId).toBe(target.id);
        expect(res.displayName).toBe(target.displayName);
        expect(res.message).toContain('Windows accepted the launch request');
        expect(mockOpenPath).toHaveBeenCalledWith(target.shortcutPath);
      }
    });

    it('reports FAILED if Windows returns an error on shell.openPath', async () => {
      const apps = registry.getApplications();
      if (apps.length > 0) {
        const target = apps[0];
        mockOpenPath.mockResolvedValue('Windows failed to execute shortcut: File access error');

        const res = await launcher.launch({ appId: target.id });
        expect(res.status).toBe('FAILED');
        expect(res.error).toContain('Windows failed to execute shortcut');
      }
    });
  });
});

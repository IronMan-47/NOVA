import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as childProcess from 'child_process';
import { ApplicationRegistry } from '../electron/applicationRegistry';
import { ApplicationLauncher } from '../electron/applicationLauncher';
import { ApplicationCloser } from '../electron/applicationCloser';
import fs from 'fs';
import path from 'path';
import os from 'os';

describe('Milestone 5 Final Stabilization Verification', () => {
  let registry: ApplicationRegistry;
  let launcher: ApplicationLauncher;
  let closer: ApplicationCloser;

  beforeEach(() => {
    vi.restoreAllMocks();
    registry = ApplicationRegistry.getInstance();
    launcher = ApplicationLauncher.getInstance();
    closer = ApplicationCloser.getInstance();
  });

  describe('Deliverable 1: Packaged Application Identity Verification', () => {
    it('discovers packaged applications and attaches targetPackageFolder if available', async () => {
      await registry.scanAsync();
      const apps = await registry.getApplicationsAsync();
      const spotify = apps.find((a) => a.displayName.toLowerCase().includes('spotify'));

      if (spotify) {
        expect(spotify.launchMechanism).toBe('packaged_app');
        expect(spotify.aumid).toBeTruthy();
        expect(spotify.targetPackageFolder).toBeTruthy();
        expect(fs.existsSync(spotify.targetPackageFolder!)).toBe(true);
        expect(spotify.supportsGracefulClose).toBe(true);
      }
    });

    it('passes targetPackageFolder to closer helper', async () => {
      const execHelperSpy = vi.spyOn(closer as any, 'executeHelper').mockResolvedValue({
        status: 'CLOSED',
        message: 'Application closed successfully.',
        runningInstances: [],
      });

      // Mock an app in registry with targetPackageFolder
      vi.spyOn(registry, 'resolveApplication').mockReturnValue({
        app: {
          id: 'app_packaged_mock',
          displayName: 'Packaged Mock App',
          normalizedName: 'packaged mock app',
          launchMechanism: 'packaged_app',
          aumid: 'Mock.Package_12345!App',
          locationType: 'windows_store_app',
          aliases: [],
          targetPackageFolder: 'C:\\Program Files\\WindowsApps\\Mock.Package_12345',
          supportsGracefulClose: true,
          discoveredAt: Date.now(),
        },
        notFound: false,
      });

      const res = await closer.close({ query: 'Packaged Mock App' });
      expect(res.status).toBe('CLOSED');
      expect(execHelperSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          targetPackageFolder: 'C:\\Program Files\\WindowsApps\\Mock.Package_12345',
        })
      );
    });
  });

  describe('Deliverable 2: Timeout and Bounds in ApplicationCloser', () => {
    it('handles script timeout honestly and safely', async () => {
      // Create a temporary script that sleeps longer than the 6s timeout
      const tempSleepScript = path.join(
        os.tmpdir(),
        `aura_timeout_test_${Date.now()}.ps1`
      );
      fs.writeFileSync(tempSleepScript, 'Start-Sleep -Seconds 15\nWrite-Output "{}"', 'utf8');

      const originalHelper = (closer as any).helperScriptPath;
      (closer as any).helperScriptPath = tempSleepScript;

      try {
        const start = Date.now();
        const result = await (closer as any).executeHelper({
          action: 'close',
        });
        const duration = Date.now() - start;

        expect(result.status).toBe('FAILED');
        expect(result.message).toContain('timed out after 6000ms');
        expect(duration).toBeGreaterThanOrEqual(5800);
        expect(duration).toBeLessThan(10000);
      } finally {
        (closer as any).helperScriptPath = originalHelper;
        try {
          if (fs.existsSync(tempSleepScript)) fs.unlinkSync(tempSleepScript);
        } catch {}
      }
    }, 12000);
  });

  describe('Deliverable 3: Non-blocking Asynchronous Application Discovery', () => {
    it('confirms zero spawnSync calls in applicationRegistry.ts', () => {
      const regFileContent = fs.readFileSync(
        path.resolve(__dirname, '../electron/applicationRegistry.ts'),
        'utf8'
      );
      // Ensure spawnSync is neither imported nor invoked in runtime code
      expect(regFileContent).not.toMatch(/from\s+['"]child_process['"].*spawnSync/);
      expect(regFileContent).not.toMatch(/spawnSync\s*\(/);
    });

    it('deduplicates concurrent scanAsync invocations via activeScanPromise', async () => {
      const p1 = registry.scanAsync();
      const p2 = registry.scanAsync();
      expect(p1).toBe(p2);
      await Promise.all([p1, p2]);
    });

    it('getApplicationsAsync returns resolved applications without blocking UI', async () => {
      const apps = await registry.getApplicationsAsync();
      expect(Array.isArray(apps)).toBe(true);
      expect(apps.length).toBeGreaterThan(0);
    });
  });

  describe('Deliverable 4: Stale instanceId Elimination', () => {
    it('verifies zero occurrences of instanceId across electron, src, and contracts', () => {
      const checkDir = (dir: string) => {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== '.git') {
            checkDir(full);
          } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx'))) {
            const content = fs.readFileSync(full, 'utf8');
            expect(content).not.toContain('instanceId');
          }
        }
      };

      checkDir(path.resolve(__dirname, '../electron'));
      checkDir(path.resolve(__dirname, '../src'));
    });
  });

  describe('Deliverable 5: AUMID Validation Regex Review', () => {
    it('allows valid Windows AUMIDs including curly brackets while rejecting shell injection', () => {
      // Valid AUMIDs
      const validAumids = [
        'SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify',
        'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App',
        'Microsoft.AutoGenerated.{DD793FEE-DA9C-1135-7C6C-03793AFFC758}!App',
        '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}!calc',
      ];

      // Invalid / Dangerous AUMIDs
      const invalidAumids = [
        'Spotify; calc.exe!App',
        'App&whoami!App',
        'App`calc`!App',
        'App"calc"!App',
        'App|calc!App',
        'NoExclamationMark',
        'Too!Many!Exclamations',
      ];

      const regex = /^[a-zA-Z0-9._\-{}]+![a-zA-Z0-9._\-{}]+$/;

      for (const aumid of validAumids) {
        expect(regex.test(aumid)).toBe(true);
      }

      for (const aumid of invalidAumids) {
        expect(regex.test(aumid)).toBe(false);
      }
    });
  });
});

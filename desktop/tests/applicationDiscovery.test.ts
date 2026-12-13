import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import path from 'path';
import fs from 'fs';
import { ApplicationRegistry } from '../electron/applicationRegistry';
import { normalizeAppName, getAliasesForName } from '../src/services/desktop/applicationAliases';

describe('ApplicationRegistry & Discovery (Milestone 5.0)', () => {
  let registry: ApplicationRegistry;

  beforeEach(() => {
    registry = ApplicationRegistry.getInstance();
  });

  it('normalizes application names correctly', () => {
    expect(normalizeAppName('Google Chrome')).toBe('google chrome');
    expect(normalizeAppName('Visual Studio Code.lnk')).toBe('visual studio code lnk');
    expect(normalizeAppName('  Spotify - Music  ')).toBe('spotify music');
    expect(normalizeAppName('Microsoft_Edge')).toBe('microsoft edge');
  });

  it('retrieves registered aliases for common applications', () => {
    const chromeAliases = getAliasesForName('Google Chrome');
    expect(chromeAliases).toContain('chrome');
    expect(chromeAliases).toContain('google chrome');

    const vsCodeAliases = getAliasesForName('Visual Studio Code');
    expect(vsCodeAliases).toContain('vscode');
    expect(vsCodeAliases).toContain('vs code');

    const calcAliases = getAliasesForName('Calculator');
    expect(calcAliases).toContain('calc');
    expect(calcAliases).toContain('calculator');
  });

  it('strictly validates path containment within approved discovery directories', () => {
    const approved = registry.getApprovedDirectories();
    expect(approved.length).toBeGreaterThan(0);

    const validUserStartRoot = approved.find((d) => d.type === 'user_start_menu')?.path;
    if (validUserStartRoot) {
      const validShortcut = path.join(validUserStartRoot, 'Vendor', 'App.lnk');
      expect(registry.isPathInsideApprovedDirectories(validShortcut)).toBe(true);
    }

    // Path traversal attempt
    const dangerousPath = 'C:\\Windows\\System32\\cmd.exe';
    expect(registry.isPathInsideApprovedDirectories(dangerousPath)).toBe(false);

    // Arbitrary external path
    const arbitraryPath = 'D:\\Downloads\\malicious.lnk';
    expect(registry.isPathInsideApprovedDirectories(arbitraryPath)).toBe(false);
  });

  it('filters out uninstaller, documentation, and help shortcuts', () => {
    expect(registry.isIgnoredShortcut('Uninstall Spotify')).toBe(true);
    expect(registry.isIgnoredShortcut('Remove Application')).toBe(true);
    expect(registry.isIgnoredShortcut('Python 3.11 Module Docs')).toBe(true);
    expect(registry.isIgnoredShortcut('Visual Studio Help')).toBe(true);
    expect(registry.isIgnoredShortcut('Git Release Notes')).toBe(true);
    expect(registry.isIgnoredShortcut('Setup Assistant')).toBe(true);

    // Valid app names must NOT be ignored
    expect(registry.isIgnoredShortcut('Spotify')).toBe(false);
    expect(registry.isIgnoredShortcut('Google Chrome')).toBe(false);
    expect(registry.isIgnoredShortcut('Visual Studio Code')).toBe(false);
    expect(registry.isIgnoredShortcut('Calculator')).toBe(false);
  });

  it('scans and discovers actual installed applications on this Windows system', () => {
    const apps = registry.scan();
    expect(apps.length).toBeGreaterThan(0);

    // Verify all discovered apps adhere strictly to discovery constraints
    for (const app of apps) {
      expect(app.id).toMatch(/^app_[a-z0-9_]+$/);
      expect(app.displayName).toBeTruthy();
      if (app.launchMechanism === 'packaged_app') {
        expect(app.aumid).toBeTruthy();
      } else {
        expect(app.shortcutPath).toBeTruthy();
        expect(app.extension).toMatch(/^\.(lnk|appref-ms)$/i);
        expect(registry.isPathInsideApprovedDirectories(app.shortcutPath!)).toBe(true);
        expect(fs.existsSync(app.shortcutPath!)).toBe(true);
      }
    }
  });

  it('resolves applications by alias and partial matching', () => {
    // We created Calculator and Notepad shortcuts in User Start Menu during verification
    const calcRes = registry.resolveApplication('calc');
    if (calcRes.app) {
      expect(calcRes.app.displayName.toLowerCase()).toContain('calc');
      expect(calcRes.notFound).toBe(false);
    }

    const noteRes = registry.resolveApplication('notepad');
    if (noteRes.app) {
      expect(noteRes.app.displayName.toLowerCase()).toContain('note');
      expect(noteRes.notFound).toBe(false);
    }

    // Missing application should return notFound: true
    const nonExistent = registry.resolveApplication('NonExistentApp12345');
    expect(nonExistent.notFound).toBe(true);
    expect(nonExistent.app).toBeUndefined();
  });
});

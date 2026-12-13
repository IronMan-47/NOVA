import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';
import type { DiscoveredApplication, AppLocationType, AppCandidate } from '../src/types/desktop';
import {
  COMMON_APPLICATION_ALIASES,
  normalizeAppName,
  getAliasesForName,
  getProcessNamesForName,
  isAppCloseSupported,
} from '../src/services/desktop/applicationAliases';

/**
 * Reserved words and quantifiers that must NEVER resolve as application identities
 * through prefix or fuzzy matching.
 */
const RESERVED_QUERY_WORDS = new Set([
  'all',
  'both',
  'each',
  'every',
  'everything',
  'app',
  'apps',
  'application',
  'applications',
  'program',
  'programs',
  'window',
  'windows',
  'running',
  'the',
  'this',
  'that',
  'it',
  'please',
  'and',
  'or',
]);

export interface ApprovedDirectory {
  path: string;
  type: AppLocationType;
}

export class ApplicationRegistry {
  private static instance: ApplicationRegistry | null = null;
  private applications: DiscoveredApplication[] = [];
  private lastScanTime = 0;
  private approvedDirectories: ApprovedDirectory[] = [];
  private activeScanPromise: Promise<DiscoveredApplication[]> | null = null;
  private hasCompletedAsyncScan = false;

  private constructor() {
    this.initApprovedDirectories();
  }

  public static getInstance(): ApplicationRegistry {
    if (!ApplicationRegistry.instance) {
      ApplicationRegistry.instance = new ApplicationRegistry();
    }
    return ApplicationRegistry.instance;
  }

  /**
   * Initializes approved Windows discovery locations.
   */
  public initApprovedDirectories(): void {
    const dirs: ApprovedDirectory[] = [];

    // 1. User Start Menu
    const appData = process.env.APPDATA;
    if (appData) {
      const userStartMenu = path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
      dirs.push({ path: path.resolve(userStartMenu), type: 'user_start_menu' });
    }

    // 2. System Start Menu
    const programData = process.env.PROGRAMDATA || 'C:\\ProgramData';
    if (programData) {
      const systemStartMenu = path.join(programData, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
      dirs.push({ path: path.resolve(systemStartMenu), type: 'system_start_menu' });
    }

    // 3. User Desktop
    const userProfile = process.env.USERPROFILE;
    if (userProfile) {
      const userDesktop = path.join(userProfile, 'Desktop');
      dirs.push({ path: path.resolve(userDesktop), type: 'desktop' });
    }

    // 4. Public Desktop
    const publicDesktop = 'C:\\Users\\Public\\Desktop';
    if (fs.existsSync(publicDesktop)) {
      dirs.push({ path: path.resolve(publicDesktop), type: 'desktop' });
    }

    this.approvedDirectories = dirs;
  }

  public getApprovedDirectories(): ApprovedDirectory[] {
    return [...this.approvedDirectories];
  }

  /**
   * Strictly verifies that a given candidate shortcut path resides
   * inside an approved Windows root directory (prevents path traversal).
   */
  public isPathInsideApprovedDirectories(candidatePath: string): boolean {
    const resolvedCandidate = path.resolve(candidatePath).toLowerCase();
    return this.approvedDirectories.some((dir) => {
      const resolvedRoot = path.resolve(dir.path).toLowerCase();
      if (resolvedCandidate === resolvedRoot) return false;
      return (
        resolvedCandidate.startsWith(resolvedRoot.endsWith(path.sep) ? resolvedRoot : resolvedRoot + path.sep)
      );
    });
  }

  /**
   * Performs a synchronous read-only scan of approved shortcut directories.
   * Milestone 5 Final: Fast local filesystem scan with zero spawnSync; preserves any cached packaged apps.
   */
  public scan(): DiscoveredApplication[] {
    const discoveredMap = new Map<string, DiscoveredApplication>();
    const seenPaths = new Set<string>();

    // 1. Scan filesystem shortcuts from approved directories
    for (const dir of this.approvedDirectories) {
      if (!fs.existsSync(dir.path)) continue;
      this.scanDirectoryRecursive(dir.path, dir.type, discoveredMap, seenPaths);
    }

    // Preserve any existing packaged applications or resolved identities already discovered
    for (const existingApp of this.applications) {
      if (existingApp.launchMechanism === 'packaged_app' && !discoveredMap.has(existingApp.normalizedName)) {
        discoveredMap.set(existingApp.normalizedName, existingApp);
      } else if (existingApp.trustedExecutablePath) {
        const found = discoveredMap.get(existingApp.normalizedName);
        if (found && !found.trustedExecutablePath) {
          found.trustedExecutablePath = existingApp.trustedExecutablePath;
          found.processIdentitySource = existingApp.processIdentitySource;
          found.supportsGracefulClose = existingApp.supportsGracefulClose;
        }
      }
    }

    // Sort alphabetically by display name
    this.applications = Array.from(discoveredMap.values()).sort((a, b) =>
      a.displayName.localeCompare(b.displayName)
    );
    this.lastScanTime = Date.now();

    console.log(
      `[ApplicationRegistry] Discovered ${this.applications.length} applications (shortcuts scan).`
    );
    return [...this.applications];
  }

  /**
   * Performs an asynchronous read-only scan of approved shortcut directories and registered Windows apps.
   * Milestone 5 Final: Caches in-flight scan promise to prevent duplicate concurrent scans.
   */
  public scanAsync(): Promise<DiscoveredApplication[]> {
    if (this.activeScanPromise) {
      return this.activeScanPromise;
    }

    this.activeScanPromise = (async () => {
      try {
        const discoveredMap = new Map<string, DiscoveredApplication>();
        const seenPaths = new Set<string>();

        // 1. Scan filesystem shortcuts from approved directories
        for (const dir of this.approvedDirectories) {
          if (!fs.existsSync(dir.path)) continue;
          this.scanDirectoryRecursive(dir.path, dir.type, discoveredMap, seenPaths);
        }

        // 2. Asynchronously scan Windows Registered Applications and Appx packages
        await this.scanRegisteredAppsAsync(discoveredMap);

        // 3. Milestone 5.3: Asynchronously resolve trusted shortcut executable identities
        await this.resolveShortcutTargetsAsync(discoveredMap);

        // Sort alphabetically by display name
        this.applications = Array.from(discoveredMap.values()).sort((a, b) =>
          a.displayName.localeCompare(b.displayName)
        );
        this.lastScanTime = Date.now();
        this.hasCompletedAsyncScan = true;

        console.log(
          `[ApplicationRegistry] Discovered ${this.applications.length} applications (async scan).`
        );
        return [...this.applications];
      } finally {
        this.activeScanPromise = null;
      }
    })();

    return this.activeScanPromise;
  }

  private getScanHelperPath(): string {
    const resourcesPath = (process as any).resourcesPath
      ? path.join((process as any).resourcesPath, 'scanAppsHelper.ps1')
      : '';
    const cwdDevPath = path.resolve(process.cwd(), 'electron/scanAppsHelper.ps1');
    const cwdDistPath = path.resolve(process.cwd(), 'dist-electron/scanAppsHelper.ps1');
    const localDir = typeof __dirname !== 'undefined' ? __dirname : '';
    const localPath = localDir ? path.resolve(localDir, 'scanAppsHelper.ps1') : '';

    if (resourcesPath && fs.existsSync(resourcesPath)) return resourcesPath;
    if (fs.existsSync(cwdDevPath)) return cwdDevPath;
    if (fs.existsSync(cwdDistPath)) return cwdDistPath;
    if (localPath && fs.existsSync(localPath)) return localPath;
    return cwdDevPath;
  }

  /**
   * Discovers Windows registered applications asynchronously with timeout and bounded buffer.
   * Milestone 5 Final: Leverages scanAppsHelper.ps1 to capture Get-StartApps and Get-AppxPackage install directories.
   */
  public async scanRegisteredAppsAsync(discoveredMap: Map<string, DiscoveredApplication>): Promise<void> {
    if (process.platform !== 'win32') return;

    const helperPath = this.getScanHelperPath();
    const useHelper = fs.existsSync(helperPath);

    return new Promise((resolve) => {
      try {
        const args = useHelper
          ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helperPath]
          : [
              '-NoProfile',
              '-NonInteractive',
              '-ExecutionPolicy',
              'Bypass',
              '-Command',
              'Get-StartApps | ConvertTo-Json -Compress',
            ];

        const proc = spawn('powershell.exe', args, {
          shell: false,
          windowsHide: true,
        });

        let stdout = '';
        let resolved = false;

        const timer = setTimeout(() => {
          if (!resolved) {
            resolved = true;
            try {
              proc.kill();
            } catch {}
            resolve();
          }
        }, 5000);

        proc.stdout.on('data', (chunk) => {
          if (stdout.length < 4 * 1024 * 1024) {
            stdout += chunk.toString();
          }
        });

        proc.on('close', () => {
          if (resolved) return;
          resolved = true;
          clearTimeout(timer);
          try {
            this.processStartAppsJson(stdout, discoveredMap);
          } catch (err) {
            console.warn('[ApplicationRegistry] Failed to parse async Get-StartApps JSON:', err);
          }
          resolve();
        });

        proc.on('error', (err) => {
          if (resolved) return;
          resolved = true;
          clearTimeout(timer);
          console.warn('[ApplicationRegistry] spawn error on async Get-StartApps:', err);
          resolve();
        });
      } catch (err) {
        resolve();
      }
    });
  }

  /**
   * Processes Get-StartApps and Get-AppxPackage JSON output and registers packaged Store applications.
   */
  private processStartAppsJson(rawJson: string, discoveredMap: Map<string, DiscoveredApplication>): void {
    const trimmed = rawJson ? rawJson.trim() : '';
    if (!trimmed) return;

    let parsed: any = null;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return;
    }

    let items: Array<{ Name: string; AppID: string }> = [];
    let packagesMap: Record<string, string> = {};

    if (Array.isArray(parsed)) {
      items = parsed;
    } else if (parsed && typeof parsed === 'object') {
      if (Array.isArray(parsed.apps)) {
        items = parsed.apps;
      }
      if (parsed.packages && typeof parsed.packages === 'object') {
        packagesMap = parsed.packages;
      }
    }

    for (const item of items) {
      if (!item || !item.Name || !item.AppID) continue;

      const baseName = item.Name.trim();
      if (!baseName || this.isIgnoredShortcut(baseName)) continue;

      const normalized = normalizeAppName(baseName);
      const aumid = item.AppID.trim();
      const familyName = aumid.includes('!') ? aumid.split('!')[0] : '';
      const targetPackageFolder = familyName && packagesMap[familyName] ? packagesMap[familyName] : undefined;

      // Check if existing discovered app has same normalized name
      const existing = discoveredMap.get(normalized);
      if (existing) {
        // If existing is already a .lnk shortcut, attach AUMID and targetPackageFolder if present
        if (!existing.aumid && aumid.includes('!')) {
          existing.aumid = aumid;
        }
        if (!existing.targetPackageFolder && targetPackageFolder) {
          existing.targetPackageFolder = targetPackageFolder;
          existing.supportsGracefulClose = true;
        }
        continue;
      }

      // Only register as a packaged application if it has a valid AUMID containing '!'
      const isPackaged = aumid.includes('!');
      if (!isPackaged) {
        // Traditional shortcut apps must be discovered via filesystem crawler
        // to guarantee containment within approved directories and valid shortcutPath.
        continue;
      }

      const canonicalId = `app_${normalized.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;
      const aliases = getAliasesForName(baseName);
      const isSpotify = normalized.includes('spotify') || aumid.toLowerCase().includes('spotify');
      const supportsGracefulClose = Boolean(targetPackageFolder || isSpotify || isAppCloseSupported(baseName));
      const knownProcessNames = isSpotify
        ? ['Spotify', 'SpotifyLauncher']
        : getProcessNamesForName(baseName);
      const processIdentitySource = (targetPackageFolder || isSpotify || supportsGracefulClose) ? 'packaged_manifest' : undefined;

      const app: DiscoveredApplication = {
        id: canonicalId,
        displayName: baseName,
        normalizedName: normalized,
        launchMechanism: 'packaged_app',
        aumid,
        locationType: 'windows_store_app',
        aliases,
        knownProcessNames,
        targetPackageFolder,
        processIdentitySource,
        supportsGracefulClose,
        discoveredAt: Date.now(),
      };

      discoveredMap.set(normalized, app);
    }
  }

  private scanDirectoryRecursive(
    currentDir: string,
    locationType: AppLocationType,
    results: Map<string, DiscoveredApplication>,
    seenPaths: Set<string>
  ): void {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch (err) {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);

      if (!this.isPathInsideApprovedDirectories(fullPath)) {
        continue;
      }

      if (entry.isDirectory()) {
        const lowerName = entry.name.toLowerCase();
        if (lowerName === 'startup' || lowerName === '$recycle.bin') {
          continue;
        }
        this.scanDirectoryRecursive(fullPath, locationType, results, seenPaths);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ext !== '.lnk' && ext !== '.appref-ms') {
          continue;
        }

        const baseName = path.basename(entry.name, ext).trim();
        if (!baseName || this.isIgnoredShortcut(baseName)) {
          continue;
        }

        const resolvedPath = path.resolve(fullPath);
        if (seenPaths.has(resolvedPath.toLowerCase())) {
          continue;
        }
        seenPaths.add(resolvedPath.toLowerCase());

        const normalized = normalizeAppName(baseName);
        const canonicalId = `app_${normalized.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;
        const aliases = getAliasesForName(baseName);
        const knownProcessNames = getProcessNamesForName(baseName);
        const supportsGracefulClose = isAppCloseSupported(baseName);

        const app: DiscoveredApplication = {
          id: canonicalId,
          displayName: baseName,
          normalizedName: normalized,
          launchMechanism: 'shortcut',
          shortcutPath: resolvedPath,
          extension: ext,
          locationType,
          aliases,
          knownProcessNames,
          supportsGracefulClose,
          discoveredAt: Date.now(),
        };

        if (results.has(normalized)) {
          const existing = results.get(normalized)!;
          if (locationType === 'user_start_menu' && existing.locationType !== 'user_start_menu') {
            results.set(normalized, app);
          }
        } else {
          results.set(normalized, app);
        }
      }
    }
  }

  /**
   * Filters out uninstaller, documentation, help, and website shortcuts.
   */
  public isIgnoredShortcut(baseName: string): boolean {
    const lower = baseName.toLowerCase();
    const ignoredPatterns = [
      /\buninstall\b/i,
      /\bremove\b/i,
      /\bsetup\b/i,
      /\bdocumentation\b/i,
      /\breadme\b/i,
      /\bhelp\b/i,
      /\brelease notes\b/i,
      /\bmanual\b/i,
      /\bmodule docs\b/i,
      /\bwebsite\b/i,
    ];
    return ignoredPatterns.some((pattern) => pattern.test(lower));
  }

  public getApplications(): DiscoveredApplication[] {
    if (this.applications.length === 0) {
      return this.scan();
    }
    return [...this.applications];
  }

  public hasCompletedFullScan(): boolean {
    return this.hasCompletedAsyncScan;
  }

  public async getApplicationsAsync(): Promise<DiscoveredApplication[]> {
    if (!this.hasCompletedAsyncScan) {
      await this.scanAsync();
    }
    return [...this.applications];
  }

  public refresh(): DiscoveredApplication[] {
    return this.scan();
  }

  public async refreshAsync(): Promise<DiscoveredApplication[]> {
    return await this.scanAsync();
  }

  private getShortcutHelperPath(): string {
    const resourcesPath = (process as any).resourcesPath
      ? path.join((process as any).resourcesPath, 'resolveShortcutHelper.ps1')
      : '';
    const cwdDevPath = path.resolve(process.cwd(), 'electron/resolveShortcutHelper.ps1');
    const cwdDistPath = path.resolve(process.cwd(), 'dist-electron/resolveShortcutHelper.ps1');
    const localDir = typeof __dirname !== 'undefined' ? __dirname : '';
    const localPath = localDir ? path.resolve(localDir, 'resolveShortcutHelper.ps1') : '';

    if (resourcesPath && fs.existsSync(resourcesPath)) return resourcesPath;
    if (fs.existsSync(cwdDevPath)) return cwdDevPath;
    if (fs.existsSync(cwdDistPath)) return cwdDistPath;
    if (localPath && fs.existsSync(localPath)) return localPath;
    return cwdDevPath;
  }

  /**
   * Milestone 5.3: Asynchronously resolves executable identities from discovered .lnk shortcuts.
   */
  public async resolveShortcutTargetsAsync(discoveredMap: Map<string, DiscoveredApplication>): Promise<void> {
    if (process.platform !== 'win32') return;

    const shortcutApps = Array.from(discoveredMap.values()).filter(
      (a) => a.shortcutPath && a.extension === '.lnk'
    );
    if (shortcutApps.length === 0) return;

    const helperPath = this.getShortcutHelperPath();
    if (!fs.existsSync(helperPath)) return;

    const tempFile = path.join(
      os.tmpdir(),
      `aura_sc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}.json`
    );

    try {
      const paths = shortcutApps.map((a) => a.shortcutPath!);
      fs.writeFileSync(tempFile, JSON.stringify(paths), 'utf8');

      await new Promise<void>((resolve) => {
        const proc = spawn(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-File',
            helperPath,
            '-InputFile',
            tempFile,
          ],
          {
            shell: false,
            windowsHide: true,
          }
        );

        let stdout = '';
        let resolved = false;

        const timer = setTimeout(() => {
          if (!resolved) {
            resolved = true;
            try {
              proc.kill();
            } catch {}
            resolve();
          }
        }, 5000);

        proc.stdout.on('data', (chunk) => {
          if (stdout.length < 2 * 1024 * 1024) {
            stdout += chunk.toString();
          }
        });

        proc.on('close', () => {
          if (resolved) return;
          resolved = true;
          clearTimeout(timer);
          this.applyResolvedTargets(stdout, discoveredMap);
          resolve();
        });

        proc.on('error', () => {
          if (resolved) return;
          resolved = true;
          clearTimeout(timer);
          resolve();
        });
      });
    } catch {
      // Non-fatal fallback
    } finally {
      try {
        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
      } catch {}
    }
  }

  private applyResolvedTargets(rawJson: string, discoveredMap: Map<string, DiscoveredApplication>): void {
    const clean = rawJson ? rawJson.trim() : '';
    if (!clean) return;

    try {
      const list = JSON.parse(clean);
      if (!Array.isArray(list)) return;

      const pathMap = new Map<string, { targetPath: string; targetExists: boolean }>();
      for (const item of list) {
        if (item && item.shortcutPath && item.targetPath) {
          pathMap.set(item.shortcutPath.toLowerCase(), item);
        }
      }

      for (const app of discoveredMap.values()) {
        if (app.shortcutPath) {
          const match = pathMap.get(app.shortcutPath.toLowerCase());
          if (match && match.targetExists && match.targetPath) {
            app.trustedExecutablePath = match.targetPath;
            app.processIdentitySource = 'shortcut_target';
            app.supportsGracefulClose = true;

            const exeName = path.basename(match.targetPath, path.extname(match.targetPath)).trim();
            if (exeName) {
              if (!app.knownProcessNames) {
                app.knownProcessNames = [];
              }
              if (!app.knownProcessNames.some((n) => n.toLowerCase() === exeName.toLowerCase())) {
                app.knownProcessNames.push(exeName);
              }
            }
          }
        }
      }
    } catch {}
  }

  public findById(id: string): DiscoveredApplication | null {
    const apps = this.getApplications();
    return apps.find((a) => a.id === id) || null;
  }

  /**
   * Resolves a user's natural language query to an installed application.
   * Handles aliases, normalized names, exact matches, and ambiguity.
   */
  public resolveApplication(query: string): {
    app?: DiscoveredApplication;
    ambiguousCandidates?: AppCandidate[];
    notFound: boolean;
  } {
    const apps = this.getApplications();
    const cleanQuery = normalizeAppName(query);
    if (!cleanQuery) {
      return { notFound: true };
    }

    // 1. Direct match on normalized name or ID
    const exactNameMatch = apps.find(
      (a) => a.normalizedName === cleanQuery || a.id === cleanQuery
    );
    if (exactNameMatch) {
      return { app: exactNameMatch, notFound: false };
    }

    // 2. Exact alias match
    const aliasMatches = apps.filter((a) =>
      a.aliases.some((alias) => normalizeAppName(alias) === cleanQuery)
    );
    if (aliasMatches.length === 1) {
      return { app: aliasMatches[0], notFound: false };
    }
    if (aliasMatches.length > 1) {
      return {
        ambiguousCandidates: aliasMatches.map((a) => ({ id: a.id, displayName: a.displayName })),
        notFound: false,
      };
    }

    // 3. Check COMMON_APPLICATION_ALIASES for canonical mapping
    for (const def of COMMON_APPLICATION_ALIASES) {
      const aliasHit = def.aliases.some((al) => normalizeAppName(al) === cleanQuery);
      if (aliasHit) {
        const normCanonical = normalizeAppName(def.canonicalName);
        const discovered = apps.filter(
          (a) =>
            a.normalizedName === normCanonical ||
            a.displayName.toLowerCase().includes(def.canonicalName.toLowerCase())
        );
        if (discovered.length === 1) {
          return { app: discovered[0], notFound: false };
        }
        if (discovered.length > 1) {
          return {
            ambiguousCandidates: discovered.map((a) => ({ id: a.id, displayName: a.displayName })),
            notFound: false,
          };
        }
      }
    }

    // 4. Stop here if the query is a quantifier or reserved generic word.
    // Words such as "all", "both", "app", "application", "everything", "the", "running"
    // must NEVER resolve via prefix or fuzzy matching. (Milestone 5.2 Part 2)
    if (RESERVED_QUERY_WORDS.has(cleanQuery) || cleanQuery.length < 3) {
      return { notFound: true };
    }

    // 5. Controlled Prefix match on application name
    const prefixMatches = apps.filter(
      (a) =>
        a.normalizedName.startsWith(cleanQuery) ||
        a.displayName.toLowerCase().startsWith(query.toLowerCase().trim())
    );
    if (prefixMatches.length === 1) {
      return { app: prefixMatches[0], notFound: false };
    }
    if (prefixMatches.length > 1) {
      return {
        ambiguousCandidates: prefixMatches.map((a) => ({ id: a.id, displayName: a.displayName })),
        notFound: false,
      };
    }

    // 6. Controlled Word-boundary match (whole word must match cleanQuery)
    const escaped = cleanQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordBoundaryRegex = new RegExp(`\\b${escaped}\\b`, 'i');
    const wordMatches = apps.filter(
      (a) => wordBoundaryRegex.test(a.displayName) || wordBoundaryRegex.test(a.normalizedName)
    );
    if (wordMatches.length === 1) {
      return { app: wordMatches[0], notFound: false };
    }
    if (wordMatches.length > 1) {
      return {
        ambiguousCandidates: wordMatches.map((a) => ({ id: a.id, displayName: a.displayName })),
        notFound: false,
      };
    }

    return { notFound: true };
  }
}

import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { shell } from 'electron';
import { ApplicationRegistry } from './applicationRegistry';
import type { AppLaunchResult, AppLaunchResultStatus } from '../src/types/desktop';

const SAFE_AUMID_REGEX = /^[a-zA-Z0-9._\-{}]+![a-zA-Z0-9._\-{}]+$/;

export class ApplicationLauncher {
  private static instance: ApplicationLauncher | null = null;
  private registry: ApplicationRegistry;

  private constructor(registry?: ApplicationRegistry) {
    this.registry = registry || ApplicationRegistry.getInstance();
  }

  public static getInstance(): ApplicationLauncher {
    if (!ApplicationLauncher.instance) {
      ApplicationLauncher.instance = new ApplicationLauncher();
    }
    return ApplicationLauncher.instance;
  }

  /**
   * Launches an installed Windows application using its verified shortcut path.
   * 
   * Strict Security Guarantees:
   * 1. Only accepts validated application ID or resolves via trusted registry.
   * 2. Checks shortcut path is strictly within approved Windows Start Menu/Desktop roots.
   * 3. Validates file extension is strictly .lnk or .appref-ms.
   * 4. Verifies file exists on disk.
   * 5. Uses Electron's native shell.openPath() — never shell execution or cmd.exe.
   * 6. Returns honest result status without assuming UI window is visible.
   */
  public async launch(params: {
    appId?: string;
    query?: string;
  }): Promise<AppLaunchResult> {
    const requestedTime = Date.now();
    const operationId = `op_launch_${requestedTime}_${Math.random().toString(36).substring(2, 7)}`;
    const requestedQuery = params.query || params.appId || '';

    if (!this.registry.hasCompletedFullScan()) {
      await this.registry.getApplicationsAsync();
    }

    // If only query was provided, resolve through registry
    let targetApp = params.appId ? this.registry.findById(params.appId) : null;
    let ambiguousCandidates: any[] | undefined;

    if (!targetApp && params.query) {
      const resolution = this.registry.resolveApplication(params.query);
      if (resolution.app) {
        targetApp = resolution.app;
      } else if (resolution.ambiguousCandidates && resolution.ambiguousCandidates.length > 0) {
        ambiguousCandidates = resolution.ambiguousCandidates;
      }
    }

    if (ambiguousCandidates && ambiguousCandidates.length > 0) {
      return {
        operationId,
        requestedQuery,
        requestedTime,
        status: 'AMBIGUOUS',
        message: `Multiple matching applications found for "${requestedQuery}".`,
        candidates: ambiguousCandidates,
      };
    }

    if (!targetApp) {
      return {
        operationId,
        requestedQuery,
        requestedTime,
        status: 'NOT_FOUND',
        message: `Application "${requestedQuery}" not found in discovered application registry.`,
      };
    }

    // Handle packaged Windows Store apps (AUMID activation)
    if (targetApp.launchMechanism === 'packaged_app' || (!targetApp.shortcutPath && targetApp.aumid)) {
      if (!targetApp.aumid || !SAFE_AUMID_REGEX.test(targetApp.aumid)) {
        return {
          operationId,
          appId: targetApp.id,
          displayName: targetApp.displayName,
          requestedQuery,
          requestedTime,
          status: 'UNSUPPORTED',
          error: `Invalid or unsafe AppUserModelId: "${targetApp.aumid}"`,
          message: `Cannot launch packaged app ${targetApp.displayName} due to invalid identifier.`,
        };
      }

      try {
        console.log(`[ApplicationLauncher] Requesting Windows to open packaged app via AUMID: "${targetApp.aumid}"`);
        const child = spawn('explorer.exe', [`shell:AppsFolder\\${targetApp.aumid}`], {
          shell: false,
          detached: true,
          stdio: 'ignore',
        });
        child.unref();

        console.log(`[ApplicationLauncher] Windows accepted launch request for packaged app: "${targetApp.displayName}"`);
        return {
          operationId,
          appId: targetApp.id,
          displayName: targetApp.displayName,
          requestedQuery,
          requestedTime,
          status: 'LAUNCHED',
          message: `Windows accepted the launch request for ${targetApp.displayName}.`,
        };
      } catch (err: any) {
        console.error(`[ApplicationLauncher] Exception launching packaged app ${targetApp.displayName}:`, err);
        return {
          operationId,
          appId: targetApp.id,
          displayName: targetApp.displayName,
          requestedQuery,
          requestedTime,
          status: 'FAILED',
          error: err?.message || String(err),
          message: `An unexpected error occurred while launching ${targetApp.displayName}.`,
        };
      }
    }

    // 1. Check for valid shortcut path
    if (!targetApp.shortcutPath) {
      return {
        operationId,
        appId: targetApp.id,
        displayName: targetApp.displayName,
        requestedQuery,
        requestedTime,
        status: 'UNSUPPORTED',
        error: 'Application does not have a valid shortcut path.',
        message: `Cannot launch ${targetApp.displayName} without a valid shortcut.`,
      };
    }

    // 2. Strict containment verification: Target must be inside approved discovery roots
    if (!this.registry.isPathInsideApprovedDirectories(targetApp.shortcutPath)) {
      console.error(`[ApplicationLauncher] Security violation: Shortcut path outside approved roots: ${targetApp.shortcutPath}`);
      return {
        operationId,
        appId: targetApp.id,
        displayName: targetApp.displayName,
        requestedQuery,
        requestedTime,
        status: 'FAILED',
        error: 'SECURITY_VIOLATION: Shortcut path is outside approved discovery directories.',
        message: `Security check failed for ${targetApp.displayName}.`,
      };
    }

    // 2. Strict extension verification
    const ext = path.extname(targetApp.shortcutPath).toLowerCase();
    if (ext !== '.lnk' && ext !== '.appref-ms') {
      return {
        operationId,
        appId: targetApp.id,
        displayName: targetApp.displayName,
        requestedQuery,
        requestedTime,
        status: 'UNSUPPORTED',
        error: `Invalid shortcut extension "${ext}". Only .lnk shortcuts are supported.`,
        message: `Unsupported application target extension for ${targetApp.displayName}.`,
      };
    }

    // 3. Existence check
    if (!fs.existsSync(targetApp.shortcutPath)) {
      return {
        operationId,
        appId: targetApp.id,
        displayName: targetApp.displayName,
        requestedQuery,
        requestedTime,
        status: 'NOT_FOUND',
        error: 'Shortcut file no longer exists on disk.',
        message: `The shortcut for ${targetApp.displayName} was removed or is broken.`,
      };
    }

    // 4. Safe launch via Electron's shell.openPath()
    try {
      console.log(`[ApplicationLauncher] Requesting Windows to open shortcut: "${targetApp.shortcutPath}"`);
      const errorMsg = await shell.openPath(targetApp.shortcutPath);

      if (errorMsg) {
        // Windows returned an error message string
        console.warn(`[ApplicationLauncher] shell.openPath returned error: ${errorMsg}`);
        return {
          operationId,
          appId: targetApp.id,
          displayName: targetApp.displayName,
          requestedQuery,
          requestedTime,
          status: 'FAILED',
          error: errorMsg,
          message: `Windows failed to open ${targetApp.displayName}: ${errorMsg}`,
        };
      }

      // Success: Windows accepted the shortcut opening request
      console.log(`[ApplicationLauncher] Windows accepted launch request for: "${targetApp.displayName}"`);
      return {
        operationId,
        appId: targetApp.id,
        displayName: targetApp.displayName,
        requestedQuery,
        requestedTime,
        status: 'LAUNCHED',
        message: `Windows accepted the launch request for ${targetApp.displayName}.`,
      };
    } catch (err: any) {
      console.error(`[ApplicationLauncher] Exception launching application:`, err);
      return {
        operationId,
        appId: targetApp.id,
        displayName: targetApp.displayName,
        requestedQuery,
        requestedTime,
        status: 'FAILED',
        error: err?.message || String(err),
        message: `An unexpected error occurred while launching ${targetApp.displayName}.`,
      };
    }
  }
}

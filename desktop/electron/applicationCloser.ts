import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { ApplicationRegistry } from './applicationRegistry';
import {
  PROTECTED_SYSTEM_PROCESSES,
  getProcessNamesForName,
  isAppCloseSupported,
  normalizeAppName,
} from '../src/services/desktop/applicationAliases';
import type { AppCloseResult, AppCloseResultStatus } from '../src/types/desktop';

export class ApplicationCloser {
  private static instance: ApplicationCloser | null = null;
  private registry: ApplicationRegistry;
  private helperScriptPath: string;

  private constructor(registry?: ApplicationRegistry) {
    this.registry = registry || ApplicationRegistry.getInstance();
    
    // Locate electron/closeAppHelper.ps1 across dev & build environments
    const resourcesPath = (process as any).resourcesPath
      ? path.join((process as any).resourcesPath, 'closeAppHelper.ps1')
      : '';
    const cwdDevPath = path.resolve(process.cwd(), 'electron/closeAppHelper.ps1');
    const cwdDistPath = path.resolve(process.cwd(), 'dist-electron/closeAppHelper.ps1');
    const localDir = typeof __dirname !== 'undefined' ? __dirname : '';
    const localPath = localDir ? path.resolve(localDir, 'closeAppHelper.ps1') : '';
    
    if (resourcesPath && fs.existsSync(resourcesPath)) {
      this.helperScriptPath = resourcesPath;
    } else if (fs.existsSync(cwdDevPath)) {
      this.helperScriptPath = cwdDevPath;
    } else if (fs.existsSync(cwdDistPath)) {
      this.helperScriptPath = cwdDistPath;
    } else if (localPath && fs.existsSync(localPath)) {
      this.helperScriptPath = localPath;
    } else {
      this.helperScriptPath = cwdDevPath;
    }
  }

  public static getInstance(): ApplicationCloser {
    if (!ApplicationCloser.instance) {
      ApplicationCloser.instance = new ApplicationCloser();
    }
    return ApplicationCloser.instance;
  }

  /**
   * Executes the PowerShell graceful closer helper with strict security bounds.
   * Shell execution is disabled (shell: false) and arguments are passed as discrete elements.
   * Supports both legacy processNames array and Milestone 5.3 verified executable identity object.
   */
  private async executeHelper(
    targetOrProcessNames:
      | string[]
      | {
          targetExecutablePath?: string;
          targetPackageFolder?: string;
          processNames?: string[];
          action?: 'close' | 'check';
        },
    legacyAction?: 'close' | 'check'
  ): Promise<any> {
    const opts = Array.isArray(targetOrProcessNames)
      ? {
          processNames: targetOrProcessNames,
          action: legacyAction || 'close',
          targetExecutablePath: undefined,
          targetPackageFolder: undefined,
        }
      : {
          targetExecutablePath: targetOrProcessNames.targetExecutablePath,
          targetPackageFolder: targetOrProcessNames.targetPackageFolder,
          processNames: targetOrProcessNames.processNames,
          action: targetOrProcessNames.action || 'close',
        };

    return new Promise((resolve) => {
      try {
        const args = [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          this.helperScriptPath,
          '-Action',
          opts.action,
          '-AuraPid',
          String(process.pid),
        ];

        if (opts.targetExecutablePath) {
          args.push('-TargetExecutablePath', opts.targetExecutablePath);
        }
        if (opts.targetPackageFolder) {
          args.push('-TargetPackageFolder', opts.targetPackageFolder);
        }
        if (opts.processNames && opts.processNames.length > 0) {
          args.push('-ProcessNames', opts.processNames.join(','));
        }

        const proc = spawn('powershell.exe', args, {
          shell: false,
          windowsHide: true,
        });

        let stdout = '';
        let stderr = '';
        let resolved = false;

        const maxStdoutBytes = 2 * 1024 * 1024; // 2MB
        const maxStderrBytes = 512 * 1024;      // 512KB

        const timeoutTimer = setTimeout(() => {
          if (!resolved) {
            resolved = true;
            try {
              proc.kill();
            } catch {}
            resolve({
              status: 'FAILED',
              message: 'Closer helper timed out after 6000ms.',
            });
          }
        }, 6000);

        proc.stdout.on('data', (data) => {
          if (stdout.length < maxStdoutBytes) {
            stdout += data.toString();
          }
        });

        proc.stderr.on('data', (data) => {
          if (stderr.length < maxStderrBytes) {
            stderr += data.toString();
          }
        });

        proc.on('close', (code) => {
          if (resolved) return;
          resolved = true;
          clearTimeout(timeoutTimer);

          try {
            const clean = stdout.trim();
            const firstBrace = clean.indexOf('{');
            const lastBrace = clean.lastIndexOf('}');
            if (firstBrace !== -1 && lastBrace !== -1) {
              const jsonStr = clean.substring(firstBrace, lastBrace + 1);
              const result = JSON.parse(jsonStr);
              return resolve(result);
            }
            resolve({
              status: 'FAILED',
              message: stderr || 'Invalid output from closer helper script.',
            });
          } catch (e: any) {
            resolve({
              status: 'FAILED',
              message: `Error parsing helper response: ${e.message}`,
            });
          }
        });

        proc.on('error', (err) => {
          if (resolved) return;
          resolved = true;
          clearTimeout(timeoutTimer);
          resolve({
            status: 'FAILED',
            message: `Failed to execute closer helper: ${err.message}`,
          });
        });
      } catch (err: any) {
        resolve({
          status: 'FAILED',
          message: `Spawn exception: ${err.message}`,
        });
      }
    });
  }

  /**
   * Checks if an application has any running processes.
   */
  public async checkRunning(params: { appId?: string; query?: string }): Promise<{
    isRunning: boolean;
    runningCount: number;
    instances: Array<{ pid: number; title?: string }>;
  }> {
    if (!this.registry.hasCompletedFullScan()) {
      await this.registry.getApplicationsAsync();
    }

    let targetApp = params.appId ? this.registry.findById(params.appId) : null;
    if (!targetApp && params.query) {
      const resolution = this.registry.resolveApplication(params.query);
      if (resolution.app) {
        targetApp = resolution.app;
      }
    }

    if (!targetApp) {
      return { isRunning: false, runningCount: 0, instances: [] };
    }

    const execPath = targetApp.trustedExecutablePath || '';
    const processNames = targetApp.knownProcessNames && targetApp.knownProcessNames.length > 0
      ? targetApp.knownProcessNames
      : getProcessNamesForName(targetApp.displayName);

    if (!execPath && !targetApp.targetPackageFolder && processNames.length === 0) {
      return { isRunning: false, runningCount: 0, instances: [] };
    }

    const helperRes = await this.executeHelper({
      targetExecutablePath: execPath,
      targetPackageFolder: targetApp.targetPackageFolder,
      processNames,
      action: 'check',
    });
    const isRunning = helperRes.status === 'RUNNING';
    const instances = Array.isArray(helperRes.runningInstances)
      ? helperRes.runningInstances.map((i: any) => ({ pid: i.pid, title: i.windowTitle }))
      : [];

    return {
      isRunning,
      runningCount: helperRes.runningCount || instances.length,
      instances,
    };
  }

  /**
   * Gracefully requests an application to close using Windows WM_CLOSE / CloseMainWindow().
   * 
   * Strict Security & Architecture Guarantees:
   * 1. Never force-kills: taskkill, Process.Kill(), and Stop-Process are prohibited.
   * 2. Protects Windows system processes and AURA from being targeted.
   * 3. Verifies whether processes actually exited (CLOSED) or are still running (CLOSE_REQUESTED).
   * 4. Reports honest statuses (NOT_RUNNING, CLOSED, CLOSE_REQUESTED, AMBIGUOUS, UNSUPPORTED, FAILED).
   */
  public async close(params: {
    appId?: string;
    query?: string;
  }): Promise<AppCloseResult> {
    const requestedTime = Date.now();
    const operationId = `op_close_${requestedTime}_${Math.random().toString(36).substring(2, 7)}`;
    const requestedQuery = params.query || params.appId || '';

    // 1. Guard against direct system process targeting and NOVA/AURA protection
    const normQuery = normalizeAppName(requestedQuery);
    if (
      normQuery === 'nova' ||
      normQuery === 'aura' ||
      normQuery === 'personal assistant' ||
      PROTECTED_SYSTEM_PROCESSES.has(normQuery) ||
      ['system', 'windows', 'explorer', 'svchost', 'csrss'].includes(normQuery)
    ) {
      console.warn(`[ApplicationCloser] Blocked attempt to close protected target: "${requestedQuery}"`);
      return {
        operationId,
        requestedQuery,
        requestedTime,
        status: 'UNSUPPORTED',
        error: 'SECURITY_VIOLATION: Targeting protected system processes or NOVA is not permitted.',
        message: 'Closing Windows system processes or NOVA is strictly prohibited.',
      };
    }

    // 2. Resolve target application via Registry
    if (!this.registry.hasCompletedFullScan()) {
      await this.registry.getApplicationsAsync();
    }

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
        message: `Multiple matching applications found for "${requestedQuery}". Please specify which one to close.`,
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

    // 3. Check application close permission (Milestone 5.3: Generalized Trusted Identity)
    const hasTrustedExec = Boolean(targetApp.trustedExecutablePath && fs.existsSync(targetApp.trustedExecutablePath));
    const hasTrustedPkg = Boolean(targetApp.targetPackageFolder && fs.existsSync(targetApp.targetPackageFolder));
    const supportsClose = Boolean(targetApp.supportsGracefulClose || isAppCloseSupported(targetApp.displayName) || hasTrustedExec || hasTrustedPkg);

    if (!supportsClose) {
      return {
        operationId,
        appId: targetApp.id,
        displayName: targetApp.displayName,
        requestedQuery,
        requestedTime,
        status: 'UNSUPPORTED',
        message: `${targetApp.displayName} does not support programmatic graceful closing.`,
      };
    }

    // 4. Resolve safe process identifiers
    const execPath = targetApp.trustedExecutablePath || '';
    const rawNames = targetApp.knownProcessNames && targetApp.knownProcessNames.length > 0
      ? targetApp.knownProcessNames
      : getProcessNamesForName(targetApp.displayName);

    // Filter out any protected process names
    const safeProcessNames = rawNames.filter(name => !PROTECTED_SYSTEM_PROCESSES.has(name.toLowerCase()));

    if (!execPath && !targetApp.targetPackageFolder && safeProcessNames.length === 0) {
      return {
        operationId,
        appId: targetApp.id,
        displayName: targetApp.displayName,
        requestedQuery,
        requestedTime,
        status: 'UNSUPPORTED',
        message: `No safe process identifiers mapped for ${targetApp.displayName}.`,
      };
    }

    // 5. Execute graceful close via helper script
    try {
      console.log(`[ApplicationCloser] Requesting graceful close for ${targetApp.displayName} (Exec: "${execPath}", Pkg: "${targetApp.targetPackageFolder || ''}", Processes: ${safeProcessNames.join(', ')})`);
      const helperRes = await this.executeHelper({
        targetExecutablePath: execPath,
        targetPackageFolder: targetApp.targetPackageFolder,
        processNames: safeProcessNames,
        action: 'close',
      });

      const runningInstances = Array.isArray(helperRes.runningInstances)
        ? helperRes.runningInstances.map((i: any) => ({ pid: i.pid, title: i.windowTitle }))
        : [];

      if (helperRes.status === 'NOT_RUNNING') {
        return {
          operationId,
          appId: targetApp.id,
          displayName: targetApp.displayName,
          requestedQuery,
          requestedTime,
          status: 'NOT_RUNNING',
          message: `${targetApp.displayName} isn't running right now.`,
          runningInstances: [],
        };
      }

      if (helperRes.status === 'CLOSED') {
        return {
          operationId,
          appId: targetApp.id,
          displayName: targetApp.displayName,
          requestedQuery,
          requestedTime,
          status: 'CLOSED',
          message: `${targetApp.displayName} has closed.`,
          runningInstances: [],
        };
      }

      if (helperRes.status === 'CLOSE_REQUESTED') {
        return {
          operationId,
          appId: targetApp.id,
          displayName: targetApp.displayName,
          requestedQuery,
          requestedTime,
          status: 'CLOSE_REQUESTED',
          message: `I sent ${targetApp.displayName} a close request. It may still be waiting for you to save unsaved changes.`,
          runningInstances,
        };
      }

      if (helperRes.status === 'AMBIGUOUS') {
        return {
          operationId,
          appId: targetApp.id,
          displayName: targetApp.displayName,
          requestedQuery,
          requestedTime,
          status: 'AMBIGUOUS',
          message: `I found multiple ${targetApp.displayName} instances. Please select which one to close.`,
          candidates: helperRes.candidates || [],
          runningInstances,
        };
      }

      if (helperRes.status === 'UNSUPPORTED') {
        return {
          operationId,
          appId: targetApp.id,
          displayName: targetApp.displayName,
          requestedQuery,
          requestedTime,
          status: 'UNSUPPORTED',
          message: helperRes.message || `I can't safely identify the running ${targetApp.displayName} process, so I haven't attempted to close it.`,
          runningInstances,
        };
      }

      // Helper returned FAILED or unknown
      return {
        operationId,
        appId: targetApp.id,
        displayName: targetApp.displayName,
        requestedQuery,
        requestedTime,
        status: 'FAILED',
        error: helperRes.message || 'Unable to deliver close request.',
        message: `Could not gracefully close ${targetApp.displayName}: ${helperRes.message || 'Window did not respond to close request.'}`,
        runningInstances,
      };
    } catch (err: any) {
      console.error(`[ApplicationCloser] Exception closing ${targetApp.displayName}:`, err);
      return {
        operationId,
        appId: targetApp.id,
        displayName: targetApp.displayName,
        requestedQuery,
        requestedTime,
        status: 'FAILED',
        error: err?.message || String(err),
        message: `An unexpected error occurred while closing ${targetApp.displayName}.`,
      };
    }
  }
}

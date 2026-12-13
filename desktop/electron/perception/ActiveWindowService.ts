import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import type { ActiveWindowInfo, UiElementType, OcrBoundingBox } from '../../src/types/perception';
import { redactSensitiveText } from './redaction';

export interface RawUiaElement {
  type: UiElementType;
  label: string;
  bounds: OcrBoundingBox;
}

export interface ActiveWindowInspectionResult {
  activeWindow: ActiveWindowInfo | null;
  rawUiElements: RawUiaElement[];
  error?: string;
}

export type ActiveWindowExecutor = (
  scriptPath: string,
  includeUiElements: boolean,
  timeoutMs: number
) => Promise<{ stdout: string; stderr: string; exitCode: number | null }>;

const DEFAULT_TIMEOUT_MS = 5000;

function resolveHelperPath(filename: string): string {
  const resourcesPath = (process as any).resourcesPath
    ? path.join((process as any).resourcesPath, filename)
    : '';
  const cwdDevPath = path.resolve(process.cwd(), 'electron', filename);
  const cwdDistPath = path.resolve(process.cwd(), 'dist-electron', filename);
  const localDir = typeof __dirname !== 'undefined' ? __dirname : '';
  const localPath = localDir ? path.resolve(localDir, filename) : '';
  const parentLocalPath = localDir ? path.resolve(localDir, '..', filename) : '';

  for (const candidate of [resourcesPath, cwdDevPath, cwdDistPath, localPath, parentLocalPath]) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return cwdDevPath;
}

async function defaultPowerShellExecutor(
  scriptPath: string,
  includeUiElements: boolean,
  timeoutMs: number
): Promise<{ stdout: string; stderr: string; exitCode: number | null }> {
  return new Promise((resolve, reject) => {
    const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath];
    if (includeUiElements) {
      args.push('-IncludeUiElements');
    }

    const child = spawn('powershell', args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill();
        } catch {}
        reject(new Error(`Active window inspection timed out after ${timeoutMs}ms.`));
      }
    }, timeoutMs);

    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    child.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ stdout, stderr, exitCode: code });
      }
    });
  });
}

export class ActiveWindowService {
  private helperScriptPath: string;
  private executor: ActiveWindowExecutor;
  private inflightPromise: Promise<ActiveWindowInspectionResult> | null = null;

  constructor(executor?: ActiveWindowExecutor, helperScriptPath?: string) {
    this.helperScriptPath = helperScriptPath || resolveHelperPath('activeWindowHelper.ps1');
    this.executor = executor || defaultPowerShellExecutor;
  }

  public isSupportedPlatform(): boolean {
    return process.platform === 'win32';
  }

  /**
   * Inspects the current foreground window asynchronously.
   * Deduplicates concurrent calls to avoid spawning redundant PowerShell processes.
   */
  public async getActiveWindow(options?: {
    includeUiElements?: boolean;
    timeoutMs?: number;
  }): Promise<ActiveWindowInspectionResult> {
    if (this.inflightPromise) {
      return this.inflightPromise;
    }

    const includeUiElements = options?.includeUiElements ?? true;
    const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    this.inflightPromise = this.runInspection(includeUiElements, timeoutMs).finally(() => {
      this.inflightPromise = null;
    });

    return this.inflightPromise;
  }

  private async runInspection(
    includeUiElements: boolean,
    timeoutMs: number
  ): Promise<ActiveWindowInspectionResult> {
    if (!this.isSupportedPlatform()) {
      return {
        activeWindow: null,
        rawUiElements: [],
        error: 'Active window detection is only supported on Windows.',
      };
    }

    try {
      const { stdout, stderr, exitCode } = await this.executor(
        this.helperScriptPath,
        includeUiElements,
        timeoutMs
      );

      if (!stdout || !stdout.trim()) {
        return {
          activeWindow: null,
          rawUiElements: [],
          error: stderr?.trim() || `Active window helper exited with code ${exitCode}.`,
        };
      }

      return this.parseHelperOutput(stdout);
    } catch (err: any) {
      return {
        activeWindow: null,
        rawUiElements: [],
        error: err?.message || String(err),
      };
    }
  }

  public parseHelperOutput(rawJson: string): ActiveWindowInspectionResult {
    try {
      const parsed = JSON.parse(rawJson.trim());
      if (!parsed || parsed.hasForegroundWindow === false) {
        return {
          activeWindow: null,
          rawUiElements: [],
          error: parsed?.error || 'No foreground window detected.',
        };
      }

      const processId = Number.isFinite(Number(parsed.processId)) ? Number(parsed.processId) : 0;
      const processName = typeof parsed.processName === 'string' ? parsed.processName : 'unknown';
      const rawTitle = typeof parsed.windowTitle === 'string' ? parsed.windowTitle : '';
      const { redacted: safeTitle } = redactSensitiveText(rawTitle);

      const bounds = {
        x: Math.round(Number(parsed.bounds?.x) || 0),
        y: Math.round(Number(parsed.bounds?.y) || 0),
        width: Math.max(0, Math.round(Number(parsed.bounds?.width) || 0)),
        height: Math.max(0, Math.round(Number(parsed.bounds?.height) || 0)),
      };

      const activeWindow: ActiveWindowInfo = {
        hwnd: typeof parsed.hwnd === 'string' ? parsed.hwnd : '0x0',
        processName,
        processId,
        windowTitle: safeTitle,
        bounds,
        timestamp: Number(parsed.timestamp) || Date.now(),
        eligibleForCapture: Boolean(parsed.eligibleForCapture),
        ineligibilityReason:
          typeof parsed.ineligibilityReason === 'string' && parsed.ineligibilityReason
            ? parsed.ineligibilityReason
            : undefined,
        isAuraWindow: processId > 0 && processId === process.pid,
      };

      const rawUiElements: RawUiaElement[] = [];
      if (Array.isArray(parsed.uiElements)) {
        for (const el of parsed.uiElements) {
          if (
            el &&
            typeof el.type === 'string' &&
            typeof el.label === 'string' &&
            el.bounds &&
            Number.isFinite(Number(el.bounds.width)) &&
            Number.isFinite(Number(el.bounds.height)) &&
            Number(el.bounds.width) > 0 &&
            Number(el.bounds.height) > 0
          ) {
            rawUiElements.push({
              type: el.type as UiElementType,
              label: redactSensitiveText(el.label).redacted,
              bounds: {
                x: Math.round(Number(el.bounds.x) || 0),
                y: Math.round(Number(el.bounds.y) || 0),
                width: Math.round(Number(el.bounds.width)),
                height: Math.round(Number(el.bounds.height)),
              },
            });
          }
        }
      }

      return {
        activeWindow,
        rawUiElements,
        error: typeof parsed.uiaError === 'string' && parsed.uiaError ? parsed.uiaError : undefined,
      };
    } catch (err: any) {
      return {
        activeWindow: null,
        rawUiElements: [],
        error: `Malformed active window output: ${err?.message || String(err)}`,
      };
    }
  }
}

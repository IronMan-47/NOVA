import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import type { OcrBoundingBox, OcrLine, OcrResult, OcrWord } from '../../src/types/perception';
import { redactSensitiveText } from './redaction';

export type OcrExecutor = (
  scriptPath: string,
  base64Image: string,
  timeoutMs: number
) => Promise<{ stdout: string; stderr: string; exitCode: number | null }>;

const DEFAULT_OCR_TIMEOUT_MS = 10000;

function resolveOcrHelperPath(filename: string): string {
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

async function defaultOcrExecutor(
  scriptPath: string,
  base64Image: string,
  timeoutMs: number
): Promise<{ stdout: string; stderr: string; exitCode: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      }
    );

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill();
        } catch {}
        reject(new Error(`Local OCR timed out after ${timeoutMs}ms.`));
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

    if (child.stdin) {
      child.stdin.write(base64Image);
      child.stdin.end();
    }
  });
}

export function sanitizeBoundingBox(box: any): OcrBoundingBox | null {
  if (!box || typeof box !== 'object') return null;
  const x = Number(box.x);
  const y = Number(box.y);
  const width = Number(box.width);
  const height = Number(box.height);

  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    return null;
  }

  if (width <= 0 || height <= 0) {
    return null;
  }

  return {
    x: Math.max(0, Math.round(x)),
    y: Math.max(0, Math.round(y)),
    width: Math.round(width),
    height: Math.round(height),
  };
}

export class LocalOcrService {
  private helperScriptPath: string;
  private executor: OcrExecutor;
  private lastKnownAvailable: boolean = process.platform === 'win32';

  constructor(executor?: OcrExecutor, helperScriptPath?: string) {
    this.helperScriptPath = helperScriptPath || resolveOcrHelperPath('ocrHelper.ps1');
    this.executor = executor || defaultOcrExecutor;
  }

  public isPlatformSupported(): boolean {
    return process.platform === 'win32';
  }

  public isLastKnownAvailable(): boolean {
    return this.lastKnownAvailable;
  }

  /**
   * Runs local OCR on an in-memory image buffer without writing any file to disk.
   */
  public async recognizeBuffer(
    imageBuffer: Buffer,
    options?: { timeoutMs?: number }
  ): Promise<OcrResult> {
    const startMs = Date.now();
    const timeoutMs = options?.timeoutMs ?? DEFAULT_OCR_TIMEOUT_MS;

    if (!this.isPlatformSupported()) {
      this.lastKnownAvailable = false;
      return {
        available: false,
        engine: 'Windows.Media.Ocr',
        text: '',
        redactedText: '',
        lines: [],
        confidence: null,
        confidenceNote: 'Local Windows OCR is unavailable on non-Windows platforms.',
        durationMs: Date.now() - startMs,
        error: 'Unsupported OS platform for Windows.Media.Ocr.',
      };
    }

    if (!imageBuffer || imageBuffer.length === 0) {
      return {
        available: this.lastKnownAvailable,
        engine: 'Windows.Media.Ocr',
        text: '',
        redactedText: '',
        lines: [],
        confidence: null,
        confidenceNote: 'No image data supplied for OCR.',
        durationMs: Date.now() - startMs,
        error: 'Image buffer is empty.',
      };
    }

    try {
      const base64 = imageBuffer.toString('base64');
      const { stdout, stderr, exitCode } = await this.executor(
        this.helperScriptPath,
        base64,
        timeoutMs
      );

      if (!stdout || !stdout.trim()) {
        this.lastKnownAvailable = false;
        return {
          available: false,
          engine: 'Windows.Media.Ocr',
          text: '',
          redactedText: '',
          lines: [],
          confidence: null,
          confidenceNote: 'OCR helper produced no output.',
          durationMs: Date.now() - startMs,
          error: stderr?.trim() || `OCR helper exited with code ${exitCode}.`,
        };
      }

      return this.parseOcrOutput(stdout, Date.now() - startMs);
    } catch (err: any) {
      return {
        available: false,
        engine: 'Windows.Media.Ocr',
        text: '',
        redactedText: '',
        lines: [],
        confidence: null,
        confidenceNote: 'OCR execution failed.',
        durationMs: Date.now() - startMs,
        error: err?.message || String(err),
      };
    }
  }

  public parseOcrOutput(rawJson: string, durationMs = 0): OcrResult {
    try {
      const parsed = JSON.parse(rawJson.trim());
      const available = Boolean(parsed?.available);
      this.lastKnownAvailable = available;

      if (!available) {
        return {
          available: false,
          engine: parsed?.engine || 'Windows.Media.Ocr',
          text: '',
          redactedText: '',
          lines: [],
          confidence: null,
          confidenceNote: 'Local OCR recognizer is unavailable.',
          durationMs,
          error: parsed?.error || 'OCR engine unavailable.',
        };
      }

      const rawText = typeof parsed.text === 'string' ? parsed.text : '';
      const { redacted: redactedText } = redactSensitiveText(rawText);

      const lines: OcrLine[] = [];
      if (Array.isArray(parsed.lines)) {
        for (const line of parsed.lines) {
          if (!line || typeof line.text !== 'string') continue;
          const bbox = sanitizeBoundingBox(line.boundingBox);
          if (!bbox) continue;

          const words: OcrWord[] = [];
          if (Array.isArray(line.words)) {
            for (const w of line.words) {
              if (!w || typeof w.text !== 'string') continue;
              const wbox = sanitizeBoundingBox(w.boundingBox);
              if (wbox) {
                words.push({
                  text: redactSensitiveText(w.text).redacted,
                  boundingBox: wbox,
                });
              }
            }
          }

          const hasNativeConf =
            typeof line.confidence === 'number' && Number.isFinite(line.confidence);

          lines.push({
            text: redactSensitiveText(line.text).redacted,
            boundingBox: bbox,
            confidence: hasNativeConf ? line.confidence : null,
            confidenceSource: hasNativeConf ? 'native' : 'unavailable',
            words,
          });
        }
      }

      const nativeScores = lines
        .map((l) => l.confidence)
        .filter((c): c is number => c !== null);
      const aggregateConfidence =
        nativeScores.length > 0
          ? Number(
              (nativeScores.reduce((a, b) => a + b, 0) / nativeScores.length).toFixed(3)
            )
          : null;

      return {
        available: true,
        engine: parsed.engine || 'Windows.Media.Ocr',
        language: typeof parsed.language === 'string' ? parsed.language : undefined,
        text: rawText,
        redactedText,
        lines,
        confidence: aggregateConfidence,
        confidenceNote:
          aggregateConfidence !== null
            ? 'Native OCR confidence scores reported.'
            : 'Windows.Media.Ocr provides word/line bounding boxes without numeric confidence scores.',
        durationMs,
        error: typeof parsed.error === 'string' && parsed.error ? parsed.error : undefined,
      };
    } catch (err: any) {
      return {
        available: false,
        engine: 'Windows.Media.Ocr',
        text: '',
        redactedText: '',
        lines: [],
        confidence: null,
        confidenceNote: 'Failed to parse OCR response.',
        durationMs,
        error: `Malformed OCR output: ${err?.message || String(err)}`,
      };
    }
  }
}

import { spawn, ChildProcess } from 'child_process';
import path from 'path';
import fs from 'fs';
import readline from 'readline';
import { getVoiceRuntimeCandidates } from './appPaths';

export interface PronunciationRule {
  pattern: string;
  replacement: string;
  caseSensitive?: boolean;
  wordBoundary?: boolean;
}

export interface VoiceConfig {
  autoSpokenResponses: boolean;
}

export interface VoiceStatus {
  available: boolean;
  ready: boolean;
  ttsLoaded?: boolean;
  sttLoaded?: boolean;
  pythonPath?: string;
  error?: string;
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (reason: any) => void;
  timeout: NodeJS.Timeout;
}

export class VoiceRuntimeManager {
  private workerProcess: ChildProcess | null = null;
  private pendingRequests: Map<string, PendingRequest> = new Map();
  private reqCounter = 0;
  private voiceHome: string;
  private pythonPath: string;
  private workerScriptPath: string;
  private pronunciationsPath: string;
  private configPath: string;
  private pronunciations: PronunciationRule[] = [];
  private config: VoiceConfig = { autoSpokenResponses: false };
  private isSpawning = false;

  constructor() {
    const candidates = getVoiceRuntimeCandidates();
    const resolvedWithPython = candidates.find((dir) =>
      fs.existsSync(path.join(dir, '.venv', 'Scripts', 'python.exe'))
    );
    const resolvedWithModels = candidates.find(
      (dir) =>
        fs.existsSync(path.join(dir, 'voices')) ||
        fs.existsSync(path.join(dir, 'models'))
    );

    this.voiceHome =
      resolvedWithPython ||
      resolvedWithModels ||
      candidates.find((d) => d.includes('NOVA')) ||
      path.join(process.env.LOCALAPPDATA || '', 'NOVA', 'voice-runtime');

    this.pythonPath = path.join(this.voiceHome, '.venv', 'Scripts', 'python.exe');
    if (!fs.existsSync(this.pythonPath)) {
      const legacyPython = candidates
        .map((dir) => path.join(dir, '.venv', 'Scripts', 'python.exe'))
        .find((exePath) => fs.existsSync(exePath));
      if (legacyPython) {
        this.pythonPath = legacyPython;
      }
    }

    // Find worker script in dev or prod paths
    const resourcesPath = (process as any).resourcesPath
      ? path.join((process as any).resourcesPath, 'voiceWorker.py')
      : '';
    const devPath = path.resolve(process.cwd(), 'electron', 'voiceWorker.py');
    const distPath = path.join(__dirname, 'voiceWorker.py');

    if (resourcesPath && fs.existsSync(resourcesPath)) {
      this.workerScriptPath = resourcesPath;
    } else if (fs.existsSync(devPath)) {
      this.workerScriptPath = devPath;
    } else {
      this.workerScriptPath = distPath;
    }

    const legacyPronunciations = path.join(
      process.env.LOCALAPPDATA || '',
      'AURA',
      'voice-runtime',
      'pronunciations.json'
    );
    const legacyConfig = path.join(
      process.env.LOCALAPPDATA || '',
      'AURA',
      'voice-runtime',
      'voice-config.json'
    );

    this.pronunciationsPath = path.join(this.voiceHome, 'pronunciations.json');
    this.configPath = path.join(this.voiceHome, 'voice-config.json');

    // Non-destructive seed migration if voiceHome doesn't have config/lexicon yet
    try {
      if (!fs.existsSync(this.pronunciationsPath) && fs.existsSync(legacyPronunciations)) {
        fs.mkdirSync(this.voiceHome, { recursive: true });
        fs.copyFileSync(legacyPronunciations, this.pronunciationsPath);
      }
      if (!fs.existsSync(this.configPath) && fs.existsSync(legacyConfig)) {
        fs.mkdirSync(this.voiceHome, { recursive: true });
        fs.copyFileSync(legacyConfig, this.configPath);
      }
    } catch {}

    this.loadPronunciations();
    this.loadConfig();
  }

  public getVoiceHome(): string {
    return this.voiceHome;
  }

  public async setupRuntime(): Promise<{ ok: boolean; message: string; pythonPath?: string }> {
    const candidates = [
      (process as any).resourcesPath
        ? path.join((process as any).resourcesPath, 'setup-voice-runtime.ps1')
        : '',
      path.resolve(process.cwd(), 'scripts', 'setup-voice-runtime.ps1'),
    ];
    const scriptPath = candidates.find((p) => p && fs.existsSync(p));
    if (!scriptPath) {
      return { ok: false, message: 'Voice runtime setup script not found.' };
    }

    return await new Promise((resolve) => {
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
        { shell: false, windowsHide: true }
      );
      let stderr = '';
      child.stderr?.on('data', (d) => {
        stderr += d.toString();
      });
      child.on('exit', (code) => {
        if (code === 0) {
          resolve({
            ok: true,
            message: 'NOVA voice runtime setup verified successfully.',
            pythonPath: this.pythonPath,
          });
        } else {
          resolve({
            ok: false,
            message: stderr.trim() || `Setup script exited with code ${code}.`,
          });
        }
      });
      child.on('error', (err) => {
        resolve({ ok: false, message: err.message });
      });
    });
  }

  public loadPronunciations(): void {
    try {
      if (fs.existsSync(this.pronunciationsPath)) {
        const raw = fs.readFileSync(this.pronunciationsPath, 'utf-8').replace(/^\uFEFF/, '');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.pronunciations = parsed;
          return;
        }
      }
    } catch {
      console.warn('[VoiceRuntimeManager] Failed to read pronunciations.json');
    }
    this.pronunciations = [];
  }

  public setPronunciations(rules: PronunciationRule[]): void {
    this.pronunciations = Array.isArray(rules) ? [...rules] : [];
  }

  public loadConfig(): void {
    try {
      if (fs.existsSync(this.configPath)) {
        const raw = fs.readFileSync(this.configPath, 'utf-8').replace(/^\uFEFF/, '');
        const parsed = JSON.parse(raw);
        if (typeof parsed?.autoSpokenResponses === 'boolean') {
          this.config = { autoSpokenResponses: parsed.autoSpokenResponses };
          return;
        }
      }
    } catch (err) {
      console.warn('[VoiceRuntimeManager] Failed to read voice-config.json:', err);
    }
    this.config = { autoSpokenResponses: false };
  }

  public getConfig(): VoiceConfig {
    return { ...this.config };
  }

  public saveConfig(updates: Partial<VoiceConfig>): VoiceConfig {
    if (typeof updates.autoSpokenResponses === 'boolean') {
      this.config.autoSpokenResponses = updates.autoSpokenResponses;
      try {
        if (!fs.existsSync(this.voiceHome)) {
          fs.mkdirSync(this.voiceHome, { recursive: true });
        }
        fs.writeFileSync(this.configPath, JSON.stringify(this.config, null, 2), 'utf-8');
      } catch (err) {
        console.error('[VoiceRuntimeManager] Failed to save voice config:', err);
      }
    }
    return this.getConfig();
  }

  /**
   * Prepares TTS text by stripping code blocks, markdown markup, and URLs,
   * then applying any user-configured pronunciation dictionary rules.
   * The original text shown in UI or sent to LLM is never modified.
   */
  public prepareTtsText(rawText: string): string {
    if (!rawText) return '';

    let clean = rawText;

    // 1. Remove markdown code blocks (```...```)
    clean = clean.replace(/```[\s\S]*?```/g, ' ');

    // 2. Remove inline code snippets (`...`)
    clean = clean.replace(/`[^`]+`/g, ' ');

    // 3. Replace markdown links [text](url) with just text
    clean = clean.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

    // 4. Remove standalone URLs
    clean = clean.replace(/https?:\/\/\S+/gi, ' ');

    // 5. Remove headers (# Header)
    clean = clean.replace(/^#+\s+/gm, '');

    // 6. Remove blockquotes (> Quote)
    clean = clean.replace(/^>\s+/gm, '');

    // 7. Remove markdown list markers (*, -, +, 1.)
    clean = clean.replace(/^[\*\-\+]\s+/gm, '');
    clean = clean.replace(/^\d+\.\s+/gm, '');

    // 8. Remove formatting markers (bold, italic, strikethrough: **, *, __, _, ~~)
    clean = clean.replace(/(\*\*|__)(.*?)\1/g, '$2');
    clean = clean.replace(/(\*|_)(.*?)\1/g, '$2');
    clean = clean.replace(/~~(.*?)~~/g, '$1');

    // 9. Apply pronunciation dictionary
    for (const rule of this.pronunciations) {
      if (!rule.pattern || !rule.replacement) continue;
      const escapedPattern = rule.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const boundaryRegex = rule.wordBoundary
        ? `(?<=^|[^a-zA-Z0-9])${escapedPattern}(?=[^a-zA-Z0-9]|$)`
        : escapedPattern;
      const flags = rule.caseSensitive ? 'g' : 'gi';
      try {
        const re = new RegExp(boundaryRegex, flags);
        clean = clean.replace(re, rule.replacement);
      } catch (err) {
        console.warn(`[VoiceRuntimeManager] Invalid regex for pattern ${rule.pattern}:`, err);
      }
    }

    // 10. Normalize whitespace
    clean = clean.replace(/\s+/g, ' ').trim();
    return clean;
  }

  public isAvailable(): boolean {
    return fs.existsSync(this.pythonPath) && fs.existsSync(this.workerScriptPath);
  }

  private ensureWorker(): Promise<ChildProcess> {
    if (this.workerProcess && !this.workerProcess.killed) {
      return Promise.resolve(this.workerProcess);
    }

    if (!this.isAvailable()) {
      return Promise.reject(
        new Error(`Voice runtime not available. Missing python at ${this.pythonPath} or script at ${this.workerScriptPath}`)
      );
    }

    if (this.isSpawning) {
      return new Promise((resolve, reject) => {
        const interval = setInterval(() => {
          if (this.workerProcess && !this.workerProcess.killed) {
            clearInterval(interval);
            resolve(this.workerProcess);
          } else if (!this.isSpawning) {
            clearInterval(interval);
            reject(new Error('Voice worker spawn failed'));
          }
        }, 50);
      });
    }

    this.isSpawning = true;
    console.log(`[VoiceRuntimeManager] Spawning voice worker: ${this.pythonPath} ${this.workerScriptPath}`);

    const child = spawn(this.pythonPath, [this.workerScriptPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
        AURA_VOICE_RUNTIME: this.voiceHome,
      },
    });

    this.workerProcess = child;
    this.isSpawning = false;

    const rl = readline.createInterface({
      input: child.stdout!,
      crlfDelay: Infinity,
    });

    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed);
        const reqId = msg.reqId;
        if (reqId && this.pendingRequests.has(reqId)) {
          const { resolve, reject, timeout } = this.pendingRequests.get(reqId)!;
          clearTimeout(timeout);
          this.pendingRequests.delete(reqId);
          if (msg.status === 'ok') {
            resolve(msg);
          } else {
            reject(new Error(msg.error || 'Voice worker request failed'));
          }
        }
      } catch (err) {
        console.warn('[VoiceRuntimeManager] Error parsing stdout line:', trimmed, err);
      }
    });

    child.stderr?.on('data', (chunk) => {
      const text = chunk.toString().trim();
      if (text) {
        console.log(`[VoiceWorker]: ${text}`);
      }
    });

    child.on('error', (err) => {
      console.error('[VoiceRuntimeManager] Worker process error:', err);
      this.rejectAllPending('Voice worker process error: ' + err.message);
      this.workerProcess = null;
    });

    child.on('exit', (code, signal) => {
      console.warn(`[VoiceRuntimeManager] Worker process exited with code ${code}, signal ${signal}`);
      this.rejectAllPending(`Voice worker process exited with code ${code}`);
      this.workerProcess = null;
    });

    return Promise.resolve(child);
  }

  private sendCommand<T = any>(action: string, payload: Record<string, any> = {}, timeoutMs = 30000): Promise<T> {
    return new Promise(async (resolve, reject) => {
      try {
        const child = await this.ensureWorker();
        const reqId = `vr-${++this.reqCounter}-${Date.now()}`;

        const timeout = setTimeout(() => {
          if (this.pendingRequests.has(reqId)) {
            this.pendingRequests.delete(reqId);
            reject(new Error(`Voice worker request timed out after ${timeoutMs}ms for action: ${action}`));
          }
        }, timeoutMs);

        this.pendingRequests.set(reqId, { resolve, reject, timeout });

        const reqMsg = JSON.stringify({ action, reqId, ...payload }) + '\n';
        child.stdin!.write(reqMsg, 'utf-8');
      } catch (err) {
        reject(err);
      }
    });
  }

  private rejectAllPending(reason: string): void {
    for (const [id, req] of this.pendingRequests.entries()) {
      clearTimeout(req.timeout);
      req.reject(new Error(reason));
    }
    this.pendingRequests.clear();
  }

  public async getStatus(): Promise<VoiceStatus> {
    const available = this.isAvailable();
    if (!available) {
      return {
        available: false,
        ready: false,
        pythonPath: this.pythonPath,
        error: 'Voice environment or worker not found',
      };
    }

    try {
      const resp = await this.sendCommand<{ status: string; ttsLoaded?: boolean; sttLoaded?: boolean }>('status', {}, 5000);
      return {
        available: true,
        ready: resp.status === 'ok',
        ttsLoaded: resp.ttsLoaded,
        sttLoaded: resp.sttLoaded,
        pythonPath: this.pythonPath,
      };
    } catch (err: any) {
      return {
        available: true,
        ready: false,
        pythonPath: this.pythonPath,
        error: err.message || 'Worker not responding',
      };
    }
  }

  public async synthesize(rawText: string): Promise<{ audioBase64: string; format: string }> {
    const preparedText = this.prepareTtsText(rawText);
    if (!preparedText) {
      throw new Error('Prepared TTS text is empty');
    }

    const resp = await this.sendCommand<{ audioBase64: string; format: string }>('synthesize', { text: preparedText }, 30000);
    return {
      audioBase64: resp.audioBase64,
      format: resp.format || 'wav',
    };
  }

  public async transcribe(audioBase64: string, language?: string): Promise<{ text: string; language?: string; languageProbability?: number }> {
    if (!audioBase64) {
      throw new Error('Audio base64 data is empty');
    }

    const resp = await this.sendCommand<{ text: string; language?: string; languageProbability?: number }>(
      'transcribe',
      { audioBase64, language: language || 'en' },
      90000
    );

    return {
      text: resp.text || '',
      language: resp.language,
      languageProbability: resp.languageProbability,
    };
  }

  public async shutdown(): Promise<void> {
    if (this.workerProcess && !this.workerProcess.killed) {
      try {
        await this.sendCommand('shutdown', {}, 3000);
      } catch {
        // ignore shutdown timeouts
      }
      try {
        this.workerProcess.kill();
      } catch {
        // ignore
      }
      this.workerProcess = null;
    }
    this.rejectAllPending('Voice worker shut down');
  }
}

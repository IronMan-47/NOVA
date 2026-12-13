import { safeStorage } from 'electron';
import fs from 'fs';
import { resolveNovaDataFile } from '../appPaths';

export class McpCredentialStore {
  private static instance: McpCredentialStore;
  private filePath: string;
  private cache: Record<string, string> = {};
  private isLoaded = false;
  private inMemoryOnly = false;

  private constructor() {
    const isTest =
      process.env.VITEST === 'true' ||
      process.env.NODE_ENV === 'test' ||
      Boolean(process.env.VITEST);

    if (isTest) {
      this.inMemoryOnly = true;
    }

    this.filePath = resolveNovaDataFile('mcp_credentials.bin');
    this.load();
  }

  public static getInstance(): McpCredentialStore {
    if (!McpCredentialStore.instance) {
      McpCredentialStore.instance = new McpCredentialStore();
    }
    return McpCredentialStore.instance;
  }

  public setInMemoryMode(enabled: boolean): void {
    this.inMemoryOnly = enabled;
  }

  private isEncryptionAvailable(): boolean {
    return Boolean(
      safeStorage &&
        typeof safeStorage.isEncryptionAvailable === 'function' &&
        safeStorage.isEncryptionAvailable()
    );
  }

  private load(): void {
    if (this.isLoaded) return;
    if (this.inMemoryOnly) {
      this.isLoaded = true;
      return;
    }

    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath);
        if (this.isEncryptionAvailable()) {
          const decrypted = safeStorage.decryptString(raw);
          this.cache = JSON.parse(decrypted);
        } else {
          // Fail closed: Never load unencrypted credentials from disk in production
          console.warn(
            '[McpCredentialStore] safeStorage encryption unavailable. Refusing plaintext fallback.'
          );
          this.cache = {};
        }
      }
    } catch (err) {
      console.warn('[McpCredentialStore] Failed to decrypt credentials:', err);
      this.cache = {};
    }
    this.isLoaded = true;
  }

  private save(): void {
    if (this.inMemoryOnly) {
      return;
    }

    if (!this.isEncryptionAvailable()) {
      // Fail closed: Strictly prohibit writing plaintext secrets to disk
      console.error(
        '[McpCredentialStore] Security Policy Violation: safeStorage encryption unavailable. Plaintext disk fallback is strictly prohibited.'
      );
      throw new Error(
        'SECURITY_ERROR: Electron safeStorage encryption unavailable. Credentials cannot be persisted in plaintext.'
      );
    }

    try {
      const payload = JSON.stringify(this.cache);
      const encrypted = safeStorage.encryptString(payload);
      fs.writeFileSync(this.filePath, encrypted);
    } catch (err) {
      console.error('[McpCredentialStore] Failed to encrypt and save credentials:', err);
      throw err;
    }
  }

  public setCredential(key: string, value: string): void {
    this.load();
    this.cache[key] = value;
    this.save();
  }

  public getCredential(key: string): string | null {
    this.load();
    return this.cache[key] || null;
  }

  public getMaskedCredential(key: string): string {
    this.load();
    return this.cache[key] ? '••••••••' : '';
  }

  public removeCredential(key: string): boolean {
    this.load();
    if (key in this.cache) {
      delete this.cache[key];
      this.save();
      return true;
    }
    return false;
  }

  public hasCredential(key: string): boolean {
    this.load();
    return Boolean(this.cache[key]);
  }

  public clearAllCredentials(): void {
    this.cache = {};
    if (!this.inMemoryOnly && fs.existsSync(this.filePath)) {
      try {
        fs.unlinkSync(this.filePath);
      } catch {}
    }
  }
}

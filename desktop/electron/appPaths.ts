import fs from 'fs';
import path from 'path';

export interface AppPathResolution {
  activeHome: string;
  legacyAuraHome: string;
  migratedFiles: string[];
}

const KNOWN_USER_DATA_FILES = [
  'aura_settings.json',
  'profile.json',
  'mcp_credentials.bin',
  'mcp_servers.json',
];

function ensureDir(dirPath: string): void {
  if (!dirPath) return;
  try {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
  } catch {}
}

/**
 * Resolves NOVA's local data directory while non-destructively preserving and
 * migrating existing AURA user data (`%LOCALAPPDATA%\AURA\...`).
 *
 * Rules:
 * - Honors `NOVA_HOME` or legacy `AURA_HOME` env overrides cleanly.
 * - Never deletes `%LOCALAPPDATA%\AURA\` or any legacy user files.
 * - Copies missing known config/profile/credential files idempotently from
 *   legacy AURA storage into NOVA storage on first access so existing users
 *   keep settings, profiles, MCP servers, and encrypted OAuth credentials.
 */
export function resolveNovaHomeDir(): AppPathResolution {
  const localRoot = process.env.LOCALAPPDATA || process.env.APPDATA || '';
  const explicitOverride = process.env.NOVA_HOME || process.env.AURA_HOME;
  const legacyAuraHome = path.join(localRoot, 'AURA');
  const activeHome = explicitOverride || path.join(localRoot, 'NOVA');

  ensureDir(activeHome);

  const migratedFiles: string[] = [];

  if (!explicitOverride && legacyAuraHome && fs.existsSync(legacyAuraHome) && legacyAuraHome !== activeHome) {
    for (const fileName of KNOWN_USER_DATA_FILES) {
      const legacyFile = path.join(legacyAuraHome, fileName);
      const novaFile = path.join(activeHome, fileName);
      try {
        if (fs.existsSync(legacyFile) && !fs.existsSync(novaFile)) {
          fs.copyFileSync(legacyFile, novaFile);
          migratedFiles.push(fileName);
        }
      } catch {
        // Non-fatal: consumers can still read fallback file directly
      }
    }
  }

  return {
    activeHome,
    legacyAuraHome,
    migratedFiles,
  };
}

/**
 * Resolves a data file path inside NOVA home, falling back to legacy AURA
 * home if the file only exists there and copy-migration was skipped/blocked.
 */
export function resolveNovaDataFile(fileName: string): string {
  const explicitOverride = Boolean(process.env.NOVA_HOME || process.env.AURA_HOME);
  const { activeHome, legacyAuraHome } = resolveNovaHomeDir();
  const preferredPath = path.join(activeHome, fileName);
  if (fs.existsSync(preferredPath) || explicitOverride) {
    return preferredPath;
  }

  const legacyPath = path.join(legacyAuraHome, fileName);
  if (fs.existsSync(legacyPath)) {
    try {
      fs.copyFileSync(legacyPath, preferredPath);
      return preferredPath;
    } catch {
      return legacyPath;
    }
  }

  return preferredPath;
}

/**
 * Ordered voice runtime directories checked when discovering faster-whisper & Piper.
 * Preserves existing `%LOCALAPPDATA%\AURA\voice-runtime` seamlessly while
 * supporting `%LOCALAPPDATA%\NOVA\voice-runtime` and local workspace `voice-worker/.venv`.
 */
export function getVoiceRuntimeCandidates(): string[] {
  const localRoot = process.env.LOCALAPPDATA || process.env.APPDATA || '';
  const candidates: string[] = [];

  if (process.env.NOVA_VOICE_RUNTIME) candidates.push(process.env.NOVA_VOICE_RUNTIME);
  if (process.env.AURA_VOICE_RUNTIME) candidates.push(process.env.AURA_VOICE_RUNTIME);

  // Project / bundled voice-worker folder (dev & packaged extraResources)
  candidates.push(path.resolve(process.cwd(), 'voice-worker'));
  if ((process as any).resourcesPath) {
    candidates.push(path.join((process as any).resourcesPath, 'voice-worker'));
    candidates.push(path.join((process as any).resourcesPath, 'voice-runtime'));
  }

  if (localRoot) {
    candidates.push(path.join(localRoot, 'NOVA', 'voice-runtime'));
    candidates.push(path.join(localRoot, 'AURA', 'voice-runtime'));
  }

  return Array.from(new Set(candidates.filter(Boolean)));
}

/**
 * Checks non-destructively whether a legacy AURA installation directory exists
 * with an existing user profile or settings file.
 */
export function hasLegacyAuraUserData(): boolean {
  const localRoot = process.env.LOCALAPPDATA || process.env.APPDATA || '';
  const explicitOverride = process.env.NOVA_HOME || process.env.AURA_HOME;
  if (explicitOverride) {
    return false;
  }
  const legacyDir = path.join(localRoot, 'AURA');
  if (!fs.existsSync(legacyDir)) {
    return false;
  }
  return (
    fs.existsSync(path.join(legacyDir, 'profile.json')) ||
    fs.existsSync(path.join(legacyDir, 'aura_settings.json'))
  );
}

/**
 * AURA — Milestone 5.0 & 5.1: Application Aliases & Process Identity Registry
 * 
 * Maps common user queries and colloquial names to canonical application patterns
 * and trusted process names for safe, graceful closing.
 */

export interface AliasDefinition {
  canonicalName: string;
  aliases: string[];
  processNames: string[];
  supportsClose: boolean;
}

export const COMMON_APPLICATION_ALIASES: AliasDefinition[] = [
  {
    canonicalName: 'Spotify',
    aliases: ['spotify', 'spotify music'],
    processNames: ['Spotify'],
    supportsClose: true,
  },
  {
    canonicalName: 'Visual Studio Code',
    aliases: ['vscode', 'vs code', 'visual studio code', 'code editor', 'code'],
    processNames: ['Code'],
    supportsClose: true,
  },
  {
    canonicalName: 'Google Chrome',
    aliases: ['chrome', 'google chrome'],
    processNames: ['chrome'],
    supportsClose: true,
  },
  {
    canonicalName: 'Microsoft Edge',
    aliases: ['edge', 'microsoft edge', 'ms edge'],
    processNames: ['msedge'],
    supportsClose: true,
  },
  {
    canonicalName: 'Calculator',
    aliases: ['calculator', 'calc'],
    processNames: ['CalculatorApp', 'Calculator'],
    supportsClose: true,
  },
  {
    canonicalName: 'Notepad',
    aliases: ['notepad'],
    processNames: ['Notepad'],
    supportsClose: true,
  },
  {
    canonicalName: 'Discord',
    aliases: ['discord'],
    processNames: ['Discord'],
    supportsClose: true,
  },
  {
    canonicalName: 'Postman',
    aliases: ['postman'],
    processNames: ['Postman'],
    supportsClose: true,
  },
  {
    canonicalName: 'Excel',
    aliases: ['excel', 'microsoft excel', 'ms excel'],
    processNames: ['EXCEL'],
    supportsClose: true,
  },
  {
    canonicalName: 'Word',
    aliases: ['word', 'microsoft word', 'ms word'],
    processNames: ['WINWORD'],
    supportsClose: true,
  },
  {
    canonicalName: 'PowerPoint',
    aliases: ['powerpoint', 'ppt', 'microsoft powerpoint'],
    processNames: ['POWERPNT'],
    supportsClose: true,
  },
  {
    canonicalName: 'OneNote',
    aliases: ['onenote', 'microsoft onenote'],
    processNames: ['ONENOTE', 'OneNoteM'],
    supportsClose: true,
  },
  {
    canonicalName: 'Command Prompt',
    aliases: ['cmd', 'command prompt', 'terminal'],
    processNames: ['cmd'],
    supportsClose: true,
  },
  {
    canonicalName: 'Windows PowerShell',
    aliases: ['powershell', 'pwsh', 'windows powershell'],
    processNames: ['powershell', 'pwsh'],
    supportsClose: true,
  },
  {
    canonicalName: 'File Explorer',
    aliases: ['file explorer', 'explorer', 'files'],
    processNames: ['explorer'],
    supportsClose: false, // Protected: Explorer should never be closed
  },
  {
    canonicalName: 'VLC media player',
    aliases: ['vlc', 'vlc media player', 'vlc player'],
    processNames: ['vlc'],
    supportsClose: true,
  },
  {
    canonicalName: 'MongoDB Compass',
    aliases: ['mongodb compass', 'mongodb', 'compass'],
    processNames: ['MongoDBCompass', 'MongoDB Compass'],
    supportsClose: true,
  },
  {
    canonicalName: 'Git Bash',
    aliases: ['git bash', 'git'],
    processNames: ['mintty', 'bash'],
    supportsClose: true,
  },
];

/**
 * Protected Windows system processes and assistant process names that AURA must NEVER close.
 * Note: AURA is also protected at runtime by verifying current process PID (process.pid) and process tree.
 */
export const PROTECTED_SYSTEM_PROCESSES = new Set([
  'nova',
  'aura',
  'explorer',
  'svchost',
  'csrss',
  'services',
  'lsass',
  'smss',
  'wininit',
  'winlogon',
  'dwm',
  'taskhostw',
  'spoolsv',
  'runtimebroker',
  'searchhost',
  'startmenuexperiencehost',
  'shellexperiencehost',
  'lockapp',
  'system',
  'idle',
]);

/**
 * Normalizes text for matching:
 * - Lowercase
 * - Trims whitespace
 * - Strips punctuation like quotes, dots, dashes
 * - Collapses consecutive spaces
 */
export function normalizeAppName(name: string): string {
  if (!name) return '';
  return name
    .toLowerCase()
    .replace(/[._\-,'"\(\)]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Finds all aliases associated with a specific canonical or display name.
 */
export function getAliasesForName(displayName: string): string[] {
  const norm = normalizeAppName(displayName);
  for (const item of COMMON_APPLICATION_ALIASES) {
    if (normalizeAppName(item.canonicalName) === norm || norm.includes(normalizeAppName(item.canonicalName))) {
      return [...item.aliases];
    }
  }
  return [];
}

/**
 * Retrieves trusted process names associated with an application display name.
 * Milestone 5.2 hardening: Never guesses process names from display names.
 * Fails closed by returning an empty array if identity cannot be verified.
 */
export function getProcessNamesForName(displayName: string): string[] {
  const norm = normalizeAppName(displayName);
  for (const item of COMMON_APPLICATION_ALIASES) {
    if (normalizeAppName(item.canonicalName) === norm || norm.includes(normalizeAppName(item.canonicalName))) {
      return [...item.processNames];
    }
  }
  return [];
}

/**
 * Checks whether an application is permitted to be gracefully closed.
 * Milestone 5.2 hardening: Defaults to false (Fail-closed). Only allows closing
 * when a verified, trusted application-to-process mapping exists.
 */
export function isAppCloseSupported(displayName: string): boolean {
  const norm = normalizeAppName(displayName);
  for (const item of COMMON_APPLICATION_ALIASES) {
    if (normalizeAppName(item.canonicalName) === norm || norm.includes(normalizeAppName(item.canonicalName))) {
      return item.supportsClose;
    }
  }
  return false; // Fail-closed: unsupported unless explicitly verified
}

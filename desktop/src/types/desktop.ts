/**
 * AURA — Milestone 5.0 & 5.1: Controlled Windows Application Launching & Graceful Closing
 * Type definitions for application discovery, aliasing, launch, and close operations.
 */

export type AppLocationType =
  | 'user_start_menu'
  | 'system_start_menu'
  | 'desktop'
  | 'windows_store_app';

export type AppLaunchMechanism = 'shortcut' | 'packaged_app';

export interface DiscoveredApplication {
  /** Canonical unique identifier (e.g. "app_spotify", "app_google_chrome") */
  id: string;
  /** Clean display name (e.g. "Spotify", "Google Chrome") */
  displayName: string;
  /** Normalized lowercase string for matching (e.g. "spotify", "google chrome") */
  normalizedName: string;
  /** Primary launch mechanism */
  launchMechanism: AppLaunchMechanism;
  /** Full filesystem path to the verified .lnk shortcut (for shortcut launches) */
  shortcutPath?: string;
  /** AppUserModelID for Windows Store / Packaged applications (e.g. "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify") */
  aumid?: string;
  /** File extension if shortcut (e.g. ".lnk" or ".appref-ms") */
  extension?: string;
  /** Discovery source directory / platform category */
  locationType: AppLocationType;
  /** Registered aliases matching this application */
  aliases: string[];
  /** Known executable process names (e.g. ["Spotify", "Code", "chrome"]) */
  knownProcessNames?: string[];
  /** Milestone 5.3: Canonical verified executable path (internal to main process) */
  trustedExecutablePath?: string;
  /** Milestone 5 Final: Package root directory for packaged apps (internal to main process) */
  targetPackageFolder?: string;
  /** Milestone 5.3: Process identity source ('shortcut_target' | 'packaged_manifest' | 'alias_registry') */
  processIdentitySource?: 'shortcut_target' | 'packaged_manifest' | 'alias_registry';
  /** Whether this application can be closed gracefully via CloseMainWindow / WM_CLOSE */
  supportsGracefulClose?: boolean;
  /** Transient flag indicating if currently detected as running */
  isRunning?: boolean;
  /** Timestamp of discovery */
  discoveredAt: number;
}

export type AppLaunchResultStatus =
  | 'LAUNCHED'
  | 'NOT_FOUND'
  | 'AMBIGUOUS'
  | 'FAILED'
  | 'UNSUPPORTED';

export type AppCloseResultStatus =
  | 'CLOSED'
  | 'CLOSE_REQUESTED'
  | 'NOT_RUNNING'
  | 'AMBIGUOUS'
  | 'FAILED'
  | 'UNSUPPORTED'
  | 'NOT_FOUND';

export interface AppCandidate {
  id: string;
  displayName: string;
  windowTitle?: string;
}

export interface AppLaunchResult {
  operationId: string;
  appId?: string;
  displayName?: string;
  requestedQuery: string;
  requestedTime: number;
  status: AppLaunchResultStatus;
  message: string;
  candidates?: AppCandidate[];
  error?: string;
}

export interface AppCloseResult {
  operationId: string;
  appId?: string;
  displayName?: string;
  requestedQuery: string;
  requestedTime: number;
  status: AppCloseResultStatus;
  message: string;
  candidates?: AppCandidate[];
  runningInstances?: Array<{ pid: number; title?: string }>;
  error?: string;
}

export type CommandIntentType =
  | 'OPEN_APPLICATION'
  | 'CLOSE_APPLICATION'
  | 'MULTIPLE_TARGETS'
  | 'BULK_OPERATION'
  | 'VAGUE_TARGET'
  | 'NONE';

export interface ParsedCommand {
  isCommand: boolean;
  intent: CommandIntentType;
  targetApp?: string;
  targets?: string[];
  rawQuery: string;
  rejectionReason?: string;
}

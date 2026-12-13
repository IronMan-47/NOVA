import type { UserPersonalProfile, PreferredLanguageCode } from './personalContext';

export type OllamaInstallState = 'available' | 'service_not_running' | 'not_detected';

export type OllamaReadinessLevel =
  | 'fully_ready'
  | 'chat_only_ready'
  | 'models_missing'
  | 'ollama_unavailable';

export interface ModelRequirementStatus {
  name: string;
  role: string;
  requiredFor: 'chat' | 'vision';
  required: boolean;
  installed: boolean;
  sizeBytes?: number;
  pullCommand: string;
  description: string;
}

export interface OllamaReadinessReport {
  checkedAt: number;
  endpoint: string;
  installState: OllamaInstallState;
  reachable: boolean;
  ollamaVersion?: string;
  executableDetected: boolean;
  executablePath?: string;
  statusDetail: string;
  readinessLevel: OllamaReadinessLevel;
  chatReady: boolean;
  visionReady: boolean;
  fullyReady: boolean;
  requiredModels: ModelRequirementStatus[];
  installedModelNames: string[];
  downloadUrl: string;
}

export interface OnboardingStateSnapshot {
  needsOnboarding: boolean;
  onboardingCompleted: boolean;
  hasExistingProfile: boolean;
  isMigratedFromAura: boolean;
  profile: UserPersonalProfile;
  preferredLanguage: PreferredLanguageCode;
  autoSpokenResponses: boolean;
}

export interface CompleteOnboardingPayload {
  profile: UserPersonalProfile;
  preferredLanguage?: PreferredLanguageCode;
  autoSpokenResponses?: boolean;
}

export interface ModelPullProgressEvent {
  modelName: string;
  status: string;
  completed?: number;
  total?: number;
  percent?: number;
  done?: boolean;
  cancelled?: boolean;
  error?: string;
}

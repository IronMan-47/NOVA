import fs from 'fs';
import { UserPersonalProfile, DEFAULT_EMPTY_PROFILE } from '../src/types/personalContext';
import { resolveNovaDataFile } from './appPaths';

export class PersonalProfileManager {
  private static instance: PersonalProfileManager;
  private filePath: string;

  private constructor() {
    this.filePath = resolveNovaDataFile('profile.json');
  }

  public static getInstance(): PersonalProfileManager {
    if (!PersonalProfileManager.instance) {
      PersonalProfileManager.instance = new PersonalProfileManager();
    }
    return PersonalProfileManager.instance;
  }

  public hasSavedProfile(): boolean {
    try {
      if (!fs.existsSync(this.filePath)) return false;
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      return Boolean(parsed && typeof parsed.name === 'string' && parsed.name.trim().length > 0);
    } catch {
      return false;
    }
  }

  public getProfile(): UserPersonalProfile {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return { ...DEFAULT_EMPTY_PROFILE, ...parsed };
        }
      }
    } catch {
      console.warn('[PersonalProfileManager] Failed to read profile file.');
    }
    return { ...DEFAULT_EMPTY_PROFILE };
  }

  public saveProfile(profile: UserPersonalProfile): boolean {
    try {
      const normalized: UserPersonalProfile = {
        ...DEFAULT_EMPTY_PROFILE,
        ...profile,
        name: typeof profile?.name === 'string' ? profile.name.trim().slice(0, 120) : '',
        role: typeof profile?.role === 'string' ? profile.role.trim().slice(0, 160) : '',
        institution: typeof profile?.institution === 'string' ? profile.institution.trim().slice(0, 160) : '',
        lastUpdated: Date.now(),
      };
      fs.writeFileSync(this.filePath, JSON.stringify(normalized, null, 2), 'utf-8');
      return true;
    } catch {
      console.error('[PersonalProfileManager] Failed to persist local profile file.');
      return false;
    }
  }
}

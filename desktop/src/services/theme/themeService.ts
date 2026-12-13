export type AuraThemeId = 'gold' | 'cyan' | 'violet' | 'ice';
export type CursorReactivityMode = 'reactive' | 'magnetic' | 'off';

export interface AuraTheme {
  id: AuraThemeId;
  name: string;
  description: string;
  primaryColor: string;
  secondaryColor: string;
  previewGradient: string;
}

export const AURA_THEMES: AuraTheme[] = [
  {
    id: 'gold',
    name: 'Gold Reactor',
    description: 'Cinematic NOVA core with luminous golden rays and cyan arc highlights.',
    primaryColor: '#F59E0B',
    secondaryColor: '#06B6D4',
    previewGradient: 'linear-gradient(135deg, #F59E0B 0%, #D97706 60%, #06B6D4 100%)',
  },
  {
    id: 'cyan',
    name: 'Arc Cyan',
    description: 'Pure high-energy arc reactor with vibrant electric cyan and sapphire arcs.',
    primaryColor: '#00F0FF',
    secondaryColor: '#3B82F6',
    previewGradient: 'linear-gradient(135deg, #00F0FF 0%, #0284C7 60%, #3B82F6 100%)',
  },
  {
    id: 'violet',
    name: 'Violet Nebula',
    description: 'Cosmic deep-space purple with magenta energy pulses and nebula glow.',
    primaryColor: '#A855F7',
    secondaryColor: '#EC4899',
    previewGradient: 'linear-gradient(135deg, #A855F7 0%, #7C3AED 60%, #EC4899 100%)',
  },
  {
    id: 'ice',
    name: 'Ice Blue',
    description: 'Crisp arctic crystalline frost with silver and cold plasma accents.',
    primaryColor: '#38BDF8',
    secondaryColor: '#E2E8F0',
    previewGradient: 'linear-gradient(135deg, #38BDF8 0%, #0284C7 60%, #E2E8F0 100%)',
  },
];

const THEME_STORAGE_KEY = 'aura_theme_id';
const NOVA_THEME_STORAGE_KEY = 'nova_theme_id';
const CURSOR_MODE_STORAGE_KEY = 'nova_cursor_mode';

class ThemeService {
  private static instance: ThemeService;
  private currentThemeId: AuraThemeId = 'gold';
  private currentCursorMode: CursorReactivityMode = 'reactive';
  private listeners: Set<(themeId: AuraThemeId) => void> = new Set();
  private cursorListeners: Set<(mode: CursorReactivityMode) => void> = new Set();

  private constructor() {
    this.loadSavedTheme();
  }

  public static getInstance(): ThemeService {
    if (!ThemeService.instance) {
      ThemeService.instance = new ThemeService();
    }
    return ThemeService.instance;
  }

  private loadSavedTheme() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const saved = (window.localStorage.getItem(NOVA_THEME_STORAGE_KEY) ||
          window.localStorage.getItem(THEME_STORAGE_KEY)) as AuraThemeId;
        if (saved && AURA_THEMES.some((t) => t.id === saved)) {
          this.currentThemeId = saved;
        }
        const savedCursor = window.localStorage.getItem(CURSOR_MODE_STORAGE_KEY) as CursorReactivityMode;
        if (savedCursor === 'reactive' || savedCursor === 'magnetic' || savedCursor === 'off') {
          this.currentCursorMode = savedCursor;
        }
      }
    } catch {
      this.currentThemeId = 'gold';
      this.currentCursorMode = 'reactive';
    }
    this.applyThemeToDOM(this.currentThemeId);
  }

  public getTheme(): AuraThemeId {
    return this.currentThemeId;
  }

  public getThemeDetails(themeId?: AuraThemeId): AuraTheme {
    const id = themeId || this.currentThemeId;
    return AURA_THEMES.find((t) => t.id === id) || AURA_THEMES[0];
  }

  public getCursorMode(): CursorReactivityMode {
    return this.currentCursorMode;
  }

  public setCursorMode(mode: CursorReactivityMode) {
    if (mode !== 'reactive' && mode !== 'magnetic' && mode !== 'off') return;
    this.currentCursorMode = mode;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(CURSOR_MODE_STORAGE_KEY, mode);
      }
    } catch {}
    this.cursorListeners.forEach((listener) => listener(mode));
  }

  public subscribeCursorMode(listener: (mode: CursorReactivityMode) => void): () => void {
    this.cursorListeners.add(listener);
    return () => {
      this.cursorListeners.delete(listener);
    };
  }

  public setTheme(themeId: AuraThemeId) {
    if (!AURA_THEMES.some((t) => t.id === themeId)) return;
    this.currentThemeId = themeId;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
        window.localStorage.setItem(NOVA_THEME_STORAGE_KEY, themeId);
      }
    } catch {}
    this.applyThemeToDOM(themeId);
    this.listeners.forEach((listener) => listener(themeId));
  }

  private applyThemeToDOM(themeId: AuraThemeId) {
    if (typeof document === 'undefined') return;
    document.documentElement.setAttribute('data-theme', themeId);
    document.body.classList.remove('theme-gold', 'theme-cyan', 'theme-violet', 'theme-ice');
    document.body.classList.add(`theme-${themeId}`);
  }

  public subscribe(listener: (themeId: AuraThemeId) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const themeService = ThemeService.getInstance();

import { useState, useEffect } from 'react';
import {
  themeService,
  AuraThemeId,
  AuraTheme,
  AURA_THEMES,
  CursorReactivityMode,
} from './themeService';

export type { CursorReactivityMode };

export function useTheme(): {
  themeId: AuraThemeId;
  theme: AuraTheme;
  themes: AuraTheme[];
  setTheme: (id: AuraThemeId) => void;
  cursorMode: CursorReactivityMode;
  setCursorMode: (mode: CursorReactivityMode) => void;
} {
  const [themeId, setThemeId] = useState<AuraThemeId>(themeService.getTheme());
  const [cursorMode, setCursorMode] = useState<CursorReactivityMode>(themeService.getCursorMode());

  useEffect(() => {
    const unsubTheme = themeService.subscribe((newThemeId) => {
      setThemeId(newThemeId);
    });
    const unsubCursor = themeService.subscribeCursorMode((newMode) => {
      setCursorMode(newMode);
    });
    return () => {
      unsubTheme();
      unsubCursor();
    };
  }, []);

  return {
    themeId,
    theme: themeService.getThemeDetails(themeId),
    themes: AURA_THEMES,
    setTheme: (id: AuraThemeId) => themeService.setTheme(id),
    cursorMode,
    setCursorMode: (mode: CursorReactivityMode) => themeService.setCursorMode(mode),
  };
}

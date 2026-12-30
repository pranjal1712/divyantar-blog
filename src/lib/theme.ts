import {useEffect, useState} from 'react';

export type ThemeMode = 'daylight' | 'dusk';

const STORAGE_KEY = 'divyantar-theme';
const THEME_EVENT = 'divyantar:theme-change';

export function getThemeMode(): ThemeMode {
  if (typeof window === 'undefined') return 'daylight';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'dusk') return 'dusk';
  } catch {
    // ignore storage failures
  }
  return 'daylight';
}

export function applyThemeMode(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (mode === 'dusk') {
    root.classList.add('dusk', 'dark');
  } else {
    root.classList.remove('dusk', 'dark');
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', '#0B0C28');
  }
}

export function setThemeMode(mode: ThemeMode): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // ignore storage failures
    }
    applyThemeMode(mode);
    window.dispatchEvent(new CustomEvent<ThemeMode>(THEME_EVENT, {detail: mode}));
  }
}

export function useThemeMode(): {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
} {
  const [mode, setLocalMode] = useState<ThemeMode>(() => getThemeMode());

  useEffect(() => {
    applyThemeMode(mode);
    const onTheme = (e: Event) => {
      const custom = e as CustomEvent<ThemeMode>;
      if (custom.detail === 'daylight' || custom.detail === 'dusk') {
        setLocalMode(custom.detail);
      }
    };
    window.addEventListener(THEME_EVENT, onTheme);
    return () => window.removeEventListener(THEME_EVENT, onTheme);
  }, [mode]);

  return {
    mode,
    setMode: (next) => {
      setLocalMode(next);
      setThemeMode(next);
    },
    toggleMode: () => {
      const next: ThemeMode = mode === 'daylight' ? 'dusk' : 'daylight';
      setLocalMode(next);
      setThemeMode(next);
    },
  };
}

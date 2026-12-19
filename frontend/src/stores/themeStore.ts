import { create } from 'zustand';

export type ThemeMode = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'groupsync-theme';

function getSavedTheme(): ThemeMode | null {
  if (typeof window === 'undefined') return null;
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved === 'light' || saved === 'dark' || saved === 'system') {
    return saved;
  }
  return null;
}

interface ThemeState {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  applyProfileMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: getSavedTheme() ?? 'system',
  setMode: (mode) => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, mode);
    }
    set({ mode });
  },
  applyProfileMode: (mode) => {
    if (!getSavedTheme()) set({ mode });
  },
  toggleMode: () => {
    const current = get().mode;
    const systemIsDark =
      current === 'system' &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    const next: ThemeMode = current === 'dark' || systemIsDark ? 'light' : 'dark';
    get().setMode(next);
  },
}));

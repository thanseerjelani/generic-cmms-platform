import { create } from 'zustand';

import { getThemeMode, saveThemeMode } from '../lib/storage/secure-store';

export type ThemeMode = 'light' | 'dark';

interface ThemeState {
  mode: ThemeMode;
  isHydrated: boolean;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  hydrateTheme: () => Promise<void>;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: 'light',
  isHydrated: false,
  setTheme: (mode) => {
    set({ mode });
    void saveThemeMode(mode);
  },
  toggleTheme: () => {
    const next: ThemeMode = get().mode === 'dark' ? 'light' : 'dark';
    set({ mode: next });
    void saveThemeMode(next);
  },
  hydrateTheme: async () => {
    const saved = await getThemeMode();
    set({ mode: saved ?? 'light', isHydrated: true });
  },
}));

/**
 * UI Store — manages client-side UI preferences:
 * - Theme (light | dark | system) with persistence in localStorage
 * - Sidebar collapsed state
 */
import { create } from 'zustand';

export type Theme = 'light' | 'dark' | 'system';

interface UIState {
  theme: Theme;
  sidebarOpen: boolean;
  breadcrumbLabels: Record<string, string>;
  setTheme: (theme: Theme) => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setBreadcrumbLabel: (key: string, label: string) => void;
}

const THEME_STORAGE_KEY = 'cmms_theme';

function getInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY) as Theme | null;
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved;
    }
  } catch {
    // localStorage may be unavailable in some test/runtime environments
  }
  return 'light';
}

export function applyTheme(theme: Theme) {
  if (typeof window === 'undefined') return;
  const root = document.documentElement;
  const isDark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  if (isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

export const useUIStore = create<UIState>((set) => ({
  theme: getInitialTheme(),
  sidebarOpen: true,
  breadcrumbLabels: {},
  setTheme: (theme: Theme) => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Persist best-effort; theme still applies in-memory
    }
    applyTheme(theme);
    set({ theme });
  },
  toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
  setSidebarOpen: (open: boolean) => set({ sidebarOpen: open }),
  setBreadcrumbLabel: (key: string, label: string) =>
    set((state) => ({
      breadcrumbLabels: { ...state.breadcrumbLabels, [key]: label },
    })),
}));

// Initialize theme on script evaluation
if (typeof window !== 'undefined') {
  applyTheme(getInitialTheme());

  // Listen to system preference changes
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    const current = useUIStore.getState().theme;
    if (current === 'system') {
      applyTheme('system');
    }
  });
}

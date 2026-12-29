import { useThemeStore, type ThemeMode } from '../store/theme.store';

/**
 * Centralized Design System Theme Tokens.
 *
 * Industrial Adaptive Telemetry:
 * - Crisp, high-contrast, tactile shop-floor aesthetic.
 * - Dual-theme support: Daylight (Light) and Low-Light Plant Floor (Dark).
 * - Minimum 16px typography on body text.
 * - Minimum 48px interactive touch targets.
 */
const LIGHT_COLORS = {
  // Primary Action (Strong industrial blue)
  primary: '#2563EB',
  primaryPressed: '#1D4ED8',
  primaryText: '#FFFFFF',
  primaryLight: '#EFF6FF',
  primaryBorder: '#BFDBFE',

  // Surfaces & Canvas (Crisp dark text on light background)
  background: '#F8FAFC',
  card: '#FFFFFF',
  cardBorder: '#E2E8F0',
  cardBorderSubtle: '#F1F5F9',

  // Typography
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',

  // Semantic Statuses
  danger: '#DC2626',
  dangerBg: '#FEF2F2',
  dangerBorder: '#FECACA',
  dangerText: '#991B1B',

  warning: '#D97706',
  warningBg: '#FFFBEB',
  warningBorder: '#FDE68A',
  warningText: '#92400E',

  success: '#16A34A',
  successBg: '#ECFDF5',
  successBorder: '#A7F3D0',
  successText: '#065F46',

  neutralBadgeBg: '#F1F5F9',
  neutralBadgeBorder: '#E2E8F0',
  neutralBadgeText: '#334155',
} as const;

const DARK_COLORS: Record<keyof typeof LIGHT_COLORS, string> = {
  // Primary Action (High-contrast telemetry blue for dark surfaces)
  primary: '#3B82F6',
  primaryPressed: '#2563EB',
  primaryText: '#FFFFFF',
  primaryLight: '#172554',
  primaryBorder: '#1D4ED8',

  // Surfaces & Canvas (Low-light plant floor carbon/slate)
  background: '#0B1120',
  card: '#111827',
  cardBorder: '#1E293B',
  cardBorderSubtle: '#172033',

  // Typography
  textPrimary: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',

  // Semantic Statuses
  danger: '#F87171',
  dangerBg: '#2A1215',
  dangerBorder: '#7F1D1D',
  dangerText: '#FCA5A5',

  warning: '#FBBF24',
  warningBg: '#271D0B',
  warningBorder: '#78350F',
  warningText: '#FDE68A',

  success: '#4ADE80',
  successBg: '#0B2618',
  successBorder: '#14532D',
  successText: '#86EFAC',

  neutralBadgeBg: '#1E293B',
  neutralBadgeBorder: '#334155',
  neutralBadgeText: '#CBD5E1',
};

const BASE_THEME = {

  fontSize: {
    xs: 12,
    sm: 14,
    base: 16,
    md: 18,
    lg: 20,
    xl: 24,
    xxl: 28,
  },

  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    xxl: 24,
    xxxl: 32,
  },

  borderRadius: {
    xs: 4,
    sm: 6,
    md: 10,
    lg: 14,
    xl: 18,
    full: 9999,
  },

  dimensions: {
    minTouchTarget: 48,
    buttonHeight: 50,
    inputHeight: 48,
  },

  shadows: {
    card: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 3,
      elevation: 2,
    },
    button: {
      shadowColor: '#2563EB',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.18,
      shadowRadius: 4,
      elevation: 3,
    },
  },
} as const;

export interface Theme {
  mode: ThemeMode;
  isDark: boolean;
  colors: Record<keyof typeof LIGHT_COLORS, string>;
  fontSize: typeof BASE_THEME.fontSize;
  spacing: typeof BASE_THEME.spacing;
  borderRadius: typeof BASE_THEME.borderRadius;
  dimensions: typeof BASE_THEME.dimensions;
  shadows: typeof BASE_THEME.shadows;
}

export const LIGHT_THEME: Theme = {
  mode: 'light',
  isDark: false,
  colors: LIGHT_COLORS,
  ...BASE_THEME,
};

export const DARK_THEME: Theme = {
  mode: 'dark',
  isDark: true,
  colors: DARK_COLORS,
  ...BASE_THEME,
};

export const THEME: Theme = LIGHT_THEME;

export function getTheme(mode: ThemeMode): Theme {
  return mode === 'dark' ? DARK_THEME : LIGHT_THEME;
}

export function useAppTheme(): Theme {
  const mode = useThemeStore((state) => state.mode);
  return mode === 'dark' ? DARK_THEME : LIGHT_THEME;
}

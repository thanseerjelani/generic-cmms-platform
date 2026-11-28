/**
 * Centralized Design System Theme Tokens.
 *
 * Industrial Adaptive Telemetry:
 * - Crisp, high-contrast, tactile shop-floor aesthetic.
 * - Minimum 16px typography on body text.
 * - Minimum 48px interactive touch targets.
 * - Subtle elevation, clean 1px borders, and soft icon containers.
 */
export const THEME = {
  colors: {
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
  },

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

export type Theme = typeof THEME;

import type { ReactNode } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { THEME, useAppTheme, type Theme } from '../../constants/theme';

export type BadgeTone = 'primary' | 'success' | 'warning' | 'danger' | 'neutral';

export interface BadgeColorTokens {
  bg: string;
  border: string;
  text: string;
}

function getToneMap(theme: Theme): Record<BadgeTone, BadgeColorTokens> {
  return {
    primary: {
      bg: theme.colors.primaryLight,
      border: theme.colors.primaryBorder,
      text: theme.colors.primary,
    },
    success: {
      bg: theme.colors.successBg,
      border: theme.colors.successBorder,
      text: theme.colors.successText,
    },
    warning: {
      bg: theme.colors.warningBg,
      border: theme.colors.warningBorder,
      text: theme.colors.warningText,
    },
    danger: {
      bg: theme.colors.dangerBg,
      border: theme.colors.dangerBorder,
      text: theme.colors.dangerText,
    },
    neutral: {
      bg: theme.colors.neutralBadgeBg,
      border: theme.colors.neutralBadgeBorder,
      text: theme.colors.neutralBadgeText,
    },
  };
}

interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  colors?: BadgeColorTokens;
  mono?: boolean;
  leftIcon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}

export function Badge({
  label,
  tone = 'neutral',
  colors,
  mono = false,
  leftIcon,
  style,
  textStyle,
}: BadgeProps) {
  const theme = useAppTheme();
  const palette = colors ?? getToneMap(theme)[tone];

  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: palette.bg, borderColor: palette.border },
        style,
      ]}
    >
      {leftIcon}
      <Text
        style={[
          styles.text,
          { color: palette.text },
          mono && styles.mono,
          textStyle,
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: THEME.borderRadius.xs,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  text: {
    fontSize: 11,
    fontWeight: '700',
  },
  mono: {
    fontFamily: 'monospace',
  },
});

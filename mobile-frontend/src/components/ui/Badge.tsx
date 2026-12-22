import type { ReactNode } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { THEME } from '../../constants/theme';

export type BadgeTone = 'primary' | 'success' | 'warning' | 'danger' | 'neutral';

export interface BadgeColorTokens {
  bg: string;
  border: string;
  text: string;
}

const TONE_MAP: Record<BadgeTone, BadgeColorTokens> = {
  primary: {
    bg: THEME.colors.primaryLight,
    border: THEME.colors.primaryBorder,
    text: THEME.colors.primary,
  },
  success: {
    bg: THEME.colors.successBg,
    border: THEME.colors.successBorder,
    text: THEME.colors.successText,
  },
  warning: {
    bg: THEME.colors.warningBg,
    border: THEME.colors.warningBorder,
    text: THEME.colors.warningText,
  },
  danger: {
    bg: THEME.colors.dangerBg,
    border: THEME.colors.dangerBorder,
    text: THEME.colors.dangerText,
  },
  neutral: {
    bg: THEME.colors.neutralBadgeBg,
    border: THEME.colors.neutralBadgeBorder,
    text: THEME.colors.neutralBadgeText,
  },
};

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
  const palette = colors ?? TONE_MAP[tone];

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

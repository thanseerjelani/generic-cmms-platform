import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  type TouchableOpacityProps,
  View,
} from 'react-native';

import { THEME } from '../../constants/theme';

export interface ButtonProps extends TouchableOpacityProps {
  title: string;
  variant?: 'primary' | 'secondary' | 'outline' | 'destructive';
  size?: 'md' | 'lg';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  title,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  disabled = false,
  leftIcon,
  rightIcon,
  style,
  ...props
}) => {
  const isButtonDisabled = disabled || isLoading;

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      disabled={isButtonDisabled}
      style={[
        styles.base,
        styles[variant],
        styles[size],
        isButtonDisabled && styles.disabled,
        style,
      ]}
      {...props}
    >
      {isLoading ? (
        <ActivityIndicator
          size="small"
          color={variant === 'outline' ? THEME.colors.primary : THEME.colors.primaryText}
        />
      ) : (
        <View style={styles.content}>
          {leftIcon && <View style={styles.leftIconContainer}>{leftIcon}</View>}
          <Text
            style={[
              styles.textBase,
              styles[`${variant}Text`],
              styles[`${size}Text`],
            ]}
          >
            {title}
          </Text>
          {rightIcon && <View style={styles.rightIconContainer}>{rightIcon}</View>}
        </View>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  base: {
    borderRadius: THEME.borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    paddingHorizontal: THEME.spacing.lg,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  leftIconContainer: {
    marginRight: THEME.spacing.sm,
  },
  rightIconContainer: {
    marginLeft: THEME.spacing.sm,
  },

  // Variants
  primary: {
    backgroundColor: THEME.colors.primary,
    ...THEME.shadows.button,
  },
  secondary: {
    backgroundColor: THEME.colors.card,
    borderWidth: 1.5,
    borderColor: THEME.colors.cardBorder,
    ...THEME.shadows.card,
  },
  outline: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderColor: THEME.colors.primary,
  },
  destructive: {
    backgroundColor: THEME.colors.danger,
    ...THEME.shadows.button,
  },
  disabled: {
    opacity: 0.5,
    elevation: 0,
    shadowOpacity: 0,
  },

  // Sizes - both satisfy >= 48px touch target rule
  md: {
    minHeight: THEME.dimensions.minTouchTarget,
    paddingVertical: THEME.spacing.sm,
  },
  lg: {
    minHeight: THEME.dimensions.buttonHeight,
    paddingVertical: THEME.spacing.md,
  },

  // Typography - minimum 16px per rule, no all-caps
  textBase: {
    fontWeight: '700',
    fontSize: THEME.fontSize.base,
  },
  primaryText: {
    color: THEME.colors.primaryText,
  },
  secondaryText: {
    color: THEME.colors.textPrimary,
  },
  outlineText: {
    color: THEME.colors.primary,
  },
  destructiveText: {
    color: THEME.colors.primaryText,
  },
  mdText: {
    fontSize: THEME.fontSize.base,
  },
  lgText: {
    fontSize: THEME.fontSize.md,
  },
});

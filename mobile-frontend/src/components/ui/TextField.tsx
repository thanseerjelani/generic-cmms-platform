import { type ComponentRef, type ReactNode, forwardRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  TouchableOpacity,
  View,
} from 'react-native';

import { THEME } from '../../constants/theme';

export type TextInputInstance = ComponentRef<typeof TextInput>;

export interface TextFieldProps extends TextInputProps {
  label?: string;
  error?: string;
  isPassword?: boolean;
  leftIcon?: ReactNode;
}

export const TextField = forwardRef<TextInputInstance, TextFieldProps>(
  ({ label, error, isPassword = false, leftIcon, style, onFocus, onBlur, ...props }, ref) => {
    const [isSecure, setIsSecure] = useState(isPassword);
    const [isFocused, setIsFocused] = useState(false);

    return (
      <View style={styles.container}>
        {label ? <Text style={styles.label}>{label}</Text> : null}
        <View
          style={[
            styles.inputWrapper,
            isFocused && styles.inputFocused,
            Boolean(error) && styles.inputError,
          ]}
        >
          {leftIcon ? <View style={styles.leftIconWrap}>{leftIcon}</View> : null}
          <TextInput
            ref={ref}
            style={[styles.input, style]}
            placeholderTextColor={THEME.colors.textMuted}
            secureTextEntry={isSecure}
            autoCapitalize="none"
            onFocus={(e) => {
              setIsFocused(true);
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setIsFocused(false);
              onBlur?.(e);
            }}
            {...props}
          />
          {isPassword ? (
            <TouchableOpacity
              onPress={() => setIsSecure((prev) => !prev)}
              style={styles.visibilityToggle}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              activeOpacity={0.7}
            >
              <Text style={styles.visibilityToggleText}>
                {isSecure ? 'Show' : 'Hide'}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
      </View>
    );
  }
);

TextField.displayName = 'TextField';

const styles = StyleSheet.create({
  container: {
    marginBottom: THEME.spacing.md,
    width: '100%',
  },
  label: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
    marginBottom: 6,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: THEME.colors.cardBorder,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: THEME.colors.background,
    paddingHorizontal: THEME.spacing.md,
    minHeight: 52,
  },
  inputFocused: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.card,
  },
  inputError: {
    borderColor: THEME.colors.danger,
    backgroundColor: THEME.colors.dangerBg,
  },
  input: {
    flex: 1,
    minHeight: 50,
    fontSize: THEME.fontSize.base,
    color: THEME.colors.textPrimary,
  },
  leftIconWrap: {
    marginRight: THEME.spacing.sm,
  },
  visibilityToggle: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: THEME.borderRadius.sm,
    backgroundColor: THEME.colors.neutralBadgeBg,
  },
  visibilityToggleText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textSecondary,
  },
  errorText: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.dangerText,
    marginTop: 4,
    fontWeight: '600',
  },
});

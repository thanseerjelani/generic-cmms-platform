import {
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { THEME, useAppTheme } from '../../constants/theme';
import { Icon } from './Icon';

interface SearchInputProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  onClear?: () => void;
  containerStyle?: StyleProp<ViewStyle>;
}

export function SearchInput({
  value,
  onChangeText,
  placeholder = 'Search...',
  onClear,
  containerStyle,
}: SearchInputProps) {
  const theme = useAppTheme();
  return (
    <View
      style={[
        styles.wrap,
        {
          borderColor: theme.colors.cardBorder,
          backgroundColor: theme.colors.background,
        },
        containerStyle,
      ]}
    >
      <Icon name="search" size={16} color={theme.colors.textMuted} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.textMuted}
        style={[styles.input, { color: theme.colors.textPrimary }]}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
      />
      {value.length > 0 ? (
        <TouchableOpacity
          onPress={() => {
            if (onClear) {
              onClear();
            } else {
              onChangeText('');
            }
          }}
          style={styles.clearBtn}
        >
          <Text style={[styles.clearBtnText, { color: theme.colors.primary }]}>Clear</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    minHeight: 44,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: THEME.colors.background,
    paddingHorizontal: THEME.spacing.md,
  },
  input: {
    flex: 1,
    height: 42,
    fontSize: THEME.fontSize.sm,
    color: THEME.colors.textPrimary,
  },
  clearBtn: {
    paddingHorizontal: THEME.spacing.xs,
    paddingVertical: 4,
  },
  clearBtnText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.primary,
  },
});

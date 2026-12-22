import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { DialogModal } from '../../../components/ui/DialogModal';
import { Icon } from '../../../components/ui/Icon';
import { THEME } from '../../../constants/theme';

export interface DropdownOption<T extends string> {
  value: T;
  label: string;
}

interface SelectDropdownProps<T extends string> {
  label: string;
  value: T;
  options: Array<DropdownOption<T>>;
  onChange: (value: T) => void;
}

export function SelectDropdown<T extends string>({
  label,
  value,
  options,
  onChange,
}: SelectDropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const selected = options.find((opt) => opt.value === value) ?? options[0];

  return (
    <>
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label ?? ''}`}
        style={styles.trigger}
      >
        <Text style={styles.triggerText} numberOfLines={1}>
          {selected?.label}
        </Text>
        <Icon name="chevronDown" size={14} color={THEME.colors.textSecondary} />
      </TouchableOpacity>

      <DialogModal
        visible={open}
        onClose={() => setOpen(false)}
        cardStyle={styles.sheet}
      >
        <Text style={styles.sheetTitle}>{label}</Text>
        <View style={styles.optionList}>
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <TouchableOpacity
                key={opt.value || '__ALL__'}
                activeOpacity={0.8}
                onPress={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                style={[styles.optionRow, isSelected && styles.optionRowSelected]}
              >
                <Text style={[styles.optionText, isSelected && styles.optionTextSelected]}>
                  {opt.label}
                </Text>
                {isSelected ? (
                  <Icon name="check" size={16} color={THEME.colors.primary} />
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>
      </DialogModal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flex: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.xs,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: THEME.colors.background,
    paddingHorizontal: THEME.spacing.sm,
    paddingVertical: THEME.spacing.xs,
  },
  triggerText: {
    flex: 1,
    fontSize: THEME.fontSize.xs,
    fontWeight: '600',
    color: THEME.colors.textPrimary,
  },
  sheet: {
    borderRadius: THEME.borderRadius.lg,
    padding: THEME.spacing.lg,
    gap: THEME.spacing.sm,
  },
  sheetTitle: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '800',
    color: THEME.colors.textPrimary,
    marginBottom: THEME.spacing.xs,
  },
  optionList: {
    gap: THEME.spacing.xs,
  },
  optionRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: THEME.spacing.md,
  },
  optionRowSelected: {
    backgroundColor: THEME.colors.primaryLight,
    borderColor: THEME.colors.primaryBorder,
  },
  optionText: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '600',
    color: THEME.colors.textPrimary,
  },
  optionTextSelected: {
    color: THEME.colors.primary,
    fontWeight: '700',
  },
});

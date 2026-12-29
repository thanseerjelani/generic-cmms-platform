import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { Icon } from '../../../components/ui/Icon';
import { THEME } from '../../../constants/theme';

interface PinnedPaginationBarProps {
  page: number;
  pageSize: number;
  total: number;
  isFetching?: boolean;
  onPageChange: (page: number) => void;
}

export function PinnedPaginationBar({
  page,
  pageSize,
  total,
  isFetching = false,
  onPageChange,
}: PinnedPaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1) return null;

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  const canPrev = page > 1 && !isFetching;
  const canNext = page < totalPages && !isFetching;

  return (
    <View style={styles.bar}>
      <Text style={styles.rangeText}>
        {start}–{end} of {total}
      </Text>

      <View style={styles.controlsRow}>
        <TouchableOpacity
          onPress={() => canPrev && onPageChange(page - 1)}
          disabled={!canPrev}
          style={[styles.navBtn, !canPrev && styles.navBtnDisabled]}
        >
          <Icon
            name="chevronLeft"
            size={14}
            color={canPrev ? THEME.colors.textPrimary : THEME.colors.textMuted}
          />
          <Text style={[styles.navText, !canPrev && styles.navTextDisabled]}>
            Prev
          </Text>
        </TouchableOpacity>

        <View style={styles.pagePill}>
          {isFetching ? (
            <ActivityIndicator size="small" color={THEME.colors.primary} />
          ) : (
            <Text style={styles.pageText}>
              {page} / {totalPages}
            </Text>
          )}
        </View>

        <TouchableOpacity
          onPress={() => canNext && onPageChange(page + 1)}
          disabled={!canNext}
          style={[styles.navBtn, !canNext && styles.navBtnDisabled]}
        >
          <Text style={[styles.navText, !canNext && styles.navTextDisabled]}>
            Next
          </Text>
          <Icon
            name="chevronRight"
            size={14}
            color={canNext ? THEME.colors.textPrimary : THEME.colors.textMuted}
          />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: THEME.colors.card,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.cardBorder,
    paddingHorizontal: THEME.spacing.lg,
    paddingVertical: THEME.spacing.sm,
  },
  rangeText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '600',
    color: THEME.colors.textSecondary,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.xs,
  },
  navBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: THEME.spacing.md,
    height: 36,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    backgroundColor: THEME.colors.background,
  },
  navBtnDisabled: {
    opacity: 0.45,
  },
  navText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  navTextDisabled: {
    color: THEME.colors.textMuted,
  },
  pagePill: {
    minWidth: 48,
    paddingHorizontal: THEME.spacing.sm,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageText: {
    fontSize: THEME.fontSize.xs,
    fontFamily: 'monospace',
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
});

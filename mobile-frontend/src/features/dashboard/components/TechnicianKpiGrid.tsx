import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { Icon, type IconName } from '../../../components/ui/Icon';
import { THEME, useAppTheme } from '../../../constants/theme';

export type TechnicianQueueTab =
  | 'READY'
  | 'IN_PROGRESS'
  | 'OVERDUE'
  | 'ON_HOLD'
  | 'COMPLETED'
  | 'ALL';

interface TechnicianKpiGridProps {
  activeTab: TechnicianQueueTab;
  inProgressCount: number;
  readyCount: number;
  overdueCount: number;
  completedCount: number;
  onSelectTab: (tab: TechnicianQueueTab) => void;
}

export const TechnicianKpiGrid: React.FC<TechnicianKpiGridProps> = ({
  activeTab,
  inProgressCount,
  readyCount,
  overdueCount,
  completedCount,
  onSelectTab,
}) => {
  const theme = useAppTheme();
  const cards: Array<{
    id: TechnicianQueueTab;
    label: string;
    subLabel: string;
    count: number;
    icon: IconName;
    accentColor: string;
    activeBg: string;
    activeBorder: string;
    idleHighlight?: { bg: string; border: string };
    valueColor?: string;
  }> = [
    {
      id: 'READY',
      label: 'Ready to Do',
      subLabel: 'Waiting',
      count: readyCount,
      icon: 'clipboard',
      accentColor: theme.colors.primary,
      activeBg: theme.colors.primaryLight,
      activeBorder: theme.colors.primary,
    },
    {
      id: 'IN_PROGRESS',
      label: 'In Progress',
      subLabel: 'Active now',
      count: inProgressCount,
      icon: 'play',
      accentColor: theme.colors.primary,
      activeBg: theme.colors.primaryLight,
      activeBorder: theme.colors.primary,
    },
    {
      id: 'OVERDUE',
      label: 'Overdue',
      subLabel: overdueCount > 0 ? 'Needs attention' : 'All caught up',
      count: overdueCount,
      icon: 'alert',
      accentColor: theme.colors.danger,
      activeBg: theme.colors.dangerBg,
      activeBorder: theme.colors.danger,
      idleHighlight:
        overdueCount > 0
          ? { bg: theme.colors.dangerBg, border: theme.colors.dangerBorder }
          : undefined,
      valueColor: overdueCount > 0 ? theme.colors.danger : theme.colors.textPrimary,
    },
    {
      id: 'COMPLETED',
      label: 'Done',
      subLabel: 'Finished',
      count: completedCount,
      icon: 'check',
      accentColor: theme.colors.success,
      activeBg: theme.colors.successBg,
      activeBorder: theme.colors.success,
    },
  ];

  return (
    <View style={styles.grid}>
      {cards.map((card) => {
        const isActive = activeTab === card.id;
        return (
          <TouchableOpacity
            key={card.id}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityState={{ selected: isActive }}
            onPress={() => onSelectTab(card.id)}
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.card,
                borderColor: theme.colors.cardBorder,
              },
              card.idleHighlight && !isActive
                ? {
                    borderColor: card.idleHighlight.border,
                    backgroundColor: card.idleHighlight.bg,
                  }
                : null,
              isActive && {
                borderColor: card.activeBorder,
                backgroundColor: card.activeBg,
                borderWidth: 2,
              },
            ]}
          >
            <View style={styles.topRow}>
              <Text style={[styles.label, { color: theme.colors.textSecondary }]} numberOfLines={1}>
                {card.label}
              </Text>
              {isActive ? (
                <View style={[styles.activeDot, { backgroundColor: card.accentColor }]} />
              ) : (
                <Icon name={card.icon} size={15} color={card.accentColor} />
              )}
            </View>
            <View style={styles.bottomRow}>
              <Text
                style={[
                  styles.value,
                  { color: card.valueColor ?? theme.colors.textPrimary },
                ]}
              >
                {card.count}
              </Text>
              <Text
                style={[
                  styles.subLabel,
                  { color: theme.colors.textMuted },
                  isActive && { color: card.accentColor, fontWeight: '700' },
                ]}
                numberOfLines={1}
              >
                {isActive ? 'Viewing' : card.subLabel}
              </Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.md,
  },
  card: {
    width: '48.5%',
    flexGrow: 1,
    minHeight: 70,
    backgroundColor: THEME.colors.card,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1.5,
    borderColor: THEME.colors.cardBorder,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    justifyContent: 'space-between',
    ...THEME.shadows.card,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.xs,
  },
  label: {
    flex: 1,
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textSecondary,
  },
  activeDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  value: {
    fontSize: THEME.fontSize.lg,
    fontWeight: '800',
    color: THEME.colors.textPrimary,
    fontFamily: 'monospace',
  },
  bottomRow: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: THEME.spacing.xs,
  },
  subLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: THEME.colors.textMuted,
  },
});

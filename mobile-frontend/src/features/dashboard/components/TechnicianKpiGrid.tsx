import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { Icon, type IconName } from '../../../components/ui/Icon';
import { THEME } from '../../../constants/theme';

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
  const cards: Array<{
    id: TechnicianQueueTab;
    label: string;
    count: number;
    icon: IconName;
    accentColor: string;
    activeBg: string;
    activeBorder: string;
    valueColor?: string;
  }> = [
    {
      id: 'READY',
      label: 'Ready to Do',
      count: readyCount,
      icon: 'clipboard',
      accentColor: THEME.colors.primary,
      activeBg: THEME.colors.primaryLight,
      activeBorder: THEME.colors.primary,
    },
    {
      id: 'IN_PROGRESS',
      label: 'In Progress',
      count: inProgressCount,
      icon: 'play',
      accentColor: THEME.colors.primary,
      activeBg: THEME.colors.primaryLight,
      activeBorder: THEME.colors.primary,
    },
    {
      id: 'OVERDUE',
      label: 'Overdue',
      count: overdueCount,
      icon: 'alert',
      accentColor: THEME.colors.danger,
      activeBg: THEME.colors.dangerBg,
      activeBorder: THEME.colors.danger,
      valueColor: overdueCount > 0 ? THEME.colors.danger : THEME.colors.textPrimary,
    },
    {
      id: 'COMPLETED',
      label: 'Done',
      count: completedCount,
      icon: 'check',
      accentColor: THEME.colors.success,
      activeBg: THEME.colors.successBg,
      activeBorder: THEME.colors.success,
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
              isActive && {
                borderColor: card.activeBorder,
                backgroundColor: card.activeBg,
              },
            ]}
          >
            <View style={styles.topRow}>
              <Text style={styles.label} numberOfLines={1}>
                {card.label}
              </Text>
              <Icon name={card.icon} size={15} color={card.accentColor} />
            </View>
            <Text style={[styles.value, card.valueColor ? { color: card.valueColor } : null]}>
              {card.count}
            </Text>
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
    marginBottom: THEME.spacing.sm,
  },
  card: {
    width: '48.5%',
    flexGrow: 1,
    minHeight: 68,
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
  value: {
    marginTop: 2,
    fontSize: THEME.fontSize.lg,
    fontWeight: '800',
    color: THEME.colors.textPrimary,
    fontFamily: 'monospace',
  },
});

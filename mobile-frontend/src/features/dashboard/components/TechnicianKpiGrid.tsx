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
      accentColor: THEME.colors.primary,
      activeBg: THEME.colors.primaryLight,
      activeBorder: THEME.colors.primary,
    },
    {
      id: 'IN_PROGRESS',
      label: 'In Progress',
      subLabel: 'Active now',
      count: inProgressCount,
      icon: 'play',
      accentColor: THEME.colors.primary,
      activeBg: THEME.colors.primaryLight,
      activeBorder: THEME.colors.primary,
    },
    {
      id: 'OVERDUE',
      label: 'Overdue',
      subLabel: overdueCount > 0 ? 'Needs attention' : 'All caught up',
      count: overdueCount,
      icon: 'alert',
      accentColor: THEME.colors.danger,
      activeBg: THEME.colors.dangerBg,
      activeBorder: THEME.colors.danger,
      idleHighlight:
        overdueCount > 0
          ? { bg: THEME.colors.dangerBg, border: THEME.colors.dangerBorder }
          : undefined,
      valueColor: overdueCount > 0 ? THEME.colors.danger : THEME.colors.textPrimary,
    },
    {
      id: 'COMPLETED',
      label: 'Done',
      subLabel: 'Finished',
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
              <Text style={styles.label} numberOfLines={1}>
                {card.label}
              </Text>
              {isActive ? (
                <View style={[styles.activeDot, { backgroundColor: card.accentColor }]} />
              ) : (
                <Icon name={card.icon} size={15} color={card.accentColor} />
              )}
            </View>
            <View style={styles.bottomRow}>
              <Text style={[styles.value, card.valueColor ? { color: card.valueColor } : null]}>
                {card.count}
              </Text>
              <Text
                style={[
                  styles.subLabel,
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

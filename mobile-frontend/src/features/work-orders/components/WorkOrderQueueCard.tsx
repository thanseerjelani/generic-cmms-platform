import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Icon } from '../../../components/ui/Icon';
import { THEME, useAppTheme, type Theme } from '../../../constants/theme';
import type { WorkOrderSummary } from '../types/workOrder.types';
import {
  formatCleanTaskTitle,
  formatWorkOrderDueLabel,
  getPriorityBadgeColors,
  getStatusBadgeColors,
  getStatusLabel,
  isWorkOrderOverdue,
} from '../utils/workOrderStatus';

interface WorkOrderQueueCardProps {
  workOrder: WorkOrderSummary;
  todayStartMs: number;
  canStartWork: boolean;
  isSubmitting: boolean;
  isBusyElsewhere: boolean;
  onPrimaryAction: (wo: WorkOrderSummary) => void;
  onPressCard: (wo: WorkOrderSummary) => void;
}

function getLeftAccentColor(wo: WorkOrderSummary, overdue: boolean, theme: Theme): string {
  if (overdue) return theme.colors.danger;
  switch (wo.status) {
    case 'ON_HOLD':
      return theme.colors.warning;
    case 'COMPLETED':
    case 'VERIFIED':
    case 'CLOSED':
      return theme.colors.success;
    case 'CANCELLED':
      return theme.colors.textMuted;
    default:
      return theme.colors.primary;
  }
}

export const WorkOrderQueueCard: React.FC<WorkOrderQueueCardProps> = ({
  workOrder,
  todayStartMs,
  canStartWork,
  isSubmitting,
  isBusyElsewhere,
  onPrimaryAction,
  onPressCard,
}) => {
  const theme = useAppTheme();
  const overdue = isWorkOrderOverdue(workOrder, todayStartMs);
  const statusColors = getStatusBadgeColors(workOrder.status, theme);
  const priorityColors = getPriorityBadgeColors(workOrder.priority, theme);
  const assignmentLabel =
    workOrder.active_assignment?.assignee_type === 'TEAM' ? 'Team Job' : 'Direct';
  const needsApproval =
    (workOrder.status === 'OPEN' || workOrder.status === 'ASSIGNED') &&
    workOrder.requires_approval &&
    !workOrder.approved_at;

  const canDirectStart =
    (workOrder.status === 'OPEN' || workOrder.status === 'ASSIGNED') &&
    canStartWork &&
    (!workOrder.requires_approval || Boolean(workOrder.approved_at));
  const canResume = workOrder.status === 'ON_HOLD' && canStartWork;
  const isInProgress = workOrder.status === 'IN_PROGRESS';

  const actionTitle = (() => {
    if (canDirectStart) return 'Start Work';
    if (isInProgress) return 'Continue Work';
    if (canResume) return 'Resume Work';
    return 'View Details';
  })();

  const actionVariant = canDirectStart || isInProgress || canResume ? 'primary' : 'outline';
  const leftAccentColor = getLeftAccentColor(workOrder, overdue, theme);
  const machineName = workOrder.asset_name || workOrder.asset_id;
  const cleanTitle = formatCleanTaskTitle(workOrder.title, workOrder.asset_name);

  return (
    <TouchableOpacity
      activeOpacity={0.92}
      onPress={() => onPressCard(workOrder)}
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.card,
          borderColor: theme.colors.cardBorder,
          borderLeftColor: leftAccentColor,
        },
        overdue && {
          borderColor: theme.colors.dangerBorder,
          backgroundColor: theme.isDark ? '#1A1116' : '#FFFBFB',
        },
      ]}
    >
      {/* Top Row: WO # on left, key status/priority on right */}
      <View style={styles.topRow}>
        <Text style={[styles.woNumber, { color: theme.colors.textMuted }]}>
          {workOrder.work_order_number}
        </Text>

        <View style={styles.rightBadges}>
          {overdue ? (
            <Badge
              label="OVERDUE"
              tone="danger"
              leftIcon={<Icon name="alert" size={11} color={theme.colors.dangerText} />}
              textStyle={styles.compactBadgeText}
            />
          ) : (
            <Badge label={getStatusLabel(workOrder.status)} colors={statusColors} />
          )}
          <Badge label={workOrder.priority} colors={priorityColors} />
        </View>
      </View>

      {/* Machine Name & Clean Task Title */}
      <Text style={[styles.machineTitle, { color: theme.colors.textPrimary }]} numberOfLines={1}>
        {machineName}
      </Text>
      <Text style={[styles.taskTitle, { color: theme.colors.textSecondary }]} numberOfLines={2}>
        {cleanTitle}
      </Text>

      {/* Single Clean Meta Line */}
      <View style={styles.metaRow}>
        <Text
          style={[
            styles.metaText,
            { color: theme.colors.textMuted },
            overdue && { color: theme.colors.danger, fontWeight: '700' },
          ]}
        >
          Due: {formatWorkOrderDueLabel(workOrder.due_at, workOrder.source_type)}
        </Text>
        <Text style={[styles.metaDot, { color: theme.colors.textMuted }]}>·</Text>
        <Text style={[styles.metaText, { color: theme.colors.textMuted }]}>{assignmentLabel}</Text>
        {needsApproval ? (
          <>
            <Text style={[styles.metaDot, { color: theme.colors.textMuted }]}>·</Text>
            <Text style={[styles.approvalText, { color: theme.colors.warning }]}>
              Needs Approval
            </Text>
          </>
        ) : null}
      </View>

      <Button
        title={actionTitle}
        variant={actionVariant}
        size="md"
        isLoading={isSubmitting}
        disabled={isBusyElsewhere}
        onPress={() => onPrimaryAction(workOrder)}
        rightIcon={
          <Icon
            name="chevronRight"
            size={16}
            color={actionVariant === 'primary' ? THEME.colors.primaryText : THEME.colors.primary}
          />
        }
        style={styles.ctaButton}
      />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: THEME.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderLeftWidth: 4,
    borderColor: THEME.colors.cardBorder,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
    ...THEME.shadows.card,
  },
  cardOverdue: {
    borderColor: THEME.colors.dangerBorder,
    backgroundColor: '#FFFDFD',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.sm,
    marginBottom: 8,
  },
  woNumber: {
    fontFamily: 'monospace',
    fontSize: THEME.fontSize.xs,
    fontWeight: '800',
    color: THEME.colors.primary,
  },
  rightBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  compactBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  machineTitle: {
    fontSize: THEME.fontSize.base,
    fontWeight: '800',
    color: THEME.colors.textPrimary,
    marginBottom: 2,
  },
  taskTitle: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '500',
    color: THEME.colors.textSecondary,
    lineHeight: 20,
    marginBottom: 8,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: THEME.spacing.md,
  },
  metaText: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textMuted,
  },
  metaDot: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textMuted,
  },
  overdueDateText: {
    color: THEME.colors.danger,
    fontWeight: '700',
  },
  approvalText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.warningText,
  },
  ctaButton: {
    width: '100%',
  },
});

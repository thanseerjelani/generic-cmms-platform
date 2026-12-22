import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Icon } from '../../../components/ui/Icon';
import { THEME } from '../../../constants/theme';
import type { WorkOrderSummary } from '../types/workOrder.types';
import {
  formatDateTime,
  formatSourceLabel,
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

export const WorkOrderQueueCard: React.FC<WorkOrderQueueCardProps> = ({
  workOrder,
  todayStartMs,
  canStartWork,
  isSubmitting,
  isBusyElsewhere,
  onPrimaryAction,
  onPressCard,
}) => {
  const overdue = isWorkOrderOverdue(workOrder, todayStartMs);
  const statusColors = getStatusBadgeColors(workOrder.status);
  const priorityColors = getPriorityBadgeColors(workOrder.priority);
  const assignmentLabel =
    workOrder.active_assignment?.assignee_type === 'TEAM' ? 'Team Job' : 'Assigned to You';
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

  return (
    <TouchableOpacity
      activeOpacity={0.92}
      onPress={() => onPressCard(workOrder)}
      style={[styles.card, overdue && styles.cardOverdue]}
    >
      <View style={styles.badgeRow}>
        <Text style={styles.woNumber}>{workOrder.work_order_number}</Text>

        <Badge label={getStatusLabel(workOrder.status)} colors={statusColors} />
        <Badge label={workOrder.priority} colors={priorityColors} />

        {overdue ? (
          <Badge
            label="OVERDUE"
            tone="danger"
            leftIcon={<Icon name="alert" size={11} color={THEME.colors.dangerText} />}
            textStyle={styles.compactBadgeText}
          />
        ) : null}

        {needsApproval ? (
          <Badge
            label="Waiting Approval"
            tone="warning"
            textStyle={styles.compactBadgeText}
          />
        ) : null}
      </View>

      <Text style={styles.title}>{workOrder.title}</Text>

      <View style={styles.metaList}>
        <Text style={styles.metaText}>
          Machine:{' '}
          <Text style={styles.metaStrong}>
            {workOrder.asset_name || workOrder.asset_id}
          </Text>
          {workOrder.asset_code ? ` (${workOrder.asset_code})` : ''}
        </Text>
        <Text style={styles.metaText}>
          Due: {formatDateTime(workOrder.due_at)} · {assignmentLabel} ·{' '}
          {formatSourceLabel(workOrder.source_type)}
        </Text>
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
    borderColor: THEME.colors.cardBorder,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
    ...THEME.shadows.card,
  },
  cardOverdue: {
    borderColor: THEME.colors.dangerBorder,
    borderWidth: 1.5,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  woNumber: {
    fontFamily: 'monospace',
    fontSize: THEME.fontSize.xs,
    fontWeight: '800',
    color: THEME.colors.primary,
    marginRight: 2,
  },
  compactBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  title: {
    fontSize: THEME.fontSize.base,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
    marginBottom: 6,
  },
  metaList: {
    gap: 2,
    marginBottom: THEME.spacing.md,
  },
  metaText: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textSecondary,
  },
  metaStrong: {
    color: THEME.colors.textPrimary,
    fontWeight: '700',
  },
  ctaButton: {
    width: '100%',
  },
});

import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { DialogModal } from '../../../components/ui/DialogModal';
import { Icon } from '../../../components/ui/Icon';
import { THEME, useAppTheme } from '../../../constants/theme';
import { useAuthStore } from '../../../store/auth.store';
import { useWorkOrdersListQuery } from '../../work-orders/hooks/useWorkOrderQueries';
import type { WorkOrderSummary } from '../../work-orders/types/workOrder.types';
import { formatCleanTaskTitle } from '../../work-orders/utils/workOrderStatus';

interface OverdueWorkOrdersModalProps {
  todayStartMs: number;
  overdueCutoffIso: string;
  canReadWorkOrders: boolean;
  onOpenWorkOrder: (wo: WorkOrderSummary) => void;
}

function formatOverdueAge(dueIso: string): string {
  const dueMs = new Date(dueIso).getTime();
  if (Number.isNaN(dueMs)) return 'Overdue';
  const diffHours = Math.max(1, Math.floor((Date.now() - dueMs) / (1000 * 60 * 60)));
  if (diffHours < 24) return `${diffHours}h overdue`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d overdue`;
}

export function OverdueWorkOrdersModal({
  todayStartMs,
  overdueCutoffIso,
  canReadWorkOrders,
  onOpenWorkOrder,
}: OverdueWorkOrdersModalProps) {
  const theme = useAppTheme();
  const { user, overdueDismissedForUserId, dismissOverdueModal } = useAuthStore();

  const isDismissed = Boolean(user?.id && overdueDismissedForUserId === user.id);

  const overdueQuery = useWorkOrdersListQuery(
    {
      statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'],
      due_to: overdueCutoffIso,
      page: 1,
      page_size: 50,
    },
    Boolean(user?.id) && canReadWorkOrders && !isDismissed
  );

  const overdueItems = useMemo<WorkOrderSummary[]>(() => {
    const items = overdueQuery.data?.items ?? [];
    return items
      .filter((wo) => wo.due_at && new Date(wo.due_at).getTime() < todayStartMs)
      .sort((a, b) => new Date(a.due_at!).getTime() - new Date(b.due_at!).getTime());
  }, [overdueQuery.data?.items, todayStartMs]);

  const isOpen = Boolean(user?.id) && canReadWorkOrders && !isDismissed && overdueItems.length > 0;

  const handleDismiss = () => {
    if (user?.id) {
      dismissOverdueModal(user.id);
    }
  };

  if (!isOpen) return null;

  return (
    <DialogModal visible={isOpen} onClose={handleDismiss} cardStyle={styles.card}>
      {/* Clean Header */}
      <View style={styles.header}>
        <View
          style={[
            styles.iconBox,
            {
              backgroundColor: theme.colors.dangerBg,
              borderColor: theme.colors.dangerBorder,
            },
          ]}
        >
          <Icon name="alert" size={18} color={theme.colors.danger} />
        </View>
        <View style={styles.headerTextCol}>
          <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
            Overdue Tasks ({overdueItems.length})
          </Text>
          <Text style={[styles.subtitle, { color: theme.colors.textMuted }]}>
            Tap a task below to start or continue.
          </Text>
        </View>
      </View>

      {/* Compact List */}
      <ScrollView style={styles.listScroll} contentContainerStyle={styles.listContent}>
        {overdueItems.map((wo, idx) => {
          const isInProgress = wo.status === 'IN_PROGRESS';
          const machineName = wo.asset_name || wo.asset_code || wo.asset_id;
          const taskTitle = formatCleanTaskTitle(wo.title, wo.asset_name);

          return (
            <View
              key={wo.id}
              style={[
                styles.row,
                idx > 0 && [styles.rowDivider, { borderTopColor: theme.colors.cardBorderSubtle }],
              ]}
            >
              <View style={styles.rowInfo}>
                <View style={styles.rowMeta}>
                  <Text style={[styles.woNumber, { color: theme.colors.textMuted }]}>
                    {wo.work_order_number}
                  </Text>
                  {wo.due_at ? (
                    <Badge
                      label={formatOverdueAge(wo.due_at)}
                      tone="danger"
                      mono
                      textStyle={styles.ageText}
                    />
                  ) : null}
                </View>

                <Text style={[styles.machineTitle, { color: theme.colors.textPrimary }]} numberOfLines={1}>
                  {machineName}
                </Text>
                <Text style={[styles.woTitle, { color: theme.colors.textSecondary }]} numberOfLines={1}>
                  {taskTitle}
                </Text>
              </View>

              <Button
                title={isInProgress ? 'Continue' : 'Open'}
                variant="primary"
                size="md"
                onPress={() => {
                  handleDismiss();
                  onOpenWorkOrder(wo);
                }}
                style={styles.actionBtn}
              />
            </View>
          );
        })}
      </ScrollView>

      {/* Footer */}
      <View style={styles.footer}>
        <Button title="Dismiss for Now" variant="secondary" size="md" onPress={handleDismiss} />
      </View>
    </DialogModal>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 0,
    overflow: 'hidden',
    maxHeight: '78%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.md,
    backgroundColor: THEME.colors.dangerBg,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.dangerBorder,
    paddingHorizontal: THEME.spacing.lg,
    paddingVertical: THEME.spacing.md,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.dangerBorder,
    backgroundColor: THEME.colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextCol: {
    flex: 1,
    gap: 1,
  },
  title: {
    fontSize: THEME.fontSize.base,
    fontWeight: '800',
    color: THEME.colors.textPrimary,
  },
  subtitle: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textSecondary,
  },
  listScroll: {
    maxHeight: 360,
  },
  listContent: {
    paddingHorizontal: THEME.spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.md,
    paddingVertical: THEME.spacing.md,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: THEME.colors.cardBorderSubtle,
  },
  rowInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  rowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  woNumber: {
    fontFamily: 'monospace',
    fontSize: 11,
    fontWeight: '800',
    color: THEME.colors.primary,
  },
  ageText: {
    fontSize: 10,
    fontWeight: '700',
  },
  machineTitle: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '800',
    color: THEME.colors.textPrimary,
  },
  woTitle: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textMuted,
  },
  actionBtn: {
    minHeight: 40,
    paddingHorizontal: THEME.spacing.md,
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: THEME.colors.cardBorder,
    backgroundColor: THEME.colors.background,
    paddingHorizontal: THEME.spacing.lg,
    paddingVertical: THEME.spacing.md,
  },
});

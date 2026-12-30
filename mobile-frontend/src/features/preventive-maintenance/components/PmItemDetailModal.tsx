import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { DialogModal } from '../../../components/ui/DialogModal';
import { useAppTheme } from '../../../constants/theme';
import type { PmCalendarItem } from '../types/pm.types';
import {
  formatDueTime,
  formatIntervalLabel,
  formatSelectedDayHeading,
  getDueStateBadge,
  isoToLocalDateKey,
} from '../utils/pmUtils';

interface PmItemDetailModalProps {
  visible: boolean;
  item: PmCalendarItem | null;
  canOpenWorkOrder: boolean;
  onClose: () => void;
  onOpenWorkOrder: (workOrderId: string) => void;
}

export function PmItemDetailModal({
  visible,
  item,
  canOpenWorkOrder,
  onClose,
  onOpenWorkOrder,
}: PmItemDetailModalProps) {
  const theme = useAppTheme();
  if (!item) return null;

  const badge = getDueStateBadge(item.due_state, item.is_overdue);
  const dateLabel = formatSelectedDayHeading(isoToLocalDateKey(item.due_at));
  const timeLabel = formatDueTime(item.due_at);
  const checklistTitle =
    item.is_multi_checklist && item.checklist_sources_snapshot?.length
      ? `${item.checklist_sources_snapshot[0].checklist_template_name_snapshot} (+${item.checklist_sources_snapshot.length - 1})`
      : item.checklist_template_name_snapshot;

  const bannerColors =
    badge.tone === 'danger'
      ? { bg: theme.colors.dangerBg, border: theme.colors.dangerBorder }
      : badge.tone === 'warning'
        ? { bg: theme.colors.warningBg, border: theme.colors.warningBorder }
        : badge.tone === 'success'
          ? { bg: theme.colors.successBg, border: theme.colors.successBorder }
          : { bg: theme.colors.primaryLight, border: theme.colors.primaryBorder };

  return (
    <DialogModal visible={visible} onClose={onClose}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.headerRow}>
          <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
            PM Task Details
          </Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Text style={[styles.closeText, { color: theme.colors.textSecondary }]}>
              Close
            </Text>
          </TouchableOpacity>
        </View>

        <View
          style={[
            styles.summaryBox,
            {
              backgroundColor: bannerColors.bg,
              borderColor: bannerColors.border,
            },
          ]}
        >
          <View style={styles.badgeRow}>
            {item.occurrence_code ? (
              <Badge label={item.occurrence_code} tone="neutral" mono />
            ) : item.schedule_code ? (
              <Badge label={item.schedule_code} tone="neutral" mono />
            ) : null}
            <Badge label={badge.label} tone={badge.tone} />
          </View>

          <Text style={[styles.machineName, { color: theme.colors.textPrimary }]}>
            {item.asset_name_snapshot || item.asset_code_snapshot || 'Machine'}
          </Text>
          {item.asset_code_snapshot ? (
            <Text style={[styles.machineCode, { color: theme.colors.textMuted }]}>
              {item.asset_code_snapshot}
            </Text>
          ) : null}

          <Text style={[styles.checklistName, { color: theme.colors.primary }]}>
            {checklistTitle}
          </Text>
          <Text style={[styles.metaLine, { color: theme.colors.textSecondary }]}>
            Due: {dateLabel}
            {timeLabel ? ` at ${timeLabel}` : ''}
          </Text>
          {item.assignee_name_snapshot ? (
            <Text style={[styles.metaLine, { color: theme.colors.textSecondary }]}>
              Assigned to: {item.assignee_name_snapshot}
            </Text>
          ) : null}
        </View>

        <View style={styles.checkpointsSection}>
          <Text style={[styles.sectionHeading, { color: theme.colors.textMuted }]}>
            Checkpoints ({item.checkpoints.length || item.checkpoint_count})
          </Text>

          <View
            style={[
              styles.checkpointsCard,
              {
                backgroundColor: theme.colors.background,
                borderColor: theme.colors.cardBorder,
              },
            ]}
          >
            {item.checkpoints.map((cp, index) => (
              <View
                key={`${cp.schedule_checkpoint_rule_id}-${index}`}
                style={[
                  styles.cpRow,
                  index > 0 && {
                    borderTopWidth: 1,
                    borderTopColor: theme.colors.cardBorderSubtle,
                  },
                ]}
              >
                <Text style={[styles.cpPrompt, { color: theme.colors.textPrimary }]}>
                  {cp.prompt_snapshot}
                </Text>
                <View style={styles.cpMetaRow}>
                  <Text style={[styles.cpCode, { color: theme.colors.textMuted }]}>
                    {cp.checkpoint_code_snapshot}
                  </Text>
                  <Badge
                    label={formatIntervalLabel(cp.interval_value, cp.interval_unit)}
                    tone="primary"
                  />
                </View>
              </View>
            ))}
          </View>
        </View>

        {item.work_order_id && canOpenWorkOrder ? (
          <Button
            title="Open Work Order"
            size="lg"
            onPress={() => {
              onClose();
              onOpenWorkOrder(item.work_order_id!);
            }}
          />
        ) : (
          <View
            style={[
              styles.infoBox,
              {
                backgroundColor: theme.colors.primaryLight,
                borderColor: theme.colors.primaryBorder,
              },
            ]}
          >
            <Text style={[styles.infoText, { color: theme.colors.primary }]}>
              Scheduled upcoming check — Work Order will be generated automatically when due.
            </Text>
          </View>
        )}
      </ScrollView>
    </DialogModal>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
  },
  closeBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  closeText: {
    fontSize: 14,
    fontWeight: '600',
  },
  summaryBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 2,
  },
  machineName: {
    fontSize: 16,
    fontWeight: '700',
  },
  machineCode: {
    fontSize: 12,
    fontFamily: 'monospace',
  },
  checklistName: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 2,
  },
  metaLine: {
    fontSize: 12,
  },
  checkpointsSection: {
    gap: 6,
  },
  sectionHeading: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  checkpointsCard: {
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  cpRow: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  cpPrompt: {
    fontSize: 14,
    fontWeight: '600',
  },
  cpMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cpCode: {
    fontSize: 11,
    fontFamily: 'monospace',
    fontWeight: '600',
  },
  infoBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  infoText: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
});

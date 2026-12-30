import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { DrawerMenuButton } from '../../../src/components/navigation/SideDrawer';
import { Badge } from '../../../src/components/ui/Badge';
import { Button } from '../../../src/components/ui/Button';
import { Icon } from '../../../src/components/ui/Icon';
import { useAppTheme } from '../../../src/constants/theme';
import { PmItemDetailModal } from '../../../src/features/preventive-maintenance/components/PmItemDetailModal';
import { SubmissionHistorySection } from '../../../src/features/preventive-maintenance/components/SubmissionHistorySection';
import { WeekStripCalendar } from '../../../src/features/preventive-maintenance/components/WeekStripCalendar';
import { usePmCalendarQuery } from '../../../src/features/preventive-maintenance/hooks/usePmQueries';
import type { PmCalendarItem } from '../../../src/features/preventive-maintenance/types/pm.types';
import {
  formatDueTime,
  formatSelectedDayHeading,
  getDueStateBadge,
  getWeekStart,
  isoToLocalDateKey,
  toDateKey,
} from '../../../src/features/preventive-maintenance/utils/pmUtils';
import { useAuthStore } from '../../../src/store/auth.store';

export default function PmScheduleScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const permissions = useAuthStore((s) => s.permissions);
  const canViewPm =
    permissions.includes('pm.assignments.view') ||
    permissions.includes('pm.occurrences.view');
  const canReadWorkOrders = permissions.includes('work_orders.read');

  const [scheduleTab, setScheduleTab] = useState<'upcoming' | 'history'>('upcoming');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() =>
    toDateKey(new Date())
  );
  const [selectedItem, setSelectedItem] = useState<PmCalendarItem | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const weekWindow = useMemo(() => {
    const start = getWeekStart(anchorDate);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return {
      from_at: `${toDateKey(start)}T00:00:00Z`,
      to_at: `${toDateKey(end)}T23:59:59Z`,
    };
  }, [anchorDate]);

  const calendarQuery = usePmCalendarQuery(
    {
      from_at: weekWindow.from_at,
      to_at: weekWindow.to_at,
      page: 1,
      page_size: 500,
    },
    canViewPm
  );

  const weekItems = calendarQuery.data?.items ?? [];

  const dayItems = useMemo(
    () =>
      weekItems
        .filter((item) => isoToLocalDateKey(item.due_at) === selectedDateKey)
        .sort((a, b) => a.due_at.localeCompare(b.due_at)),
    [weekItems, selectedDateKey]
  );

  const handleShiftWeek = (deltaWeeks: number) => {
    const nextAnchor = new Date(anchorDate);
    nextAnchor.setDate(nextAnchor.getDate() + deltaWeeks * 7);
    setAnchorDate(nextAnchor);
    setSelectedDateKey(toDateKey(nextAnchor));
  };

  const handleJumpToday = () => {
    const now = new Date();
    setAnchorDate(now);
    setSelectedDateKey(toDateKey(now));
  };

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await calendarQuery.refetch();
    } finally {
      setIsRefreshing(false);
    }
  }, [calendarQuery]);

  const dayHeading = formatSelectedDayHeading(selectedDateKey);

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: theme.colors.background }]}
      edges={['top']}
    >
      <View
        style={[
          styles.fixedHeader,
          {
            backgroundColor: theme.colors.card,
            borderBottomColor: theme.colors.cardBorder,
          },
        ]}
      >
        <View style={styles.headerTitleRow}>
          <DrawerMenuButton />
          <Text style={[styles.headerTitle, { color: theme.colors.textPrimary }]}>
            PM Schedule
          </Text>
        </View>
        {canViewPm && canReadWorkOrders ? (
          <View
            style={[
              styles.segmentWrap,
              {
                backgroundColor: theme.colors.background,
                borderColor: theme.colors.cardBorder,
              },
            ]}
          >
            <TouchableOpacity
              onPress={() => setScheduleTab('upcoming')}
              style={[
                styles.segmentBtn,
                scheduleTab === 'upcoming' && { backgroundColor: theme.colors.primary },
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  {
                    color:
                      scheduleTab === 'upcoming'
                        ? theme.colors.primaryText
                        : theme.colors.textSecondary,
                  },
                ]}
              >
                Upcoming
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setScheduleTab('history')}
              style={[
                styles.segmentBtn,
                scheduleTab === 'history' && { backgroundColor: theme.colors.primary },
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  {
                    color:
                      scheduleTab === 'history'
                        ? theme.colors.primaryText
                        : theme.colors.textSecondary,
                  },
                ]}
              >
                History
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      {!canViewPm ? (
        <View style={styles.permissionBox}>
          <Text style={[styles.emptyTitle, { color: theme.colors.textPrimary }]}>
            No Access
          </Text>
          <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
            You do not have permission to view preventive maintenance schedules.
          </Text>
        </View>
      ) : scheduleTab === 'history' && canReadWorkOrders ? (
        <SubmissionHistorySection
          onOpenWorkOrder={(workOrderId) => {
            router.push(`/work-orders/${workOrderId}/execute`);
          }}
        />
      ) : (
        <View style={styles.flexBody}>
          <WeekStripCalendar
            anchorDate={anchorDate}
            selectedDateKey={selectedDateKey}
            items={weekItems}
            onSelectDateKey={setSelectedDateKey}
            onShiftWeek={handleShiftWeek}
            onJumpToday={handleJumpToday}
          />

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            refreshControl={
              <RefreshControl
                refreshing={isRefreshing}
                onRefresh={() => void handleRefresh()}
                tintColor={theme.colors.primary}
              />
            }
          >
            <View style={styles.dayHeaderRow}>
              <Text style={[styles.dayHeading, { color: theme.colors.textPrimary }]}>
                {dayHeading}
              </Text>
              <View
                style={[
                  styles.dayCountBadge,
                  {
                    backgroundColor: theme.colors.primaryLight,
                    borderColor: theme.colors.primaryBorder,
                  },
                ]}
              >
                <Text style={[styles.dayCount, { color: theme.colors.primary }]}>
                  {dayItems.length} {dayItems.length === 1 ? 'task' : 'tasks'}
                </Text>
              </View>
            </View>

            {calendarQuery.isError ? (
              <View
                style={[
                  styles.emptyBox,
                  {
                    backgroundColor: theme.colors.card,
                    borderColor: theme.colors.dangerBorder,
                  },
                ]}
              >
                <Text style={[styles.emptyTitle, { color: theme.colors.dangerText }]}>
                  Could not load schedule
                </Text>
                <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
                  Check your connection and try again.
                </Text>
                <Button
                  title="Try Again"
                  variant="outline"
                  onPress={() => void calendarQuery.refetch()}
                />
              </View>
            ) : calendarQuery.isLoading && weekItems.length === 0 ? (
              <View
                style={[
                  styles.emptyBox,
                  {
                    backgroundColor: theme.colors.card,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
              >
                <ActivityIndicator size="large" color={theme.colors.primary} />
                <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
                  Loading PM schedule...
                </Text>
              </View>
            ) : dayItems.length === 0 ? (
              <View
                style={[
                  styles.emptyBox,
                  {
                    backgroundColor: theme.colors.card,
                    borderColor: theme.colors.cardBorder,
                  },
                ]}
              >
                <View
                  style={[
                    styles.emptyIconCircle,
                    {
                      backgroundColor: theme.colors.primaryLight,
                      borderColor: theme.colors.primaryBorder,
                    },
                  ]}
                >
                  <Icon name="calendar" size={22} color={theme.colors.primary} />
                </View>
                <Text style={[styles.emptyTitle, { color: theme.colors.textPrimary }]}>
                  No PM tasks for this day
                </Text>
                <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
                  Tap a highlighted date above or switch weeks.
                </Text>
              </View>
            ) : (
              <View style={styles.cardsStack}>
                {dayItems.map((item, idx) => {
                  const badge = getDueStateBadge(item.due_state, item.is_overdue);
                  const checklistTitle =
                    item.is_multi_checklist &&
                    item.checklist_sources_snapshot?.length
                      ? `${item.checklist_sources_snapshot[0].checklist_template_name_snapshot} (+${item.checklist_sources_snapshot.length - 1})`
                      : item.checklist_template_name_snapshot;
                  const timeLabel = formatDueTime(item.due_at);
                  const cpCount =
                    item.checkpoints.length || item.checkpoint_count;

                  const subParts = [
                    item.asset_code_snapshot || null,
                    `${cpCount} ${cpCount === 1 ? 'check' : 'checks'}`,
                    timeLabel || null,
                  ].filter(Boolean);

                  const accent =
                    badge.tone === 'danger'
                      ? {
                          bar: theme.colors.danger,
                          bg: theme.colors.dangerBg,
                          border: theme.colors.dangerBorder,
                        }
                      : badge.tone === 'warning'
                        ? {
                            bar: theme.colors.warning,
                            bg: theme.colors.warningBg,
                            border: theme.colors.warningBorder,
                          }
                        : badge.tone === 'success'
                          ? {
                              bar: theme.colors.success,
                              bg: theme.colors.successBg,
                              border: theme.colors.successBorder,
                            }
                          : {
                              bar: theme.colors.primary,
                              bg: theme.colors.primaryLight,
                              border: theme.colors.primaryBorder,
                            };

                  return (
                    <TouchableOpacity
                      key={`${item.pm_schedule_id}-${item.due_at}-${idx}`}
                      activeOpacity={0.75}
                      onPress={() => setSelectedItem(item)}
                      style={[
                        styles.card,
                        {
                          backgroundColor: theme.colors.card,
                          borderColor: theme.colors.cardBorder,
                          ...theme.shadows.card,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.cardAccentBar,
                          { backgroundColor: accent.bar },
                        ]}
                      />
                      <View style={styles.cardInner}>
                        <View style={styles.cardTopRow}>
                          <Badge label={badge.label} tone={badge.tone} />
                          {item.work_order_id ? (
                            <Badge label="WO Ready" tone="primary" />
                          ) : null}
                        </View>

                        <View style={styles.cardBodyRow}>
                          <View style={styles.cardTextCol}>
                            <Text
                              style={[
                                styles.machineTitle,
                                { color: theme.colors.textPrimary },
                              ]}
                              numberOfLines={2}
                            >
                              {item.asset_name_snapshot ||
                                item.asset_code_snapshot ||
                                'Machine'}
                            </Text>
                            <Text
                              style={[
                                styles.checklistSub,
                                { color: theme.colors.textSecondary },
                              ]}
                              numberOfLines={2}
                            >
                              {checklistTitle}
                            </Text>
                            {subParts.length > 0 ? (
                              <Text
                                style={[
                                  styles.metaLine,
                                  { color: theme.colors.textMuted },
                                ]}
                                numberOfLines={1}
                              >
                                {subParts.join(' · ')}
                              </Text>
                            ) : null}
                          </View>

                          <View
                            style={[
                              styles.chevronCircle,
                              {
                                backgroundColor: accent.bg,
                                borderColor: accent.border,
                              },
                            ]}
                          >
                            <Icon
                              name="chevronRight"
                              size={14}
                              color={accent.bar}
                            />
                          </View>
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </ScrollView>
        </View>
      )}

      <PmItemDetailModal
        visible={Boolean(selectedItem)}
        item={selectedItem}
        canOpenWorkOrder={canReadWorkOrders}
        onClose={() => setSelectedItem(null)}
        onOpenWorkOrder={(workOrderId) => {
          router.push(`/work-orders/${workOrderId}/execute`);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  fixedHeader: {
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '700',
  },
  segmentWrap: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 10,
    padding: 3,
    gap: 3,
  },
  segmentBtn: {
    flex: 1,
    height: 34,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '700',
  },
  flexBody: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
    gap: 12,
  },
  dayHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginTop: 2,
  },
  dayHeading: {
    fontSize: 16,
    fontWeight: '800',
  },
  dayCountBadge: {
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  dayCount: {
    fontSize: 11,
    fontWeight: '700',
  },
  cardsStack: {
    gap: 10,
  },
  card: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  cardAccentBar: {
    width: 4,
  },
  cardInner: {
    flex: 1,
    padding: 12,
    gap: 8,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  cardBodyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardTextCol: {
    flex: 1,
    gap: 2,
  },
  machineTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  checklistSub: {
    fontSize: 13,
    fontWeight: '600',
  },
  metaLine: {
    fontSize: 12,
    marginTop: 1,
  },
  chevronCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  emptyIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  permissionBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
  },
});

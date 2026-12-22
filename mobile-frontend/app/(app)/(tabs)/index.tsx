import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { MaintOpsLogo } from '../../../src/components/branding/MaintOpsLogo';
import { Button } from '../../../src/components/ui/Button';
import { Icon } from '../../../src/components/ui/Icon';
import { SearchInput } from '../../../src/components/ui/SearchInput';
import { STRINGS } from '../../../src/constants/strings';
import { THEME } from '../../../src/constants/theme';
import {
  SelectDropdown,
  type DropdownOption,
} from '../../../src/features/work-orders/components/SelectDropdownModal';
import {
  TechnicianKpiGrid,
  type TechnicianQueueTab,
} from '../../../src/features/dashboard/components/TechnicianKpiGrid';
import { TechnicianProfileModal } from '../../../src/features/dashboard/components/TechnicianProfileModal';
import { WorkOrderQueueCard } from '../../../src/features/work-orders/components/WorkOrderQueueCard';
import {
  useWorkOrderActionMutation,
  useWorkOrdersListQuery,
} from '../../../src/features/work-orders/hooks/useWorkOrderQueries';
import type {
  WorkOrderListParams,
  WorkOrderPriority,
  WorkOrderStatus,
  WorkOrderSummary,
} from '../../../src/features/work-orders/types/workOrder.types';
import { useAuthStore } from '../../../src/store/auth.store';

type AssignmentKindFilter = 'ALL' | 'USER' | 'TEAM';

const QUEUE_TABS: Array<{ id: TechnicianQueueTab; label: string; statuses?: WorkOrderStatus[] }> = [
  { id: 'READY', label: 'Ready to Start', statuses: ['OPEN', 'ASSIGNED'] },
  { id: 'IN_PROGRESS', label: 'In Progress', statuses: ['IN_PROGRESS'] },
  { id: 'OVERDUE', label: 'Overdue', statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'] },
  { id: 'ON_HOLD', label: 'On Hold', statuses: ['ON_HOLD'] },
  { id: 'COMPLETED', label: 'Completed', statuses: ['COMPLETED', 'VERIFIED', 'CLOSED'] },
  { id: 'ALL', label: 'All Assigned' },
];

const ASSIGNMENT_OPTIONS: Array<DropdownOption<AssignmentKindFilter>> = [
  { value: 'ALL', label: 'My Direct & Team Tasks' },
  { value: 'USER', label: 'Direct Tasks Only' },
  { value: 'TEAM', label: 'Team Tasks Only' },
];

const PRIORITY_OPTIONS: Array<DropdownOption<WorkOrderPriority | ''>> = [
  { value: '', label: 'All Priorities' },
  { value: 'CRITICAL', label: 'Critical Priority' },
  { value: 'HIGH', label: 'High Priority' },
  { value: 'MEDIUM', label: 'Medium Priority' },
  { value: 'LOW', label: 'Low Priority' },
];

export default function TechnicianDashboardScreen() {
  const router = useRouter();
  const { user, roles, permissions, clearSession } = useAuthStore();

  const canReadWorkOrders = permissions.includes('work_orders.read');
  const canStartWork = permissions.includes('work_orders.start');

  const [profileOpen, setProfileOpen] = useState(false);

  const [queueTab, setQueueTab] = useState<TechnicianQueueTab>('READY');
  const [searchInput, setSearchInput] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<WorkOrderPriority | ''>('');
  const [assignmentKind, setAssignmentKind] = useState<AssignmentKindFilter>('ALL');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [pendingWoId, setPendingWoId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const todayStartMs = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return start.getTime();
  }, []);

  const overdueCutoffIso = useMemo(
    () => new Date(todayStartMs - 1).toISOString(),
    [todayStartMs]
  );

  const activeTabDef = QUEUE_TABS.find((t) => t.id === queueTab);

  const queryParams = useMemo<WorkOrderListParams>(
    () => ({
      statuses: activeTabDef?.statuses,
      priority: priorityFilter || undefined,
      assignee_type: assignmentKind === 'ALL' ? undefined : assignmentKind,
      due_to: queueTab === 'OVERDUE' ? overdueCutoffIso : undefined,
      search: searchInput.trim() || undefined,
      sort_by: 'created_at',
      sort_dir: 'desc',
      page,
      page_size: pageSize,
    }),
    [
      activeTabDef?.statuses,
      priorityFilter,
      assignmentKind,
      queueTab,
      overdueCutoffIso,
      searchInput,
      page,
    ]
  );

  const queueQuery = useWorkOrdersListQuery(queryParams, canReadWorkOrders);
  const inProgressCountQuery = useWorkOrdersListQuery(
    { statuses: ['IN_PROGRESS'], page: 1, page_size: 1 },
    canReadWorkOrders
  );
  const readyCountQuery = useWorkOrdersListQuery(
    { statuses: ['OPEN', 'ASSIGNED'], page: 1, page_size: 1 },
    canReadWorkOrders
  );
  const overdueCountQuery = useWorkOrdersListQuery(
    {
      statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'],
      due_to: overdueCutoffIso,
      page: 1,
      page_size: 1,
    },
    canReadWorkOrders
  );
  const completedCountQuery = useWorkOrdersListQuery(
    { statuses: ['COMPLETED', 'VERIFIED', 'CLOSED'], page: 1, page_size: 1 },
    canReadWorkOrders
  );

  const actionMutation = useWorkOrderActionMutation();

  const items = useMemo(() => {
    const raw = queueQuery.data?.items ?? [];
    return [...raw].sort((a, b) => {
      const aTime = new Date(a.active_assignment?.assigned_at ?? a.created_at).getTime();
      const bTime = new Date(b.active_assignment?.assigned_at ?? b.created_at).getTime();
      return bTime - aTime;
    });
  }, [queueQuery.data?.items]);

  const inProgressCount = inProgressCountQuery.data?.total ?? 0;
  const readyCount = readyCountQuery.data?.total ?? 0;
  const overdueCount = overdueCountQuery.data?.total ?? 0;
  const completedCount = completedCountQuery.data?.total ?? 0;

  const total = queueQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const errorStatus = (queueQuery.error as { response?: { status?: number } } | null)?.response
    ?.status;

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([
        queueQuery.refetch(),
        inProgressCountQuery.refetch(),
        readyCountQuery.refetch(),
        overdueCountQuery.refetch(),
        completedCountQuery.refetch(),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  }, [
    queueQuery,
    inProgressCountQuery,
    readyCountQuery,
    overdueCountQuery,
    completedCountQuery,
  ]);

  const handlePrimaryAction = async (wo: WorkOrderSummary) => {
    setActionError(null);

    if (
      (wo.status === 'OPEN' || wo.status === 'ASSIGNED') &&
      canStartWork &&
      (!wo.requires_approval || wo.approved_at)
    ) {
      try {
        setPendingWoId(wo.id);
        await actionMutation.mutateAsync({ workOrderId: wo.id, action: 'start' });
        router.push(`/(app)/work-orders/${wo.id}/execute` as never);
      } catch (err: unknown) {
        const msg =
          (err as { response?: { data?: { message?: string; detail?: string } } })?.response?.data
            ?.message ||
          (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
          'Unable to start Work Order.';
        setActionError(msg);
      } finally {
        setPendingWoId(null);
      }
      return;
    }

    if (wo.status === 'ON_HOLD' && canStartWork) {
      try {
        setPendingWoId(wo.id);
        await actionMutation.mutateAsync({ workOrderId: wo.id, action: 'resume' });
        router.push(`/(app)/work-orders/${wo.id}/execute` as never);
      } catch (err: unknown) {
        const msg =
          (err as { response?: { data?: { message?: string; detail?: string } } })?.response?.data
            ?.message ||
          (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
          'Unable to resume Work Order.';
        setActionError(msg);
      } finally {
        setPendingWoId(null);
      }
      return;
    }

    router.push(`/(app)/work-orders/${wo.id}/execute` as never);
  };

  const handleSignOut = () => {
    Alert.alert(STRINGS.actions.signOutTitle, STRINGS.actions.signOutMessage, [
      { text: STRINGS.actions.cancel, style: 'cancel' },
      {
        text: STRINGS.actions.confirm,
        style: 'destructive',
        onPress: async () => {
          await clearSession();
          router.replace('/(auth)/login');
        },
      },
    ]);
  };

  const displayName =
    user?.full_name ||
    [user?.first_name, user?.last_name].filter(Boolean).join(' ') ||
    user?.email?.split('@')[0] ||
    'Technician';

  const initials =
    displayName
      .split(' ')
      .filter(Boolean)
      .map((w: string) => w[0])
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'T';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* Fixed Top Bar: Logo + Profile Icon */}
      <View style={styles.topHeader}>
        <MaintOpsLogo size="sm" showDescriptor={false} />
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => setProfileOpen(true)}
          style={styles.profileIconBtn}
          accessibilityRole="button"
          accessibilityLabel="View technician profile"
        >
          <Text style={styles.profileIconText}>{initials}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={THEME.colors.primary}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {!canReadWorkOrders ? (
          <View style={styles.warningBanner}>
            <Text style={styles.warningBannerText}>
              You do not have permission to view assigned Work Orders. Please contact your supervisor.
            </Text>
          </View>
        ) : (
          <>
            {/* 4 Clear Tappable Status Tiles (Ready to Do first) */}
            <TechnicianKpiGrid
              activeTab={queueTab}
              inProgressCount={inProgressCount}
              readyCount={readyCount}
              overdueCount={overdueCount}
              completedCount={completedCount}
              onSelectTab={(tab) => {
                setQueueTab(tab);
                setPage(1);
              }}
            />

            {/* Web-Style Queue Tabs + Search + Dropdown Filter Card */}
            <View style={styles.toolbarCard}>
              <View style={styles.tabsHeaderRow}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.tabsRow}
                >
                  {QUEUE_TABS.map((tab) => {
                    const active = queueTab === tab.id;
                    return (
                      <TouchableOpacity
                        key={tab.id}
                        activeOpacity={0.8}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                        onPress={() => {
                          setQueueTab(tab.id);
                          setPage(1);
                        }}
                        style={[styles.tabChip, active && styles.tabChipActive]}
                      >
                        <Text style={[styles.tabChipText, active && styles.tabChipTextActive]}>
                          {tab.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <View style={styles.countPill}>
                  <Text style={styles.countPillText}>
                    Showing {items.length === total ? total : `${items.length}/${total}`} tasks
                  </Text>
                </View>
              </View>

              <View style={styles.toolbarDivider} />

              <SearchInput
                value={searchInput}
                onChangeText={(text) => {
                  setSearchInput(text);
                  setPage(1);
                }}
                placeholder="Search by machine name, task, or WO number..."
              />

              <View style={styles.dropdownRow}>
                <SelectDropdown
                  label="Assignment Filter"
                  value={assignmentKind}
                  options={ASSIGNMENT_OPTIONS}
                  onChange={(next) => {
                    setAssignmentKind(next);
                    setPage(1);
                  }}
                />
                <SelectDropdown
                  label="Priority Filter"
                  value={priorityFilter}
                  options={PRIORITY_OPTIONS}
                  onChange={(next) => {
                    setPriorityFilter(next);
                    setPage(1);
                  }}
                />
              </View>
            </View>

            {actionError ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>{actionError}</Text>
              </View>
            ) : null}

            {queueQuery.isError ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>
                  {errorStatus === 403
                    ? 'Access denied: you do not have permission to view these jobs.'
                    : 'Unable to load your jobs. Check your Wi-Fi connection and retry.'}
                </Text>
                <Button
                  title={STRINGS.feedback.tryAgain}
                  variant="outline"
                  size="md"
                  onPress={() => void queueQuery.refetch()}
                  style={styles.retryBtn}
                />
              </View>
            ) : null}

            {/* Live Assigned Work Orders */}
            {queueQuery.isLoading ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="small" color={THEME.colors.primary} />
                <Text style={styles.centerBoxText}>{STRINGS.feedback.loadingWork}</Text>
              </View>
            ) : items.length === 0 ? (
              <View style={styles.emptyBox}>
                <Icon name="clipboard" size={28} color={THEME.colors.textMuted} />
                <Text style={styles.emptyTitle}>
                  No tasks in &ldquo;{activeTabDef?.label ?? 'Queue'}&rdquo;
                </Text>
                <Text style={styles.emptySubtitle}>
                  Switch tabs above or adjust your search and filter dropdowns.
                </Text>
              </View>
            ) : (
              <View>
                {items.map((wo) => (
                  <WorkOrderQueueCard
                    key={wo.id}
                    workOrder={wo}
                    todayStartMs={todayStartMs}
                    canStartWork={canStartWork}
                    isSubmitting={pendingWoId === wo.id}
                    isBusyElsewhere={pendingWoId !== null && pendingWoId !== wo.id}
                    onPrimaryAction={(target) => void handlePrimaryAction(target)}
                    onPressCard={(target) =>
                      router.push(`/(app)/work-orders/${target.id}/execute` as never)
                    }
                  />
                ))}

                {total > pageSize ? (
                  <View style={styles.paginationRow}>
                    <Button
                      title="Previous"
                      variant="secondary"
                      size="md"
                      disabled={page <= 1}
                      onPress={() => setPage((p) => Math.max(1, p - 1))}
                      style={styles.pageBtn}
                    />
                    <Text style={styles.pageInfo}>
                      Page {page} of {totalPages}
                    </Text>
                    <Button
                      title="Next"
                      variant="secondary"
                      size="md"
                      disabled={page >= totalPages}
                      onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                      style={styles.pageBtn}
                    />
                  </View>
                ) : null}
              </View>
            )}
          </>
        )}
      </ScrollView>

      <TechnicianProfileModal
        visible={profileOpen}
        user={user}
        roles={roles}
        initials={initials}
        displayName={displayName}
        onClose={() => setProfileOpen(false)}
        onSignOut={handleSignOut}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: THEME.colors.card,
  },
  scrollView: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  scrollContent: {
    padding: THEME.spacing.md,
    paddingBottom: THEME.spacing.xxxl * 2,
  },
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: THEME.colors.card,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.cardBorder,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  profileIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: THEME.colors.primaryLight,
    borderWidth: 1.5,
    borderColor: THEME.colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileIconText: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '800',
    color: THEME.colors.primary,
  },
  toolbarCard: {
    backgroundColor: THEME.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
    gap: THEME.spacing.sm,
    ...THEME.shadows.card,
  },
  tabsHeaderRow: {
    gap: THEME.spacing.xs,
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  tabChip: {
    minHeight: 36,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: 6,
    borderRadius: THEME.borderRadius.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabChipActive: {
    backgroundColor: THEME.colors.primary,
  },
  tabChipText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textSecondary,
  },
  tabChipTextActive: {
    color: THEME.colors.primaryText,
  },
  countPill: {
    alignSelf: 'flex-start',
    backgroundColor: THEME.colors.neutralBadgeBg,
    borderColor: THEME.colors.neutralBadgeBorder,
    borderWidth: 1,
    borderRadius: THEME.borderRadius.sm,
    paddingHorizontal: THEME.spacing.sm,
    paddingVertical: 3,
  },
  countPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: THEME.colors.textSecondary,
    fontFamily: 'monospace',
  },
  toolbarDivider: {
    height: 1,
    backgroundColor: THEME.colors.cardBorderSubtle,
  },
  dropdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  warningBanner: {
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.warningBorder,
    backgroundColor: THEME.colors.warningBg,
    padding: THEME.spacing.lg,
  },
  warningBannerText: {
    fontSize: THEME.fontSize.sm,
    color: THEME.colors.warningText,
    fontWeight: '600',
  },
  errorBanner: {
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.dangerBorder,
    backgroundColor: THEME.colors.dangerBg,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  errorBannerText: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.dangerText,
    fontWeight: '600',
  },
  retryBtn: {
    alignSelf: 'flex-start',
  },
  centerBox: {
    backgroundColor: THEME.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    padding: THEME.spacing.xxl,
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  centerBoxText: {
    fontSize: THEME.fontSize.sm,
    color: THEME.colors.textMuted,
  },
  emptyBox: {
    backgroundColor: THEME.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: THEME.colors.cardBorder,
    padding: THEME.spacing.xxl,
    alignItems: 'center',
    gap: THEME.spacing.xs,
  },
  emptyTitle: {
    marginTop: THEME.spacing.xs,
    fontSize: THEME.fontSize.base,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textMuted,
    textAlign: 'center',
  },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  pageBtn: {
    minWidth: 100,
  },
  pageInfo: {
    fontSize: THEME.fontSize.xs,
    fontFamily: 'monospace',
    fontWeight: '700',
    color: THEME.colors.textSecondary,
  },
});

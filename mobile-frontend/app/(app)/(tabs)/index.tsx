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
import { DrawerMenuButton } from '../../../src/components/navigation/SideDrawer';
import { Button } from '../../../src/components/ui/Button';
import { Icon } from '../../../src/components/ui/Icon';
import { SearchInput } from '../../../src/components/ui/SearchInput';
import { STRINGS } from '../../../src/constants/strings';
import { THEME, useAppTheme, type Theme } from '../../../src/constants/theme';
import { OverdueWorkOrdersModal } from '../../../src/features/dashboard/components/OverdueWorkOrdersModal';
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
  { id: 'READY', label: 'Ready to Do', statuses: ['OPEN', 'ASSIGNED'] },
  { id: 'IN_PROGRESS', label: 'In Progress', statuses: ['IN_PROGRESS'] },
  { id: 'OVERDUE', label: 'Overdue', statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'] },
  { id: 'ON_HOLD', label: 'On Hold', statuses: ['ON_HOLD'] },
  { id: 'COMPLETED', label: 'Done', statuses: ['COMPLETED', 'VERIFIED', 'CLOSED'] },
  { id: 'ALL', label: 'All Tasks' },
];

const ASSIGNMENT_OPTIONS: Array<{ value: AssignmentKindFilter; label: string }> = [
  { value: 'ALL', label: 'All Tasks' },
  { value: 'USER', label: 'Mine' },
  { value: 'TEAM', label: 'Team' },
];

const PRIORITY_OPTIONS: Array<{ value: WorkOrderPriority | ''; label: string }> = [
  { value: '', label: 'All' },
  { value: 'CRITICAL', label: 'Critical' },
  { value: 'HIGH', label: 'High' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'LOW', label: 'Low' },
];

export default function TechnicianDashboardScreen() {
  const theme = useAppTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const router = useRouter();
  const { user, roles, permissions, clearSession } = useAuthStore();

  const canReadWorkOrders = permissions.includes('work_orders.read');
  const canStartWork = permissions.includes('work_orders.start');

  const [profileOpen, setProfileOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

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
  const onHoldCountQuery = useWorkOrdersListQuery(
    { statuses: ['ON_HOLD'], page: 1, page_size: 1 },
    canReadWorkOrders
  );
  const allAssignedCountQuery = useWorkOrdersListQuery(
    { page: 1, page_size: 1 },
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
  const onHoldCount = onHoldCountQuery.data?.total ?? 0;
  const allAssignedCount = allAssignedCountQuery.data?.total ?? 0;

  const activeFiltersCount =
    (assignmentKind !== 'ALL' ? 1 : 0) +
    (priorityFilter !== '' ? 1 : 0) +
    (queueTab === 'ON_HOLD' || queueTab === 'ALL' ? 1 : 0);

  const hasAnyResettableFilter =
    Boolean(searchInput.trim()) ||
    assignmentKind !== 'ALL' ||
    priorityFilter !== '';

  const activeAccentColor =
    queueTab === 'OVERDUE'
      ? theme.colors.danger
      : queueTab === 'ON_HOLD'
        ? theme.colors.warning
        : queueTab === 'COMPLETED'
          ? theme.colors.success
          : theme.colors.primary;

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
        onHoldCountQuery.refetch(),
        allAssignedCountQuery.refetch(),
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
    onHoldCountQuery,
    allAssignedCountQuery,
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
      {/* Fixed Top Bar: Menu + Logo + Profile Icon */}
      <View style={styles.topHeader}>
        <View style={styles.topHeaderLeft}>
          <DrawerMenuButton />
          <MaintOpsLogo size="sm" showDescriptor={false} />
        </View>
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
            tintColor={theme.colors.primary}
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
            {/* Pure 2x2 KPI Grid */}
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

            {/* Slim Search + Filters Toggle Row */}
            <View style={styles.searchFilterRow}>
              <SearchInput
                value={searchInput}
                onChangeText={(text) => {
                  setSearchInput(text);
                  setPage(1);
                }}
                placeholder="Search machine, job, or WO #..."
                containerStyle={styles.searchFlex}
              />

              <TouchableOpacity
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ expanded: filtersOpen }}
                onPress={() => setFiltersOpen((prev) => !prev)}
                style={[
                  styles.filterToggleBtn,
                  (filtersOpen || activeFiltersCount > 0) && styles.filterToggleBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.filterToggleText,
                    (filtersOpen || activeFiltersCount > 0) && styles.filterToggleTextActive,
                  ]}
                >
                  {filtersOpen ? 'Hide' : 'Filters'}
                </Text>
                {activeFiltersCount > 0 ? (
                  <View style={styles.filterCountDot}>
                    <Text style={styles.filterCountDotText}>{activeFiltersCount}</Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            </View>

            {/* Collapsible Inline Quick-Select Chips (No Dropdown Modal) */}
            {filtersOpen ? (
              <View style={styles.toolbarCard}>
                <View style={styles.filterGroup}>
                  <Text style={styles.filterLabel}>Status</Text>
                  <View style={styles.chipsWrap}>
                    {QUEUE_TABS.map((tab) => {
                      const selected = queueTab === tab.id;
                      const count =
                        tab.id === 'READY'
                          ? readyCount
                          : tab.id === 'IN_PROGRESS'
                            ? inProgressCount
                            : tab.id === 'OVERDUE'
                              ? overdueCount
                              : tab.id === 'ON_HOLD'
                                ? onHoldCount
                                : tab.id === 'COMPLETED'
                                  ? completedCount
                                  : allAssignedCount;
                      return (
                        <TouchableOpacity
                          key={tab.id}
                          activeOpacity={0.8}
                          onPress={() => {
                            setQueueTab(tab.id);
                            setPage(1);
                          }}
                          style={[
                            styles.quickChip,
                            selected &&
                              (tab.id === 'OVERDUE'
                                ? styles.quickChipDanger
                                : tab.id === 'ON_HOLD'
                                  ? styles.quickChipWarning
                                  : styles.quickChipActive),
                          ]}
                        >
                          <Text
                            style={[
                              styles.quickChipText,
                              selected && styles.quickChipTextActive,
                            ]}
                          >
                            {tab.label} ({count})
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.filterGroup}>
                  <Text style={styles.filterLabel}>Assigned</Text>
                  <View style={styles.chipsWrap}>
                    {ASSIGNMENT_OPTIONS.map((opt) => {
                      const selected = assignmentKind === opt.value;
                      return (
                        <TouchableOpacity
                          key={opt.value}
                          activeOpacity={0.8}
                          onPress={() => {
                            setAssignmentKind(opt.value);
                            setPage(1);
                          }}
                          style={[styles.quickChip, selected && styles.quickChipActive]}
                        >
                          <Text
                            style={[
                              styles.quickChipText,
                              selected && styles.quickChipTextActive,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.filterGroup}>
                  <Text style={styles.filterLabel}>Priority</Text>
                  <View style={styles.chipsWrap}>
                    {PRIORITY_OPTIONS.map((opt) => {
                      const selected = priorityFilter === opt.value;
                      return (
                        <TouchableOpacity
                          key={opt.value || '__ALL__'}
                          activeOpacity={0.8}
                          onPress={() => {
                            setPriorityFilter(opt.value);
                            setPage(1);
                          }}
                          style={[
                            styles.quickChip,
                            selected &&
                              (opt.value === 'CRITICAL'
                                ? styles.quickChipDanger
                                : opt.value === 'HIGH'
                                  ? styles.quickChipWarning
                                  : styles.quickChipActive),
                          ]}
                        >
                          <Text
                            style={[
                              styles.quickChipText,
                              selected && styles.quickChipTextActive,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </View>
            ) : null}

            {/* Clear Active Section Header */}
            <View style={styles.currentSectionRow}>
              <View style={styles.currentSectionLeft}>
                <View style={[styles.currentDot, { backgroundColor: activeAccentColor }]} />
                <Text style={styles.sectionTitle}>
                  {activeTabDef?.label ?? 'Tasks'}
                </Text>
              </View>
              {hasAnyResettableFilter ? (
                <TouchableOpacity
                  onPress={() => {
                    setSearchInput('');
                    setAssignmentKind('ALL');
                    setPriorityFilter('');
                    setPage(1);
                  }}
                  style={styles.resetFiltersBtn}
                >
                  <Text style={styles.resetFiltersText}>Reset Filters</Text>
                </TouchableOpacity>
              ) : null}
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
                <ActivityIndicator size="small" color={theme.colors.primary} />
                <Text style={styles.centerBoxText}>{STRINGS.feedback.loadingWork}</Text>
              </View>
            ) : items.length === 0 ? (
              <View style={styles.emptyBox}>
                <Icon name="clipboard" size={28} color={theme.colors.textMuted} />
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

      <OverdueWorkOrdersModal
        todayStartMs={todayStartMs}
        overdueCutoffIso={overdueCutoffIso}
        canReadWorkOrders={canReadWorkOrders}
        onOpenWorkOrder={(wo) =>
          router.push(`/(app)/work-orders/${wo.id}/execute` as never)
        }
      />
    </SafeAreaView>
  );
}

const createStyles = (theme: Theme) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.card,
  },
  scrollView: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  scrollContent: {
    padding: THEME.spacing.md,
    paddingBottom: THEME.spacing.xxxl * 2,
  },
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: theme.colors.card,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.cardBorder,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  topHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  profileIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.primaryLight,
    borderWidth: 1.5,
    borderColor: theme.colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileIconText: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  searchFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.md,
  },
  searchFlex: {
    flex: 1,
    backgroundColor: theme.colors.card,
  },
  filterToggleBtn: {
    minHeight: 44,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.card,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    ...THEME.shadows.card,
  },
  filterToggleBtnActive: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primaryLight,
  },
  filterToggleText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: theme.colors.textPrimary,
  },
  filterToggleTextActive: {
    color: theme.colors.primary,
  },
  filterCountDot: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  filterCountDotText: {
    fontSize: 10,
    fontWeight: '800',
    color: theme.colors.primaryText,
  },
  toolbarCard: {
    backgroundColor: theme.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
    gap: THEME.spacing.sm,
    ...THEME.shadows.card,
  },
  filterGroup: {
    gap: 6,
  },
  filterLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  quickChip: {
    minHeight: 34,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: 6,
    borderRadius: THEME.borderRadius.full,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  quickChipActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  quickChipDanger: {
    backgroundColor: theme.colors.danger,
    borderColor: theme.colors.danger,
  },
  quickChipWarning: {
    backgroundColor: theme.colors.warning,
    borderColor: theme.colors.warning,
  },
  quickChipText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
  quickChipTextActive: {
    color: theme.colors.primaryText,
  },
  currentSectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  currentSectionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    flex: 1,
  },
  currentDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  sectionTitle: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '800',
    color: theme.colors.textPrimary,
  },
  resetFiltersBtn: {
    paddingHorizontal: THEME.spacing.sm,
    paddingVertical: 4,
  },
  resetFiltersText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  warningBanner: {
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.warningBorder,
    backgroundColor: theme.colors.warningBg,
    padding: THEME.spacing.lg,
  },
  warningBannerText: {
    fontSize: THEME.fontSize.sm,
    color: theme.colors.warningText,
    fontWeight: '600',
  },
  errorBanner: {
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.dangerBorder,
    backgroundColor: theme.colors.dangerBg,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  errorBannerText: {
    fontSize: THEME.fontSize.xs,
    color: theme.colors.dangerText,
    fontWeight: '600',
  },
  retryBtn: {
    alignSelf: 'flex-start',
  },
  centerBox: {
    backgroundColor: theme.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: THEME.spacing.xxl,
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  centerBoxText: {
    fontSize: THEME.fontSize.sm,
    color: theme.colors.textMuted,
  },
  emptyBox: {
    backgroundColor: theme.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.cardBorder,
    padding: THEME.spacing.xxl,
    alignItems: 'center',
    gap: THEME.spacing.xs,
  },
  emptyTitle: {
    marginTop: THEME.spacing.xs,
    fontSize: THEME.fontSize.base,
    fontWeight: '700',
    color: theme.colors.textPrimary,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: THEME.fontSize.xs,
    color: theme.colors.textMuted,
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
    color: theme.colors.textSecondary,
  },
});

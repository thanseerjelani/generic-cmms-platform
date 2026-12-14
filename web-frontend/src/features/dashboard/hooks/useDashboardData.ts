import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import type { AssetListItem, AssetSummary } from '@/features/assets/types/asset.types';
import { checklistsApi } from '@/features/checklists/api/checklists.api';
import type { DocumentSummary } from '@/features/documents/types/document.types';
import type { InventorySummary } from '@/features/inventory/types/inventory.types';
import { pmApi } from '@/features/preventive-maintenance/api/pm.api';
import type {
  PmCalendarItem,
  PmTodaySummaryResponse,
} from '@/features/preventive-maintenance/types/pm.types';
import { workOrdersApi } from '@/features/work-orders/api/workOrders.api';
import { workOrdersKeys } from '@/features/work-orders/api/workOrders.keys';
import type { WorkOrderSummary } from '@/features/work-orders/types/workOrder.types';
import { assetsApi } from '@/lib/api/assets.api';
import { documentsApi } from '@/lib/api/documents.api';
import { inventoryApi } from '@/lib/api/inventory.api';
import { locationsApi } from '@/lib/api/locations.api';
import { rolesApi } from '@/lib/api/roles.api';
import { shiftsApi } from '@/lib/api/shifts.api';
import { teamsApi } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';
import { vendorsApi } from '@/lib/api/vendors.api';
import { useAuthStore } from '@/store/auth.store';
import type { Team } from '@/types/api';
import { dashboardKeys } from '../api/dashboard.keys';

const DASHBOARD_STALE_TIME_MS = 60_000;

export interface OperationsDashboardOptions {
  enabled?: boolean;
  includeAssets?: boolean;
  includeInventory?: boolean;
  includePm?: boolean;
  includeVerificationQueue?: boolean;
}

export interface WorkOrderPipelineMetrics {
  openAssigned: number;
  inProgress: number;
  onHold: number;
  pendingVerification: number;
  overdue: number;
  activeTotal: number;
  pmOrigin: number;
  correctiveOrigin: number;
  criticalPriority: number;
  highPriority: number;
  mediumPriority: number;
  lowPriority: number;
}

export interface PmCalendarBreakdown {
  dueToday: number;
  upcoming: number;
  overdue: number;
  completed: number;
  total: number;
}

export interface OperationsDashboardData {
  assetSummary: AssetSummary | null;
  attentionAssets: AssetListItem[];
  workOrders: WorkOrderPipelineMetrics;
  urgentWorkOrders: WorkOrderSummary[];
  verificationQueue: WorkOrderSummary[];
  pmToday: PmTodaySummaryResponse | null;
  pmUpcoming7dCount: number;
  pmCalendarBreakdown: PmCalendarBreakdown;
  pmActiveBatchesCount: number;
  checklistsTotal: number;
  inventorySummary: InventorySummary | null;
  teams: Team[];
  canReadAssets: boolean;
  canReadWorkOrders: boolean;
  canReadPm: boolean;
  canReadChecklists: boolean;
  canReadInventory: boolean;
  canReadTeams: boolean;
  isLoading: boolean;
  isFetching: boolean;
}

export interface AdminGovernanceData {
  usersTotal: number;
  pendingInvitesCount: number;
  teamsCount: number;
  shiftsCount: number;
  locationsTotal: number;
  locationTypesCount: number;
  rolesCount: number;
  vendorsCount: number;
  documentsSummary: DocumentSummary | null;
  canReadUsers: boolean;
  canInviteUsers: boolean;
  canReadTeams: boolean;
  canReadShifts: boolean;
  canReadLocations: boolean;
  canReadRoles: boolean;
  canReadVendors: boolean;
  canReadDocuments: boolean;
  isLoading: boolean;
  isFetching: boolean;
}

function getDashboardTimeBounds() {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const overdueCutoffIso = new Date(startOfToday.getTime() - 1).toISOString();
  const next7DaysEnd = new Date(startOfToday.getTime() + 7 * 24 * 60 * 60 * 1000);
  next7DaysEnd.setHours(23, 59, 59, 999);

  return {
    overdueCutoffIso,
    upcomingFromIso: startOfToday.toISOString(),
    upcomingToIso: next7DaysEnd.toISOString(),
  };
}

export function useOperationsDashboardData(
  options: OperationsDashboardOptions = {}
): OperationsDashboardData {
  const {
    enabled = true,
    includeAssets = true,
    includeInventory = true,
    includePm = true,
    includeVerificationQueue = false,
  } = options;

  const { hasPermission } = useAuthStore();

  const canReadAssets = enabled && includeAssets && hasPermission('assets.read');
  const canReadWorkOrders = enabled && hasPermission('work_orders.read');
  const canReadPm = enabled && includePm && hasPermission('pm.occurrences.view');
  const canReadPmBatches =
    enabled &&
    includePm &&
    (hasPermission('pm.assignments.view') || hasPermission('pm.occurrences.view'));
  const canReadChecklists =
    enabled && includePm && hasPermission('checklists.templates.view');
  const canReadInventory =
    enabled &&
    includeInventory &&
    (hasPermission('inventory.materials.view') || hasPermission('inventory.stock.view'));
  const canReadTeams = enabled && hasPermission('teams.read');

  const { overdueCutoffIso, upcomingFromIso, upcomingToIso } = useMemo(
    () => getDashboardTimeBounds(),
    []
  );

  // Assets summary + attention queue (UNDER_MAINTENANCE & INACTIVE)
  const assetSummaryQuery = useQuery({
    queryKey: dashboardKeys.assetSummary(),
    queryFn: ({ signal }) => assetsApi.getSummary({}, signal),
    enabled: canReadAssets,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const attentionAssetsQuery = useQuery({
    queryKey: dashboardKeys.assetsAttention(),
    queryFn: async ({ signal }) => {
      const [maintRes, inactiveRes] = await Promise.all([
        assetsApi.listAssets(
          { status: 'UNDER_MAINTENANCE', page: 1, page_size: 5, sort_by: 'updated_at', sort_desc: true },
          signal
        ),
        assetsApi.listAssets(
          { status: 'INACTIVE', page: 1, page_size: 5, sort_by: 'updated_at', sort_desc: true },
          signal
        ),
      ]);
      const combined = [...maintRes.items, ...inactiveRes.items];
      combined.sort(
        (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
      );
      return combined.slice(0, 5);
    },
    enabled: canReadAssets,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  // Work Order stage, overdue, priority, and origin counts
  const woOpenAssignedQuery = useQuery({
    queryKey: dashboardKeys.woCount('open-assigned'),
    queryFn: ({ signal }) =>
      workOrdersApi.list({ statuses: ['OPEN', 'ASSIGNED'], page: 1, page_size: 1 }, signal),
    enabled: canReadWorkOrders,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const woInProgressQuery = useQuery({
    queryKey: dashboardKeys.woCount('in-progress'),
    queryFn: ({ signal }) =>
      workOrdersApi.list({ statuses: ['IN_PROGRESS'], page: 1, page_size: 1 }, signal),
    enabled: canReadWorkOrders,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const woOnHoldQuery = useQuery({
    queryKey: dashboardKeys.woCount('on-hold'),
    queryFn: ({ signal }) =>
      workOrdersApi.list({ statuses: ['ON_HOLD'], page: 1, page_size: 1 }, signal),
    enabled: canReadWorkOrders,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const woPendingVerifyQuery = useQuery({
    queryKey: dashboardKeys.woCount('pending-verification'),
    queryFn: ({ signal }) =>
      workOrdersApi.list({ statuses: ['COMPLETED'], page: 1, page_size: 1 }, signal),
    enabled: canReadWorkOrders,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const woOverdueQuery = useQuery({
    queryKey: dashboardKeys.woCount('overdue'),
    queryFn: ({ signal }) =>
      workOrdersApi.list(
        {
          statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'],
          due_to: overdueCutoffIso,
          page: 1,
          page_size: 1,
        },
        signal
      ),
    enabled: canReadWorkOrders,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const woPmOriginQuery = useQuery({
    queryKey: dashboardKeys.woCount('pm-origin'),
    queryFn: ({ signal }) =>
      workOrdersApi.list(
        {
          statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'],
          source_type: 'PM_OCCURRENCE',
          page: 1,
          page_size: 1,
        },
        signal
      ),
    enabled: canReadWorkOrders,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const woCriticalPriorityQuery = useQuery({
    queryKey: dashboardKeys.woCount('priority-critical'),
    queryFn: ({ signal }) =>
      workOrdersApi.list(
        {
          statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'],
          priority: 'CRITICAL',
          page: 1,
          page_size: 1,
        },
        signal
      ),
    enabled: canReadWorkOrders,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const woHighPriorityQuery = useQuery({
    queryKey: dashboardKeys.woCount('priority-high'),
    queryFn: ({ signal }) =>
      workOrdersApi.list(
        {
          statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'],
          priority: 'HIGH',
          page: 1,
          page_size: 1,
        },
        signal
      ),
    enabled: canReadWorkOrders,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const woMediumPriorityQuery = useQuery({
    queryKey: dashboardKeys.woCount('priority-medium'),
    queryFn: ({ signal }) =>
      workOrdersApi.list(
        {
          statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'],
          priority: 'MEDIUM',
          page: 1,
          page_size: 1,
        },
        signal
      ),
    enabled: canReadWorkOrders,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const woUrgentQueueQuery = useQuery({
    queryKey: dashboardKeys.woQueue('urgent-top5'),
    queryFn: ({ signal }) =>
      workOrdersApi.list(
        {
          statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'],
          sort_by: 'due_at',
          sort_dir: 'asc',
          page: 1,
          page_size: 5,
        },
        signal
      ),
    enabled: canReadWorkOrders,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const woVerificationQueueQuery = useQuery({
    queryKey: dashboardKeys.woQueue('verification-top5'),
    queryFn: ({ signal }) =>
      workOrdersApi.list(
        {
          statuses: ['COMPLETED'],
          sort_by: 'created_at',
          sort_dir: 'desc',
          page: 1,
          page_size: 5,
        },
        signal
      ),
    enabled: canReadWorkOrders && includeVerificationQueue,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  // PM Today + Upcoming 7 Days + Active Batches
  const pmTodayQuery = useQuery({
    queryKey: dashboardKeys.pmToday(),
    queryFn: ({ signal }) => pmApi.getTodaySummary({}, signal),
    enabled: canReadPm,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const pmUpcomingQuery = useQuery({
    queryKey: dashboardKeys.pmUpcoming(upcomingFromIso, upcomingToIso),
    queryFn: ({ signal }) =>
      pmApi.getCalendar(
        { from_at: upcomingFromIso, to_at: upcomingToIso, page: 1, page_size: 200 },
        signal
      ),
    enabled: canReadPm,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const pmCalendarBreakdown = useMemo<PmCalendarBreakdown>(() => {
    const items: PmCalendarItem[] = pmUpcomingQuery.data?.items ?? [];
    let dueToday = 0;
    let upcoming = 0;
    let overdue = 0;
    let completed = 0;

    for (const item of items) {
      const state = item.due_state as string;
      if (state === 'COMPLETED') {
        completed += 1;
      } else if (state === 'OVERDUE' || item.is_overdue) {
        overdue += 1;
      } else if (state === 'DUE' || state === 'DUE_TODAY') {
        dueToday += 1;
      } else {
        upcoming += 1;
      }
    }

    return {
      dueToday,
      upcoming,
      overdue,
      completed,
      total: pmUpcomingQuery.data?.total ?? items.length,
    };
  }, [pmUpcomingQuery.data]);

  const pmActiveBatchesQuery = useQuery({
    queryKey: dashboardKeys.pmActiveBatches(),
    queryFn: ({ signal }) =>
      pmApi.listAssignmentBatches({ status: 'ACTIVE', page: 1, page_size: 1 }, signal),
    enabled: canReadPmBatches,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const checklistsQuery = useQuery({
    queryKey: dashboardKeys.checklistsTotal(),
    queryFn: ({ signal }) => checklistsApi.listChecklists({ page: 1, page_size: 1 }, signal),
    enabled: canReadChecklists,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  // Inventory Summary & Teams
  const inventorySummaryQuery = useQuery({
    queryKey: dashboardKeys.inventorySummary(),
    queryFn: ({ signal }) => inventoryApi.getSummary(signal),
    enabled: canReadInventory,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const teamsQuery = useQuery({
    queryKey: dashboardKeys.teamsList(),
    queryFn: () => teamsApi.listTeams(),
    enabled: canReadTeams,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const openAssigned = woOpenAssignedQuery.data?.total ?? 0;
  const inProgress = woInProgressQuery.data?.total ?? 0;
  const onHold = woOnHoldQuery.data?.total ?? 0;
  const pendingVerification = woPendingVerifyQuery.data?.total ?? 0;
  const activeTotal = openAssigned + inProgress + onHold;
  const pmOrigin = woPmOriginQuery.data?.total ?? 0;
  const criticalPriority = woCriticalPriorityQuery.data?.total ?? 0;
  const highPriority = woHighPriorityQuery.data?.total ?? 0;
  const mediumPriority = woMediumPriorityQuery.data?.total ?? 0;
  const lowPriority = Math.max(0, activeTotal - criticalPriority - highPriority - mediumPriority);

  const queries = [
    assetSummaryQuery,
    attentionAssetsQuery,
    woOpenAssignedQuery,
    woInProgressQuery,
    woOnHoldQuery,
    woPendingVerifyQuery,
    woOverdueQuery,
    woPmOriginQuery,
    woCriticalPriorityQuery,
    woHighPriorityQuery,
    woMediumPriorityQuery,
    woUrgentQueueQuery,
    woVerificationQueueQuery,
    pmTodayQuery,
    pmUpcomingQuery,
    pmActiveBatchesQuery,
    checklistsQuery,
    inventorySummaryQuery,
    teamsQuery,
  ];

  return {
    assetSummary: assetSummaryQuery.data ?? null,
    attentionAssets: attentionAssetsQuery.data ?? [],
    workOrders: {
      openAssigned,
      inProgress,
      onHold,
      pendingVerification,
      overdue: woOverdueQuery.data?.total ?? 0,
      activeTotal,
      pmOrigin,
      correctiveOrigin: Math.max(0, activeTotal - pmOrigin),
      criticalPriority,
      highPriority,
      mediumPriority,
      lowPriority,
    },
    urgentWorkOrders: woUrgentQueueQuery.data?.items ?? [],
    verificationQueue: woVerificationQueueQuery.data?.items ?? [],
    pmToday: pmTodayQuery.data ?? null,
    pmUpcoming7dCount: pmUpcomingQuery.data?.total ?? 0,
    pmCalendarBreakdown,
    pmActiveBatchesCount: pmActiveBatchesQuery.data?.total ?? 0,
    checklistsTotal: checklistsQuery.data?.total ?? 0,
    inventorySummary: inventorySummaryQuery.data ?? null,
    teams: teamsQuery.data ?? [],
    canReadAssets,
    canReadWorkOrders,
    canReadPm,
    canReadChecklists,
    canReadInventory,
    canReadTeams,
    isLoading: queries.some((q) => q.isLoading),
    isFetching: queries.some((q) => q.isFetching),
  };
}

export function useAdminGovernanceData(enabled = true): AdminGovernanceData {
  const { hasPermission } = useAuthStore();

  const canReadUsers = enabled && hasPermission('users.read');
  const canInviteUsers = enabled && hasPermission('users.invite');
  const canReadTeams = enabled && hasPermission('teams.read');
  const canReadShifts = enabled && hasPermission('shifts.read');
  const canReadLocations = enabled && hasPermission('locations.read');
  const canReadRoles = enabled && (hasPermission('rbac.roles.manage') || hasPermission('roles.read'));
  const canReadVendors = enabled && hasPermission('vendors.read');
  const canReadDocuments = enabled && hasPermission('documents.read');

  const usersQuery = useQuery({
    queryKey: dashboardKeys.usersTotal(),
    queryFn: () => usersApi.listUsers({ limit: 1 }),
    enabled: canReadUsers,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const pendingInvitesQuery = useQuery({
    queryKey: dashboardKeys.pendingInvites(),
    queryFn: () => usersApi.listInvitations('PENDING'),
    enabled: canInviteUsers,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const teamsQuery = useQuery({
    queryKey: dashboardKeys.teamsList(),
    queryFn: () => teamsApi.listTeams(),
    enabled: canReadTeams,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const shiftsQuery = useQuery({
    queryKey: dashboardKeys.shiftsList(),
    queryFn: () => shiftsApi.listShifts(),
    enabled: canReadShifts,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const locationsQuery = useQuery({
    queryKey: dashboardKeys.locationsTotal(),
    queryFn: ({ signal }) => locationsApi.listLocations({ page: 1, page_size: 1 }, signal),
    enabled: canReadLocations,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const locationTypesQuery = useQuery({
    queryKey: dashboardKeys.locationTypes(),
    queryFn: ({ signal }) => locationsApi.listLocationTypes({}, signal),
    enabled: canReadLocations,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const rolesQuery = useQuery({
    queryKey: dashboardKeys.rolesList(),
    queryFn: () => rolesApi.listRoles(),
    enabled: canReadRoles,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const vendorsQuery = useQuery({
    queryKey: dashboardKeys.vendorsList(),
    queryFn: ({ signal }) => vendorsApi.listVendors({}, signal),
    enabled: canReadVendors,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const documentsQuery = useQuery({
    queryKey: dashboardKeys.documentsSummary(),
    queryFn: ({ signal }) => documentsApi.getSummary(signal),
    enabled: canReadDocuments,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const queries = [
    usersQuery,
    pendingInvitesQuery,
    teamsQuery,
    shiftsQuery,
    locationsQuery,
    locationTypesQuery,
    rolesQuery,
    vendorsQuery,
    documentsQuery,
  ];

  return {
    usersTotal: usersQuery.data?.total ?? 0,
    pendingInvitesCount: pendingInvitesQuery.data?.length ?? 0,
    teamsCount: teamsQuery.data?.length ?? 0,
    shiftsCount: shiftsQuery.data?.length ?? 0,
    locationsTotal: locationsQuery.data?.total ?? 0,
    locationTypesCount: locationTypesQuery.data?.length ?? 0,
    rolesCount: rolesQuery.data?.length ?? 0,
    vendorsCount: vendorsQuery.data?.length ?? 0,
    documentsSummary: documentsQuery.data ?? null,
    canReadUsers,
    canInviteUsers,
    canReadTeams,
    canReadShifts,
    canReadLocations,
    canReadRoles,
    canReadVendors,
    canReadDocuments,
    isLoading: queries.some((q) => q.isLoading),
    isFetching: queries.some((q) => q.isFetching),
  };
}

export interface TechnicianSummaryCounts {
  ready: number;
  inProgress: number;
  overdue: number;
  completed: number;
}

export function useTechnicianSummaryCounts(overdueCutoffIso: string, enabled = true) {
  return useQuery({
    queryKey: dashboardKeys.technicianSummary(overdueCutoffIso),
    queryFn: async ({ signal }): Promise<TechnicianSummaryCounts> => {
      const [readyRes, inProgressRes, overdueRes, completedRes] = await Promise.all([
        workOrdersApi.list({ statuses: ['OPEN', 'ASSIGNED'], page: 1, page_size: 1 }, signal),
        workOrdersApi.list({ statuses: ['IN_PROGRESS'], page: 1, page_size: 1 }, signal),
        workOrdersApi.list(
          {
            statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'],
            due_to: overdueCutoffIso,
            page: 1,
            page_size: 1,
          },
          signal
        ),
        workOrdersApi.list(
          { statuses: ['COMPLETED', 'VERIFIED', 'CLOSED'], page: 1, page_size: 1 },
          signal
        ),
      ]);
      return {
        ready: readyRes.total ?? 0,
        inProgress: inProgressRes.total ?? 0,
        overdue: overdueRes.total ?? 0,
        completed: completedRes.total ?? 0,
      };
    },
    enabled,
    staleTime: 30_000,
  });
}

export function useRefreshDashboard(): () => Promise<void> {
  const queryClient = useQueryClient();

  return useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      queryClient.invalidateQueries({ queryKey: workOrdersKeys.all }),
    ]);
  }, [queryClient]);
}

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { Alert } from '@/components/feedback/Alert';
import { pmApi } from '@/features/preventive-maintenance/api/pm.api';
import { pmKeys } from '@/features/preventive-maintenance/api/pm.keys';
import {
  usePmAssignableAssetsQuery,
  usePmCalendarQuery,
} from '@/features/preventive-maintenance/hooks/usePmQueries';
import type { PmCalendarItem } from '@/features/preventive-maintenance/types/pm.types';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';

import { workOrdersApi } from '../api/workOrders.api';
import { workOrdersKeys } from '../api/workOrders.keys';
import { SubmissionDayDetailModal } from '../components/SubmissionDayDetailModal';
import { SubmissionHistoryMatrix } from '../components/SubmissionHistoryMatrix';
import type { WorkOrderSubmissionSummary } from '../types/execution.types';
import {
  buildCustomDayKeys,
  buildMonthDayKeys,
  endOfMonth,
  parseDateKey,
  startOfMonth,
  toDateKey,
  type SubmissionCellStatus,
  type SubmissionMachineRow,
  type SubmissionMatrixViewMode,
} from '../utils/submissionHistory.utils';

async function fetchAllSubmissionsInRange(
  fromIso: string,
  toIso: string,
  signal?: AbortSignal
): Promise<WorkOrderSubmissionSummary[]> {
  const all: WorkOrderSubmissionSummary[] = [];
  let page = 1;
  const pageSize = 200;

  while (true) {
    const res = await workOrdersApi.listSubmissions(
      {
        submitted_from: fromIso,
        submitted_to: toIso,
        page,
        page_size: pageSize,
      },
      signal
    );
    all.push(...res.items);
    if (all.length >= res.total || res.items.length === 0) break;
    page += 1;
    if (page > 50) break;
  }

  return all;
}

function localDayStartIso(date: Date): string {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0).toISOString();
}

function localDayEndIso(date: Date): string {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999).toISOString();
}

function rangeForView(
  viewMode: SubmissionMatrixViewMode,
  anchor: Date,
  customFrom: string,
  customTo: string
): { fromIso: string; toIso: string } | null {
  if (viewMode === 'custom') {
    if (!customFrom || !customTo || customFrom > customTo) return null;
    return {
      fromIso: localDayStartIso(parseDateKey(customFrom)),
      toIso: localDayEndIso(parseDateKey(customTo)),
    };
  }

  if (viewMode === 'day') {
    return {
      fromIso: localDayStartIso(anchor),
      toIso: localDayEndIso(anchor),
    };
  }

  if (viewMode === 'year') {
    const y = anchor.getFullYear();
    return {
      fromIso: localDayStartIso(new Date(y, 0, 1)),
      toIso: localDayEndIso(new Date(y, 11, 31)),
    };
  }

  const from = startOfMonth(anchor);
  const to = endOfMonth(anchor);
  return {
    fromIso: localDayStartIso(from),
    toIso: localDayEndIso(to),
  };
}

const ORG_WIDE_HISTORY_ROLES = ['ADMIN', 'MANAGER', 'SUPERVISOR'] as const;

const ORG_WIDE_WO_PERMISSIONS = [
  'work_orders.assign',
  'work_orders.approve',
  'work_orders.verify',
  'work_orders.close',
  'work_orders.cancel',
  'work_orders.update',
  'work_orders.view_scoped',
] as const;

export function SubmissionHistoryPage() {
  const { user, hasAnyRole } = useAuthStore();
  const permissions = user?.effective_permissions ?? [];
  const userId = user?.id;

  /** Admin / Manager / Supervisor (and other scoped WO roles) see all machines. */
  const hasOrgWideHistory =
    hasAnyRole([...ORG_WIDE_HISTORY_ROLES]) ||
    ORG_WIDE_WO_PERMISSIONS.some((p) => permissions.includes(p));

  /** Technicians only see machines/checklists from their own assignments & submissions. */
  const isTechnicianScoped = !hasOrgWideHistory;

  const canReadAllAssets = hasOrgWideHistory && permissions.includes('assets.read');
  const canViewPmCalendar =
    permissions.includes('pm.assignments.view') ||
    permissions.includes('pm.occurrences.view') ||
    permissions.includes('pm.schedules.view');

  const [viewMode, setViewMode] = useState<SubmissionMatrixViewMode>('month');
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailMachine, setDetailMachine] = useState<SubmissionMachineRow | null>(null);
  const [detailDateKey, setDetailDateKey] = useState<string | null>(null);
  const [detailStatus, setDetailStatus] = useState<SubmissionCellStatus | null>(null);
  const [detailSubmissions, setDetailSubmissions] = useState<WorkOrderSubmissionSummary[]>([]);

  const range = useMemo(
    () => rangeForView(viewMode, anchorDate, customFrom, customTo),
    [viewMode, anchorDate, customFrom, customTo]
  );

  const submissionsQuery = useQuery({
    queryKey: [
      ...workOrdersKeys.all,
      'submission-matrix',
      hasOrgWideHistory ? 'org' : 'mine',
      userId ?? null,
      range?.fromIso ?? null,
      range?.toIso ?? null,
    ],
    queryFn: ({ signal }) =>
      fetchAllSubmissionsInRange(range!.fromIso, range!.toIso, signal),
    enabled: Boolean(range),
    staleTime: 30_000,
  });

  const calendarQuery = usePmCalendarQuery(
    {
      from_at: range?.fromIso ?? '',
      to_at: range?.toIso ?? '',
      page: 1,
      page_size: 1000,
    },
    canViewPmCalendar && Boolean(range)
  );

  const calendarOverflowQuery = useQuery({
    queryKey: [
      ...pmKeys.all,
      'calendar-overflow',
      range?.fromIso ?? null,
      range?.toIso ?? null,
      calendarQuery.data?.total ?? 0,
    ],
    queryFn: async ({ signal }) => {
      const total = calendarQuery.data?.total ?? 0;
      const items: PmCalendarItem[] = [];
      let page = 2;
      const pageSize = 1000;
      while (items.length + (calendarQuery.data?.items.length ?? 0) < total && page <= 20) {
        const res = await pmApi.getCalendar(
          {
            from_at: range!.fromIso,
            to_at: range!.toIso,
            page,
            page_size: pageSize,
          },
          signal
        );
        items.push(...res.items);
        if (res.items.length === 0) break;
        page += 1;
      }
      return items;
    },
    enabled:
      canViewPmCalendar &&
      Boolean(range) &&
      Boolean(calendarQuery.data && calendarQuery.data.total > calendarQuery.data.items.length),
    staleTime: 30_000,
  });

  const assetsQuery = usePmAssignableAssetsQuery(canReadAllAssets);

  const conformityByWorkOrderId = useMemo(() => {
    const map = new Map<string, 'conforming' | 'non_conforming'>();
    for (const sub of submissionsQuery.data ?? []) {
      if (typeof sub.is_conforming === 'boolean') {
        map.set(sub.work_order_id, sub.is_conforming ? 'conforming' : 'non_conforming');
      }
    }
    return map;
  }, [submissionsQuery.data]);

  const relevantCalendarItems = useMemo(() => {
    const items = [
      ...(calendarQuery.data?.items ?? []),
      ...(calendarOverflowQuery.data ?? []),
    ];
    if (!isTechnicianScoped || !userId) return items;
    return items.filter(
      (item) =>
        item.assignee_user_id === userId ||
        // Keep team-assigned calendar rows; BE already scopes for techs without view_scoped
        item.assignee_type === 'TEAM'
    );
  }, [calendarQuery.data?.items, calendarOverflowQuery.data, isTechnicianScoped, userId]);

  const dueDateKeysByAsset = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const item of relevantCalendarItems) {
      if (!item.asset_id || !item.due_at) continue;
      // Team-assigned occurrences completed by another team member should not mark
      // a Technician's personal matrix cell as non-conforming.
      if (
        isTechnicianScoped &&
        item.assignee_type === 'TEAM' &&
        item.occurrence_status === 'COMPLETED'
      ) {
        continue;
      }
      const key = toDateKey(new Date(item.due_at));
      const set = map.get(item.asset_id) ?? new Set<string>();
      set.add(key);
      map.set(item.asset_id, set);
    }
    return map;
  }, [relevantCalendarItems, isTechnicianScoped]);

  const machines = useMemo<SubmissionMachineRow[]>(() => {
    const map = new Map<string, SubmissionMachineRow>();

    // Org-wide roles: seed every active asset so the full shop floor appears.
    if (hasOrgWideHistory) {
      for (const asset of assetsQuery.data?.items ?? []) {
        map.set(asset.id, {
          assetId: asset.id,
          assetCode: asset.asset_code,
          assetName: asset.name,
          isBreakdown: asset.status === 'UNDER_MAINTENANCE',
        });
      }
    }

    // Assigned / due machines from PM calendar (technicians: only their relevant rows).
    for (const item of relevantCalendarItems) {
      if (!item.asset_id) continue;
      const existing = map.get(item.asset_id);
      if (existing) continue;
      map.set(item.asset_id, {
        assetId: item.asset_id,
        assetCode: item.asset_code_snapshot ?? '',
        assetName: item.asset_name_snapshot ?? item.asset_code_snapshot ?? 'Asset',
        isBreakdown: false,
      });
    }

    // Machines the caller has already submitted for (BE scopes tech to own submissions).
    for (const sub of submissionsQuery.data ?? []) {
      if (!sub.asset_id) continue;
      const existing = map.get(sub.asset_id);
      if (existing) continue;
      map.set(sub.asset_id, {
        assetId: sub.asset_id,
        assetCode: sub.asset_code ?? '',
        assetName: sub.asset_name ?? sub.asset_code ?? 'Asset',
        isBreakdown: false,
      });
    }

    return Array.from(map.values()).sort((a, b) =>
      a.assetName.localeCompare(b.assetName, undefined, { sensitivity: 'base' })
    );
  }, [
    hasOrgWideHistory,
    assetsQuery.data?.items,
    relevantCalendarItems,
    submissionsQuery.data,
  ]);

  const handleDownloadPdf = () => {
    try {
      window.print();
    } catch {
      toast.error('Unable to open the print dialog for PDF download.');
    }
  };

  const handleCellClick = (payload: {
    machine: SubmissionMachineRow;
    dateKey: string;
    status: SubmissionCellStatus;
    submissions: WorkOrderSubmissionSummary[];
  }) => {
    setDetailMachine(payload.machine);
    setDetailDateKey(payload.dateKey);
    setDetailStatus(payload.status);
    setDetailSubmissions(payload.submissions);
    setDetailOpen(true);
  };

  const dayCountHint =
    viewMode === 'month'
      ? buildMonthDayKeys(anchorDate).length
      : viewMode === 'custom'
        ? buildCustomDayKeys(customFrom, customTo).length
        : viewMode === 'year'
          ? 12
          : 1;

  return (
    <div className="space-y-4" data-testid="submission-history-page">
      {(submissionsQuery.isError || calendarQuery.isError) && (
        <Alert type="error" title="Unable to load submission history">
          {(submissionsQuery.error as { message?: string } | null)?.message ||
            (calendarQuery.error as { message?: string } | null)?.message ||
            'Could not load submission matrix data. Try refreshing.'}
        </Alert>
      )}

      {!range && viewMode === 'custom' && (
        <Alert type="info" title="Choose a custom range">
          Select both From and To dates to load the submission matrix ({dayCountHint} day columns
          max 62).
        </Alert>
      )}

      <SubmissionHistoryMatrix
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        anchorDate={anchorDate}
        onAnchorDateChange={setAnchorDate}
        customFrom={customFrom}
        customTo={customTo}
        onCustomFromChange={setCustomFrom}
        onCustomToChange={setCustomTo}
        machines={machines}
        submissions={submissionsQuery.data ?? []}
        dueDateKeysByAsset={dueDateKeysByAsset}
        workingDays={calendarQuery.data?.working_days}
        technicianMode={isTechnicianScoped}
        conformityByWorkOrderId={conformityByWorkOrderId}
        isLoading={
          Boolean(range) &&
          (submissionsQuery.isLoading ||
            (canReadAllAssets && assetsQuery.isLoading) ||
            (canViewPmCalendar &&
              (calendarQuery.isLoading || calendarOverflowQuery.isLoading)))
        }
        isFetching={
          submissionsQuery.isFetching ||
          calendarQuery.isFetching ||
          calendarOverflowQuery.isFetching ||
          assetsQuery.isFetching
        }
        onRefresh={() => {
          void submissionsQuery.refetch();
          if (canViewPmCalendar) void calendarQuery.refetch();
          if (canReadAllAssets) void assetsQuery.refetch();
        }}
        onDownloadPdf={handleDownloadPdf}
        onCellClick={handleCellClick}
      />

      <SubmissionDayDetailModal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        machine={detailMachine}
        dateKey={detailDateKey}
        status={detailStatus}
        submissions={detailSubmissions}
        technicianMode={isTechnicianScoped}
      />
    </div>
  );
}

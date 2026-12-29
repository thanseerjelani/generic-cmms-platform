import { Download, ExternalLink, Layers, Plus, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { useWorkOrderDetailQuery } from '@/features/work-orders/hooks/useWorkOrderQueries';
import { WorkOrderStatusBadge } from '@/features/work-orders/components/WorkOrderStatusBadge';
import { useAuthStore } from '@/store/auth.store';

import { pmApi } from '../api/pm.api';
import { AssignmentBatchesDrawer } from '../components/AssignmentBatchesDrawer';
import { AssignmentCalendarPanel } from '../components/AssignmentCalendarPanel';
import { AssignCheckpointsModal } from '../components/dialogs/AssignCheckpointsModal';
import { SearchableFilterSelect } from '../components/SearchableFilterSelect';
import { TodayAssignedCheckpointsPanel } from '../components/TodayAssignedCheckpointsPanel';
import { toDateKey } from '../utils/pm.utils';
import {
  useAssignmentBatchesQuery,
  usePmAssignableAssetsQuery,
  usePmAssignableUsersQuery,
  usePmCalendarQuery,
  usePmTodaySummaryQuery,
  usePublishedChecklistsCatalogQuery,
} from '../hooks/usePmQueries';
import type {
  AssignmentBatchDetail,
  PmCalendarItem,
  PmCalendarViewMode,
  PmIntervalUnit,
} from '../types/pm.types';

function computeCalendarWindow(
  viewMode: PmCalendarViewMode,
  anchorDate: Date,
  assignedFrom: string,
  assignedTo: string
): { from_at: string; to_at: string } {
  if (assignedFrom && assignedTo) {
    return {
      from_at: `${assignedFrom}T00:00:00Z`,
      to_at: `${assignedTo}T23:59:59Z`,
    };
  }
  const year = anchorDate.getFullYear();
  const month = anchorDate.getMonth();
  if (viewMode === 'MONTH') {
    const start = new Date(Date.UTC(year, month, 1, 0, 0, 0));
    start.setUTCDate(start.getUTCDate() - 7);
    const end = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59));
    end.setUTCDate(end.getUTCDate() + 7);
    return { from_at: start.toISOString(), to_at: end.toISOString() };
  }
  if (viewMode === 'WEEK') {
    const start = new Date(anchorDate);
    start.setDate(anchorDate.getDate() - anchorDate.getDay());
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return {
      from_at: `${toDateKey(start)}T00:00:00Z`,
      to_at: `${toDateKey(end)}T23:59:59Z`,
    };
  }
  if (viewMode === 'DAY') {
    const k = toDateKey(anchorDate);
    return { from_at: `${k}T00:00:00Z`, to_at: `${k}T23:59:59Z` };
  }
  // AGENDA: 90-day window starting 14 days ago
  const start = new Date(anchorDate);
  start.setDate(start.getDate() - 14);
  const end = new Date(anchorDate);
  end.setDate(end.getDate() + 76);
  return {
    from_at: `${toDateKey(start)}T00:00:00Z`,
    to_at: `${toDateKey(end)}T23:59:59Z`,
  };
}

export function PmAssignmentsPage() {
  const { user } = useAuthStore();
  const perms = user?.effective_permissions ?? [];
  const canCreate = perms.includes('pm.assignments.create');
  const canReadWorkOrders = perms.includes('work_orders.read');
  const canReadAssets = perms.includes('assets.read');
  const canReadChecklists = perms.includes('checklists.templates.view');
  const canReadUsers = perms.includes('users.read');

  const [viewMode, setViewMode] = useState<PmCalendarViewMode>('MONTH');
  const [cadenceFilter, setCadenceFilter] = useState<PmIntervalUnit | 'ALL'>('ALL');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => toDateKey(new Date()));

  const [assetFilter, setAssetFilter] = useState('');
  const [checklistFilter, setChecklistFilter] = useState('');
  const [technicianFilter, setTechnicianFilter] = useState('');
  const [assignedFrom, setAssignedFrom] = useState('');
  const [assignedTo, setAssignedTo] = useState('');

  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [editingBatch, setEditingBatch] = useState<AssignmentBatchDetail | null>(null);
  const [batchesDrawerOpen, setBatchesDrawerOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<PmCalendarItem | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const windowRange = useMemo(
    () => computeCalendarWindow(viewMode, anchorDate, assignedFrom, assignedTo),
    [viewMode, anchorDate, assignedFrom, assignedTo]
  );

  const calendarParams = useMemo(
    () => ({
      from_at: windowRange.from_at,
      to_at: windowRange.to_at,
      asset_id: assetFilter || undefined,
      checklist_template_id: checklistFilter || undefined,
      assignee_user_id: technicianFilter || undefined,
      interval_unit: cadenceFilter === 'ALL' ? undefined : cadenceFilter,
      page: 1,
      page_size: 500,
    }),
    [windowRange, assetFilter, checklistFilter, technicianFilter, cadenceFilter]
  );

  const todayParams = useMemo(() => {
    const dayStart = new Date(`${selectedDateKey}T00:00:00`);
    const dayEnd = new Date(`${selectedDateKey}T23:59:59.999`);
    return {
      asset_id: assetFilter || undefined,
      checklist_template_id: checklistFilter || undefined,
      assignee_user_id: technicianFilter || undefined,
      interval_unit: cadenceFilter === 'ALL' ? undefined : cadenceFilter,
      from_at: Number.isNaN(dayStart.getTime()) ? undefined : dayStart.toISOString(),
      to_at: Number.isNaN(dayEnd.getTime()) ? undefined : dayEnd.toISOString(),
    };
  }, [selectedDateKey, assetFilter, checklistFilter, technicianFilter, cadenceFilter]);

  const calendarQuery = usePmCalendarQuery(calendarParams);
  const todayQuery = usePmTodaySummaryQuery(todayParams);
  const batchesQuery = useAssignmentBatchesQuery({ page: 1, page_size: 20 });
  const assetsQuery = usePmAssignableAssetsQuery(canReadAssets);
  const catalogQuery = usePublishedChecklistsCatalogQuery(canReadChecklists);
  const usersQuery = usePmAssignableUsersQuery(canReadUsers, { role_code: 'TECHNICIAN' });

  const machineFilterOptions = useMemo(() => {
    if (canReadAssets && assetsQuery.data?.items) {
      return assetsQuery.data.items.map((a) => ({
        id: a.id,
        label: `${a.name} (${a.asset_code})`,
      }));
    }
    const map = new Map<string, string>();
    for (const item of calendarQuery.data?.items ?? []) {
      if (!item.asset_id || map.has(item.asset_id)) continue;
      const name = item.asset_name_snapshot || item.asset_code_snapshot || item.asset_id;
      const code = item.asset_code_snapshot ? ` (${item.asset_code_snapshot})` : '';
      map.set(item.asset_id, `${name}${code}`);
    }
    return Array.from(map.entries())
      .map(([id, label]) => ({ id, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [canReadAssets, assetsQuery.data?.items, calendarQuery.data?.items]);

  const checklistFilterOptions = useMemo(() => {
    if (canReadChecklists && catalogQuery.data) {
      return catalogQuery.data.map((cat) => ({
        id: cat.checklistId,
        label: cat.checklistName,
      }));
    }
    const map = new Map<string, string>();
    for (const item of calendarQuery.data?.items ?? []) {
      for (const src of item.checklist_sources_snapshot ?? []) {
        const srcName =
          src.checklist_template_name_snapshot ||
          src.checklist_template_code_snapshot ||
          'Checklist';
        if (src.checklist_template_id && !map.has(src.checklist_template_id)) {
          map.set(src.checklist_template_id, srcName);
        }
      }
      if (
        item.checklist_template_id &&
        item.checklist_template_name_snapshot &&
        !map.has(item.checklist_template_id)
      ) {
        map.set(item.checklist_template_id, item.checklist_template_name_snapshot);
      }
    }
    return Array.from(map.entries())
      .map(([id, label]) => ({ id, label }))
      .sort((a, b) => (a.label ?? '').localeCompare(b.label ?? ''));
  }, [canReadChecklists, catalogQuery.data, calendarQuery.data?.items]);

  const technicianFilterOptions = useMemo(() => {
    if (canReadUsers && usersQuery.data?.items) {
      return usersQuery.data.items.map((tech) => ({
        id: tech.id,
        label: tech.full_name,
        searchText: `${tech.full_name} ${tech.email} ${tech.user_code ?? ''}`,
      }));
    }
    const map = new Map<string, { label: string; searchText: string }>();
    for (const item of calendarQuery.data?.items ?? []) {
      if (item.assignee_type !== 'TECHNICIAN' || !item.assignee_user_id) continue;
      if (map.has(item.assignee_user_id)) continue;
      const label = item.assignee_name_snapshot || item.assignee_user_id;
      map.set(item.assignee_user_id, { label, searchText: label });
    }
    return Array.from(map.entries())
      .map(([id, opt]) => ({ id, ...opt }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [canReadUsers, usersQuery.data?.items, calendarQuery.data?.items]);

  const selectedWoQuery = useWorkOrderDetailQuery(
    selectedItem?.work_order_id,
    Boolean(selectedItem?.work_order_id) && canReadWorkOrders
  );

  const handleNavigatePeriod = (direction: -1 | 1) => {
    setAnchorDate((prev) => {
      const next = new Date(prev);
      if (viewMode === 'MONTH' || viewMode === 'AGENDA') {
        next.setMonth(prev.getMonth() + direction);
      } else if (viewMode === 'WEEK') {
        next.setDate(prev.getDate() + direction * 7);
      } else {
        next.setDate(prev.getDate() + direction);
        setSelectedDateKey(toDateKey(next));
      }
      return next;
    });
  };

  const handleJumpToday = () => {
    const today = new Date();
    setAnchorDate(today);
    setSelectedDateKey(toDateKey(today));
  };

  const handleSelectYearMonth = (year: number, monthIndex: number) => {
    setAnchorDate(new Date(year, monthIndex, 1));
  };

  const handleRefresh = () => {
    void calendarQuery.refetch();
    void todayQuery.refetch();
    void batchesQuery.refetch();
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const blob = await pmApi.exportCalendarCsv({
        from_at: windowRange.from_at,
        to_at: windowRange.to_at,
        asset_id: assetFilter || undefined,
        checklist_template_id: checklistFilter || undefined,
        assignee_user_id: technicianFilter || undefined,
        interval_unit: cadenceFilter === 'ALL' ? undefined : cadenceFilter,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pm-assignments-${toDateKey(anchorDate)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Filter & Action Bar */}
      <div className="rounded-lg border border-border bg-card p-3 shadow-card">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Machine:</span>
              <SearchableFilterSelect
                ariaLabel="Filter by machine"
                value={assetFilter}
                onChange={setAssetFilter}
                allLabel="All machines"
                searchPlaceholder="Search machines..."
                options={machineFilterOptions.map((asset) => ({
                  value: asset.id,
                  label: asset.label,
                }))}
                className="min-w-[155px] max-w-[200px]"
              />
            </div>

            <SearchableFilterSelect
              ariaLabel="Filter by checklist"
              value={checklistFilter}
              onChange={setChecklistFilter}
              allLabel="All checklists"
              searchPlaceholder="Search checklists..."
              options={checklistFilterOptions.map((cat) => ({
                value: cat.id,
                label: cat.label ?? 'Checklist',
              }))}
            />

            <SearchableFilterSelect
              ariaLabel="Filter by technician"
              value={technicianFilter}
              onChange={setTechnicianFilter}
              allLabel="All technicians"
              searchPlaceholder="Search technicians..."
              options={technicianFilterOptions.map((tech) => ({
                value: tech.id,
                label: tech.label,
                searchText: tech.searchText,
              }))}
            />

            <div className="flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1">
              <input
                type="date"
                aria-label="Assigned from"
                value={assignedFrom}
                onChange={(e) => setAssignedFrom(e.target.value)}
                className="bg-transparent font-mono text-xs text-foreground focus:outline-none"
              />
              <span className="text-xs text-muted-foreground">→</span>
              <input
                type="date"
                aria-label="Assigned to"
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="bg-transparent font-mono text-xs text-foreground focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0 xl:ml-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setBatchesDrawerOpen(true)}
            >
              <Layers className="mr-1.5 h-3.5 w-3.5" />
              Batches ({batchesQuery.data?.total ?? 0})
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              isLoading={exporting}
              onClick={() => void handleExportCsv()}
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              Download
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              isLoading={calendarQuery.isFetching || todayQuery.isFetching}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              Refresh
            </Button>
            {canCreate && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => {
                  setEditingBatch(null);
                  setAssignModalOpen(true);
                }}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                New Assignment
              </Button>
            )}
          </div>
        </div>
      </div>

      {feedbackMsg && <Alert type="success">{feedbackMsg}</Alert>}

      {calendarQuery.isError && (
        <Alert type="error">
          Unable to load persisted PM Calendar entries. Please refresh or check permissions.
        </Alert>
      )}
      {todayQuery.isError && (
        <Alert type="error">
          Unable to load today&apos;s assigned PM checkpoints summary.
        </Alert>
      )}

      {/* Main Split View: Calendar (left) + Today Assigned Checkpoints (right) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 xl:h-[calc(100vh-11.5rem)] xl:min-h-[540px] xl:items-stretch">
        <div className="xl:col-span-8 xl:h-full xl:overflow-hidden">
          <AssignmentCalendarPanel
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            cadenceFilter={cadenceFilter}
            onCadenceFilterChange={setCadenceFilter}
            anchorDate={anchorDate}
            selectedDateKey={selectedDateKey}
            onSelectDateKey={setSelectedDateKey}
            onNavigatePeriod={handleNavigatePeriod}
            onJumpToday={handleJumpToday}
            onSelectYearMonth={handleSelectYearMonth}
            items={calendarQuery.data?.items ?? []}
            isLoading={calendarQuery.isLoading}
            workingDays={calendarQuery.data?.working_days}
            onSelectItem={setSelectedItem}
          />
        </div>

        <div className="xl:col-span-4 xl:h-full xl:overflow-hidden">
          <TodayAssignedCheckpointsPanel
            machineCount={todayQuery.data?.machine_count ?? 0}
            totalCheckpointCount={todayQuery.data?.total_checkpoint_count ?? 0}
            machines={todayQuery.data?.machines ?? []}
            isLoading={todayQuery.isLoading}
            selectedDateKey={selectedDateKey}
            canOpenWorkOrder={canReadWorkOrders}
          />
        </div>
      </div>

      {/* Selected Calendar Item Quick Detail Strip */}
      {selectedItem && (
        <div className="rounded-lg border border-border bg-card p-4 shadow-card space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-sm font-semibold text-foreground">
                  {selectedItem.asset_name_snapshot || selectedItem.asset_code_snapshot} —{' '}
                  {selectedItem.is_multi_checklist && selectedItem.checklist_sources_snapshot?.length
                    ? `${selectedItem.checklist_sources_snapshot[0].checklist_template_name_snapshot} (+${selectedItem.checklist_sources_snapshot.length - 1} more)`
                    : selectedItem.checklist_template_name_snapshot}
                </h3>
                {selectedItem.occurrence_code && (
                  <span className="rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground">
                    {selectedItem.occurrence_code}
                    {selectedItem.occurrence_status ? ` · ${selectedItem.occurrence_status}` : ''}
                  </span>
                )}
              </div>
              <p className="font-mono text-xs text-muted-foreground">
                Due: {selectedItem.due_at} · Schedule: {selectedItem.schedule_code} · State:{' '}
                {selectedItem.due_state}
                {selectedItem.assignee_name_snapshot
                  ? ` · Assignee: ${selectedItem.assignee_name_snapshot}`
                  : ''}
              </p>

              {/* Multi-Checklist Sources */}
              {selectedItem.checklist_sources_snapshot &&
                selectedItem.checklist_sources_snapshot.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {selectedItem.checklist_sources_snapshot.map((src) => (
                      <span
                        key={src.checklist_template_version_id}
                        className="rounded border border-info/30 bg-info/10 px-2 py-0.5 font-mono text-[10px] text-info"
                      >
                        {src.checklist_template_code_snapshot} ·{' '}
                        {src.checklist_template_name_snapshot} (v
                        {src.checklist_version_number_snapshot})
                      </span>
                    ))}
                  </div>
                )}

              {/* Authoritative Core Work Order Link & Status */}
              {selectedItem.work_order_id && (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                  <span className="text-muted-foreground">Core Work Order:</span>
                  {selectedWoQuery.data ? (
                    <>
                      <WorkOrderStatusBadge status={selectedWoQuery.data.status} />
                      <Link
                        to={`/work-orders/${selectedItem.work_order_id}`}
                        className="inline-flex items-center gap-1 font-mono font-semibold text-primary hover:underline"
                      >
                        {selectedWoQuery.data.work_order_number}
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    </>
                  ) : (
                    <Link
                      to={`/work-orders/${selectedItem.work_order_id}`}
                      className="inline-flex items-center gap-1 font-mono font-semibold text-primary hover:underline"
                    >
                      Open Work Order
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                  )}
                </div>
              )}
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => setSelectedItem(null)}>
              Close
            </Button>
          </div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {selectedItem.checkpoints.map((cp) => (
              <div
                key={cp.schedule_checkpoint_rule_id}
                className="flex items-center justify-between rounded border border-border bg-muted/30 px-3 py-2 text-xs"
              >
                <div className="min-w-0 pr-2">
                  <span className="mr-2 font-mono font-semibold text-foreground">
                    {cp.checkpoint_code_snapshot}
                  </span>
                  <span className="text-foreground">{cp.prompt_snapshot}</span>
                  {cp.checklist_template_name_snapshot && (
                    <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                      {cp.checklist_template_code_snapshot} · {cp.checklist_template_name_snapshot}
                    </div>
                  )}
                </div>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                  Every {cp.interval_value} {cp.interval_unit}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <AssignCheckpointsModal
        isOpen={assignModalOpen}
        onClose={() => {
          setAssignModalOpen(false);
          setEditingBatch(null);
        }}
        editingBatch={editingBatch}
        onSuccess={(msg) => setFeedbackMsg(msg)}
      />

      <AssignmentBatchesDrawer
        isOpen={batchesDrawerOpen}
        onClose={() => setBatchesDrawerOpen(false)}
        onEditDraft={(batch) => {
          setEditingBatch(batch);
          setAssignModalOpen(true);
        }}
        onFeedback={(msg) => setFeedbackMsg(msg)}
      />
    </div>
  );
}

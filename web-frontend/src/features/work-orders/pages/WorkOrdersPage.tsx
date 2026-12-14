import {
  ArrowRight,
  ClipboardList,
  LayoutGrid,
  LayoutList,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import {
  SortableTableHeader,
  TablePagination,
  sortTableItems,
  type SortDirection,
} from '@/components/ui/TablePagination';
import {
  usePmAssignableAssetsQuery,
  usePmAssignableTeamsQuery,
  usePmAssignableUsersQuery,
} from '@/features/preventive-maintenance/hooks/usePmQueries';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

import { WorkOrderStatusBadge } from '../components/WorkOrderStatusBadge';
import { useWorkOrdersListQuery } from '../hooks/useWorkOrderQueries';
import type {
  WorkOrderListParams,
  WorkOrderPriority,
  WorkOrderSortBy,
  WorkOrderSourceType,
  WorkOrderStatus,
  WorkOrderViewTab,
  WorkType,
} from '../types/workOrder.types';
import {
  formatDateTime,
  formatSourceLabel,
  getPriorityBadgeClass,
  VIEW_TAB_STATUSES,
} from '../utils/workOrderStatus';

const VIEW_TABS: Array<{ id: WorkOrderViewTab; label: string }> = [
  { id: 'ALL', label: 'All Work Orders' },
  { id: 'ACTIVE', label: 'Active' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'HISTORY', label: 'History' },
];

const STATUS_OPTIONS: WorkOrderStatus[] = [
  'OPEN',
  'ASSIGNED',
  'IN_PROGRESS',
  'ON_HOLD',
  'COMPLETED',
  'VERIFIED',
  'CLOSED',
  'CANCELLED',
];

const PRIORITY_OPTIONS: WorkOrderPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const WORK_TYPE_OPTIONS: WorkType[] = [
  'PM',
  'CBM',
  'PDM',
  'CORRECTIVE',
  'BREAKDOWN',
  'EMERGENCY',
  'INSPECTION',
];
const SOURCE_TYPE_OPTIONS: WorkOrderSourceType[] = [
  'PM_OCCURRENCE',
  'MANUAL',
  'WORK_REQUEST',
  'CBM_ALARM',
  'PDM_PREDICTION',
  'INSPECTION',
  'EMERGENCY',
];

export function WorkOrdersPage() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const permissions = user?.effective_permissions ?? [];

  const [viewTab, setViewTab] = useState<WorkOrderViewTab>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<WorkOrderStatus | ''>('');
  const [priorityFilter, setPriorityFilter] = useState<WorkOrderPriority | ''>('');
  const [workTypeFilter, setWorkTypeFilter] = useState<WorkType | ''>('');
  const [sourceTypeFilter, setSourceTypeFilter] = useState<WorkOrderSourceType | ''>('');
  const [assetFilter, setAssetFilter] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [dueFrom, setDueFrom] = useState('');
  const [dueTo, setDueTo] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [sortBy, setSortBy] = useState<WorkOrderSortBy>('created_at');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [localSortField, setLocalSortField] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const canReadAssets = permissions.includes('assets.read');
  const canReadUsers = permissions.includes('users.read');
  const canReadTeams = permissions.includes('teams.read');

  const assetsQuery = usePmAssignableAssetsQuery(canReadAssets);
  const usersQuery = usePmAssignableUsersQuery(canReadUsers);
  const teamsQuery = usePmAssignableTeamsQuery(canReadTeams);

  const queryParams = useMemo<WorkOrderListParams>(() => {
    const [assigneeKind, assigneeId] = assigneeFilter.includes(':')
      ? assigneeFilter.split(':', 2)
      : ['', ''];
    const tabStatuses = VIEW_TAB_STATUSES[viewTab];
    return {
      status: statusFilter || undefined,
      statuses: !statusFilter && tabStatuses ? tabStatuses : undefined,
      priority: priorityFilter || undefined,
      work_type: workTypeFilter || undefined,
      source_type: sourceTypeFilter || undefined,
      asset_id: assetFilter || undefined,
      assignee_user_id: assigneeKind === 'USER' && assigneeId ? assigneeId : undefined,
      assignee_team_id: assigneeKind === 'TEAM' && assigneeId ? assigneeId : undefined,
      due_from: dueFrom ? `${dueFrom}T00:00:00Z` : undefined,
      due_to: dueTo ? `${dueTo}T23:59:59Z` : undefined,
      search: searchInput.trim() || undefined,
      sort_by: sortBy,
      sort_dir: sortDir,
      page,
      page_size: pageSize,
    };
  }, [
    viewTab,
    statusFilter,
    priorityFilter,
    workTypeFilter,
    sourceTypeFilter,
    assetFilter,
    assigneeFilter,
    dueFrom,
    dueTo,
    searchInput,
    sortBy,
    sortDir,
    page,
    pageSize,
  ]);

  const listQuery = useWorkOrdersListQuery(queryParams);
  const items = listQuery.data?.items ?? [];
  const visibleItems = useMemo(() => {
    if (localSortField !== 'machine' && localSortField !== 'assignee') return items;
    return sortTableItems(items, localSortField, sortDir, {
      machine: (wo) => wo.asset_name || wo.asset_code || wo.asset_id,
      assignee: (wo) =>
        wo.assignee_name ||
        (wo.active_assignment?.assignee_type === 'TEAM'
          ? 'Team Assigned'
          : wo.active_assignment?.assignee_type === 'USER'
            ? 'Technician Assigned'
            : 'Unassigned'),
    });
  }, [items, localSortField, sortDir]);

  const handleHeaderSort = (field: WorkOrderSortBy | 'machine' | 'assignee') => {
    if (field === 'machine' || field === 'assignee') {
      if (localSortField === field) {
        setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      } else {
        setLocalSortField(field);
        setSortDir('asc');
      }
      return;
    }
    setLocalSortField(null);
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir('asc');
    }
    setPage(1);
  };
  const total = listQuery.data?.total ?? 0;

  const resetFilters = () => {
    setSearchInput('');
    setStatusFilter('');
    setPriorityFilter('');
    setWorkTypeFilter('');
    setSourceTypeFilter('');
    setAssetFilter('');
    setAssigneeFilter('');
    setDueFrom('');
    setDueTo('');
    setPage(1);
  };

  const hasFilters = Boolean(
    searchInput ||
      statusFilter ||
      priorityFilter ||
      workTypeFilter ||
      sourceTypeFilter ||
      assetFilter ||
      assigneeFilter ||
      dueFrom ||
      dueTo
  );

  const errorStatus = (listQuery.error as { response?: { status?: number } } | null)?.response
    ?.status;

  return (
    <div className="space-y-4">
      {/* View Tabs & Header Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 shadow-card">
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Work Order views">
          {VIEW_TABS.map((tab) => {
            const active = viewTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setViewTab(tab.id);
                  setStatusFilter('');
                  setPage(1);
                }}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {hasFilters && (
            <Button type="button" size="sm" variant="ghost" onClick={resetFilters}>
              <X className="mr-1 h-3.5 w-3.5" />
              Clear Filters
            </Button>
          )}
          <div
            className="inline-flex rounded-md border border-border bg-background p-0.5"
            role="group"
            aria-label="Work Order layout view"
          >
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              title="List view"
              className={cn(
                'inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors',
                viewMode === 'list'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <LayoutList className="h-3.5 w-3.5" />
              List
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-pressed={viewMode === 'grid'}
              title="Grid view"
              className={cn(
                'inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors',
                viewMode === 'grid'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Grid
            </button>
          </div>
          <select
            aria-label="Sort work orders"
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [col, dir] = e.target.value.split(':') as [WorkOrderSortBy, SortDirection];
              setLocalSortField(null);
              setSortBy(col);
              setSortDir(dir);
              setPage(1);
            }}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
          >
            <option value="created_at:desc">Latest First</option>
            <option value="due_at:asc">Due Date (Earliest)</option>
            <option value="due_at:desc">Due Date (Latest)</option>
            <option value="priority:desc">Priority</option>
          </select>
          <Button
            type="button"
            size="sm"
            variant="outline"
            isLoading={listQuery.isFetching}
            onClick={() => void listQuery.refetch()}
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-card p-3 shadow-card md:grid-cols-4 xl:grid-cols-8">
        <div className="relative md:col-span-2">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            type="search"
            aria-label="Search work orders"
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setPage(1);
            }}
            placeholder="Search WO number or title..."
            className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as WorkOrderStatus | '');
            setPage(1);
          }}
          className="h-9 rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
        >
          <option value="">All Statuses</option>
          {STATUS_OPTIONS.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by priority"
          value={priorityFilter}
          onChange={(e) => {
            setPriorityFilter(e.target.value as WorkOrderPriority | '');
            setPage(1);
          }}
          className="h-9 rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
        >
          <option value="">All Priorities</option>
          {PRIORITY_OPTIONS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by type"
          value={workTypeFilter}
          onChange={(e) => {
            setWorkTypeFilter(e.target.value as WorkType | '');
            setPage(1);
          }}
          className="h-9 rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
        >
          <option value="">All Types</option>
          {WORK_TYPE_OPTIONS.map((wt) => (
            <option key={wt} value={wt}>
              {wt}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by source"
          value={sourceTypeFilter}
          onChange={(e) => {
            setSourceTypeFilter(e.target.value as WorkOrderSourceType | '');
            setPage(1);
          }}
          className="h-9 rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
        >
          <option value="">All Sources</option>
          {SOURCE_TYPE_OPTIONS.map((src) => (
            <option key={src} value={src}>
              {src}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by asset"
          value={assetFilter}
          onChange={(e) => {
            setAssetFilter(e.target.value);
            setPage(1);
          }}
          className="h-9 rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
        >
          <option value="">All Machines</option>
          {(assetsQuery.data?.items ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.asset_code})
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by assignee"
          value={assigneeFilter}
          onChange={(e) => {
            setAssigneeFilter(e.target.value);
            setPage(1);
          }}
          className="h-9 rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
        >
          <option value="">All Assignees</option>
          {(usersQuery.data?.items ?? []).map((u) => (
            <option key={`USER:${u.id}`} value={`USER:${u.id}`}>
              Tech: {u.full_name || u.email}
            </option>
          ))}
          {(teamsQuery.data ?? []).map((t) => (
            <option key={`TEAM:${t.id}`} value={`TEAM:${t.id}`}>
              Team: {t.name}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1.5 md:col-span-2">
          <span className="shrink-0 text-[11px] text-muted-foreground">Due:</span>
          <input
            type="date"
            aria-label="Due from"
            value={dueFrom}
            onChange={(e) => {
              setDueFrom(e.target.value);
              setPage(1);
            }}
            className="h-9 w-full rounded-md border border-border bg-background px-2 font-mono text-xs text-foreground"
          />
          <span className="text-xs text-muted-foreground">→</span>
          <input
            type="date"
            aria-label="Due to"
            value={dueTo}
            onChange={(e) => {
              setDueTo(e.target.value);
              setPage(1);
            }}
            className="h-9 w-full rounded-md border border-border bg-background px-2 font-mono text-xs text-foreground"
          />
        </div>
      </div>

      {/* Error / Access Denied State */}
      {listQuery.isError && (
        <Alert type="error">
          {errorStatus === 403
            ? 'Access denied: you do not have permission to view Work Orders.'
            : 'Unable to load Work Orders. Please refresh or verify connectivity.'}
        </Alert>
      )}

      {/* Work Orders List / Grid View */}
      <div className="space-y-3">
        {listQuery.isLoading ? (
          <div className="rounded-lg border border-border bg-card p-10 text-center text-xs text-muted-foreground shadow-card">
            Loading Work Orders...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-lg border border-border bg-card p-12 text-center shadow-card">
            <ClipboardList className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
            <div className="text-sm font-medium text-foreground">No Work Orders found</div>
            <p className="mt-1 text-xs text-muted-foreground">
              Adjust your view tab or filters to inspect other Work Order records.
            </p>
          </div>
        ) : viewMode === 'list' ? (
          <div
            className="overflow-hidden rounded-lg border border-border bg-card shadow-card"
            data-testid="work-orders-list-view"
          >
            <div className="max-h-[500px] overflow-auto" data-testid="work-orders-table-scroll">
              <table className="w-full min-w-[980px] border-collapse text-left text-sm">
                <thead className="sticky top-0 z-10 bg-sky-100">
                  <tr className="bg-sky-100 text-xs font-semibold text-foreground">
                    <th className="bg-sky-100 px-3 py-3">SI No</th>
                    <th className="bg-sky-100 px-3 py-3">
                      <SortableTableHeader
                        label="Work Order"
                        active={localSortField === null && sortBy === 'work_order_number'}
                        direction={sortDir}
                        onSort={() => handleHeaderSort('work_order_number')}
                      />
                    </th>
                    <th className="bg-sky-100 px-3 py-3">
                      <SortableTableHeader
                        label="Title"
                        active={localSortField === null && sortBy === 'title'}
                        direction={sortDir}
                        onSort={() => handleHeaderSort('title')}
                      />
                    </th>
                    <th className="bg-sky-100 px-3 py-3">
                      <SortableTableHeader
                        label="Machine"
                        active={localSortField === 'machine'}
                        direction={sortDir}
                        onSort={() => handleHeaderSort('machine')}
                      />
                    </th>
                    <th className="bg-sky-100 px-3 py-3">
                      <SortableTableHeader
                        label="Status"
                        active={localSortField === null && sortBy === 'status'}
                        direction={sortDir}
                        onSort={() => handleHeaderSort('status')}
                      />
                    </th>
                    <th className="bg-sky-100 px-3 py-3">
                      <SortableTableHeader
                        label="Priority"
                        active={localSortField === null && sortBy === 'priority'}
                        direction={sortDir}
                        onSort={() => handleHeaderSort('priority')}
                      />
                    </th>
                    <th className="bg-sky-100 px-3 py-3">
                      <SortableTableHeader
                        label="Source"
                        active={localSortField === null && sortBy === 'source_type'}
                        direction={sortDir}
                        onSort={() => handleHeaderSort('source_type')}
                      />
                    </th>
                    <th className="bg-sky-100 px-3 py-3">
                      <SortableTableHeader
                        label="Assignee"
                        active={localSortField === 'assignee'}
                        direction={sortDir}
                        onSort={() => handleHeaderSort('assignee')}
                      />
                    </th>
                    <th className="bg-sky-100 px-3 py-3">
                      <SortableTableHeader
                        label="Due"
                        active={localSortField === null && sortBy === 'due_at'}
                        direction={sortDir}
                        onSort={() => handleHeaderSort('due_at')}
                      />
                    </th>
                    <th className="bg-sky-100 px-3 py-3">
                      <SortableTableHeader
                        label="Created"
                        active={localSortField === null && sortBy === 'created_at'}
                        direction={sortDir}
                        onSort={() => handleHeaderSort('created_at')}
                      />
                    </th>
                    <th className="bg-sky-100 px-3 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleItems.map((wo, index) => {
                    const assigneeLabel =
                      wo.assignee_name ||
                      (wo.active_assignment?.assignee_type === 'TEAM'
                        ? 'Team Assigned'
                        : wo.active_assignment?.assignee_type === 'USER'
                          ? 'Technician Assigned'
                          : 'Unassigned');

                    return (
                      <tr
                        key={wo.id}
                        tabIndex={0}
                        role="button"
                        onClick={() => navigate(`/work-orders/${wo.id}`)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            navigate(`/work-orders/${wo.id}`);
                          }
                        }}
                        className="cursor-pointer border-t border-border hover:bg-muted/40"
                      >
                        <td className="px-3 py-3">{(page - 1) * pageSize + index + 1}</td>
                        <td className="px-3 py-3 font-mono text-xs font-bold text-primary">
                          {wo.work_order_number}
                        </td>
                        <td className="px-3 py-3 font-medium text-foreground">{wo.title}</td>
                        <td className="px-3 py-3 text-xs">
                          {wo.asset_name || wo.asset_id}
                          {wo.asset_code ? ` (${wo.asset_code})` : ''}
                        </td>
                        <td className="px-3 py-3">
                          <WorkOrderStatusBadge status={wo.status} />
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={cn(
                              'inline-flex rounded border px-2 py-0.5 font-mono text-[10px] font-medium',
                              getPriorityBadgeClass(wo.priority)
                            )}
                          >
                            {wo.priority}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-xs">
                          {formatSourceLabel(wo.source_type)} · {wo.work_type}
                        </td>
                        <td className="px-3 py-3 text-xs">{assigneeLabel}</td>
                        <td className="px-3 py-3 text-xs text-muted-foreground">
                          {formatDateTime(wo.due_at)}
                        </td>
                        <td className="px-3 py-3 text-xs text-muted-foreground">
                          {formatDateTime(wo.created_at)}
                        </td>
                        <td className="px-3 py-3 text-right text-xs font-medium text-primary">
                          <span className="inline-flex items-center gap-1">
                            View
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TablePagination
              page={page}
              pageSize={pageSize}
              total={total}
              onPageChange={setPage}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setPage(1);
              }}
              disabled={listQuery.isFetching}
              containerClassName="flex items-center justify-between border-t border-border px-4 py-3"
              selectAriaLabel="Rows per page"
              containerTestId="work-orders-pagination"
            />
          </div>
        ) : (
          <div
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
            data-testid="work-orders-grid-view"
          >
            {items.map((wo) => {
              const assigneeLabel =
                wo.assignee_name ||
                (wo.active_assignment?.assignee_type === 'TEAM'
                  ? 'Team Assigned'
                  : wo.active_assignment?.assignee_type === 'USER'
                    ? 'Technician Assigned'
                    : 'Unassigned');

              return (
                <div
                  key={wo.id}
                  tabIndex={0}
                  role="button"
                  onClick={() => navigate(`/work-orders/${wo.id}`)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      navigate(`/work-orders/${wo.id}`);
                    }
                  }}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-4 shadow-card transition-all cursor-pointer hover:border-primary/40 hover:shadow-card-hover focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-primary">
                        {wo.work_order_number}
                      </span>
                      <WorkOrderStatusBadge status={wo.status} />
                    </div>

                    <div className="line-clamp-2 text-sm font-semibold text-foreground">
                      {wo.title}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          'inline-flex rounded border px-2 py-0.5 font-mono text-[10px] font-medium',
                          getPriorityBadgeClass(wo.priority)
                        )}
                      >
                        {wo.priority}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground">
                        {formatSourceLabel(wo.source_type)} · {wo.work_type}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1 border-t border-border/70 pt-2.5 font-mono text-[11px] text-muted-foreground">
                    <div className="truncate">
                      Machine:{' '}
                      <strong className="text-foreground">
                        {wo.asset_name || wo.asset_id}
                      </strong>
                      {wo.asset_code ? ` (${wo.asset_code})` : ''}
                    </div>
                    <div className="truncate">Assignee: {assigneeLabel}</div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span>Due: {formatDateTime(wo.due_at)}</span>
                      <span className="inline-flex items-center gap-1 font-sans text-xs font-medium text-primary">
                        View
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {viewMode === 'grid' && items.length > 0 && (
          <div className="rounded-lg border border-border bg-card shadow-card overflow-hidden">
            <TablePagination
              page={page}
              pageSize={pageSize}
              total={total}
              onPageChange={setPage}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setPage(1);
              }}
              disabled={listQuery.isFetching}
              containerClassName="flex items-center justify-between px-4 py-3"
              selectAriaLabel="Rows per page"
              containerTestId="work-orders-pagination"
            />
          </div>
        )}
      </div>
    </div>
  );
}

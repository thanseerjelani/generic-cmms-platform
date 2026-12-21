import {
  ClipboardList,
  LayoutGrid,
  LayoutList,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { TablePagination } from '@/components/ui/TablePagination';
import {
  usePmAssignableAssetsQuery,
  usePmAssignableTeamsQuery,
  usePmAssignableUsersQuery,
} from '@/features/preventive-maintenance/hooks/usePmQueries';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

import { WorkOrderCard } from '../components/WorkOrderCard';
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
import { VIEW_TAB_STATUSES } from '../utils/workOrderStatus';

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
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuthStore();
  const permissions = user?.effective_permissions ?? [];
  const roles = user?.roles ?? [];
  const isTechnicianOnly =
    roles.includes('TECHNICIAN') &&
    !roles.includes('ADMIN') &&
    !roles.includes('MANAGER') &&
    !roles.includes('SUPERVISOR');

  const rawTabParam = searchParams.get('tab');
  const viewTab: WorkOrderViewTab =
    rawTabParam === 'ACTIVE' || rawTabParam === 'COMPLETED' || rawTabParam === 'HISTORY'
      ? rawTabParam
      : 'ALL';
  const viewMode: 'list' | 'grid' = searchParams.get('view') === 'grid' ? 'grid' : 'list';

  const setViewTab = (nextTab: WorkOrderViewTab) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextTab === 'ALL') {
          next.delete('tab');
        } else {
          next.set('tab', nextTab);
        }
        return next;
      },
      { replace: true }
    );
  };

  const setViewMode = (nextMode: 'list' | 'grid') => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextMode === 'list') {
          next.delete('view');
        } else {
          next.set('view', nextMode);
        }
        return next;
      },
      { replace: true }
    );
  };

  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<WorkOrderStatus | ''>('');
  const [priorityFilter, setPriorityFilter] = useState<WorkOrderPriority | ''>('');
  const [workTypeFilter, setWorkTypeFilter] = useState<WorkType | ''>('');
  const [sourceTypeFilter, setSourceTypeFilter] = useState<WorkOrderSourceType | ''>('');
  const [assetFilter, setAssetFilter] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [dueFrom, setDueFrom] = useState('');
  const [dueTo, setDueTo] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(!isTechnicianOnly);
  const [sortBy, setSortBy] = useState<WorkOrderSortBy>('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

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

  const activeFilterCount = [
    searchInput.trim(),
    statusFilter,
    priorityFilter,
    workTypeFilter,
    sourceTypeFilter,
    assetFilter,
    assigneeFilter,
    dueFrom,
    dueTo,
  ].filter(Boolean).length;

  const errorStatus = (listQuery.error as { response?: { status?: number } } | null)?.response
    ?.status;

  return (
    <div className="space-y-4">
      {/* Command Bar: View Tabs + Layout Switcher + Sort + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex flex-wrap items-center gap-1 rounded-lg bg-muted/50 p-1"
            role="tablist"
            aria-label="Work Order views"
          >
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
                    'min-h-[34px] rounded-md px-3 py-1.5 text-xs font-semibold transition-all',
                    active
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-card hover:text-foreground'
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
          <span className="rounded-md border border-border bg-muted/40 px-2.5 py-1 font-mono text-xs tabular-nums text-muted-foreground">
            <strong className="text-foreground">{total}</strong> total
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeFilterCount > 0 && (
            <Button type="button" size="sm" variant="ghost" onClick={resetFilters}>
              <X className="mr-1 h-3.5 w-3.5" />
              Clear ({activeFilterCount})
            </Button>
          )}
          <div
            className="inline-flex rounded-lg border border-border bg-background p-0.5"
            role="group"
            aria-label="Work Order layout view"
          >
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              title="List view"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                viewMode === 'list'
                  ? 'bg-primary text-primary-foreground shadow-sm'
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
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                viewMode === 'grid'
                  ? 'bg-primary text-primary-foreground shadow-sm'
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
              const [col, dir] = e.target.value.split(':') as [WorkOrderSortBy, 'asc' | 'desc'];
              setSortBy(col);
              setSortDir(dir);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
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

      {/* Role-Aware Filter Toolbar */}
      <div className="space-y-2.5 rounded-xl border border-border bg-card p-3.5 shadow-card">
        {/* Primary Filter Row */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
          <div className={cn('relative', isTechnicianOnly ? 'lg:col-span-5' : 'lg:col-span-4')}>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              aria-label="Search work orders"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
              placeholder="Search WO number, title, or machine..."
              className="h-10 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as WorkOrderStatus | '');
              setPage(1);
            }}
            className="h-10 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none lg:col-span-2"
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
            className="h-10 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none lg:col-span-2"
          >
            <option value="">All Priorities</option>
            {PRIORITY_OPTIONS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          {!isTechnicianOnly && (
            <select
              aria-label="Filter by asset"
              value={assetFilter}
              onChange={(e) => {
                setAssetFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none lg:col-span-2"
            >
              <option value="">All Machines</option>
              {(assetsQuery.data?.items ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.asset_code})
                </option>
              ))}
            </select>
          )}

          <div className={cn('flex items-center justify-end', isTechnicianOnly ? 'lg:col-span-3' : 'lg:col-span-2')}>
            <Button
              type="button"
              size="sm"
              variant={showAdvancedFilters ? 'secondary' : 'outline'}
              onClick={() => setShowAdvancedFilters((prev) => !prev)}
              className="h-10 w-full gap-1.5"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {showAdvancedFilters ? 'Hide Filters' : 'More Filters'}
            </Button>
          </div>
        </div>

        {/* Secondary / Advanced Filters Row */}
        {showAdvancedFilters && (
          <div className="grid grid-cols-1 gap-2.5 border-t border-border/60 pt-2.5 sm:grid-cols-2 lg:grid-cols-12">
            {isTechnicianOnly && (
              <select
                aria-label="Filter by asset"
                value={assetFilter}
                onChange={(e) => {
                  setAssetFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground lg:col-span-3"
              >
                <option value="">All Machines</option>
                {(assetsQuery.data?.items ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.asset_code})
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Filter by type"
              value={workTypeFilter}
              onChange={(e) => {
                setWorkTypeFilter(e.target.value as WorkType | '');
                setPage(1);
              }}
              className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground lg:col-span-2"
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
              className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground lg:col-span-2"
            >
              <option value="">All Sources</option>
              {SOURCE_TYPE_OPTIONS.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>

            {!isTechnicianOnly && (
              <select
                aria-label="Filter by assignee"
                value={assigneeFilter}
                onChange={(e) => {
                  setAssigneeFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground lg:col-span-3"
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
            )}

            <div className="flex items-center gap-1.5 sm:col-span-2 lg:col-span-5">
              <span className="shrink-0 text-[11px] font-medium text-muted-foreground">Due:</span>
              <input
                type="date"
                aria-label="Due from"
                value={dueFrom}
                onChange={(e) => {
                  setDueFrom(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-lg border border-border bg-background px-2 font-mono text-xs text-foreground"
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
                className="h-9 w-full rounded-lg border border-border bg-background px-2 font-mono text-xs text-foreground"
              />
            </div>
          </div>
        )}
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
          <div className="rounded-xl border border-border bg-card p-10 text-center text-xs text-muted-foreground shadow-card">
            Loading Work Orders...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card p-12 text-center shadow-card">
            <ClipboardList className="mx-auto mb-2 h-7 w-7 text-muted-foreground" />
            <div className="text-sm font-semibold text-foreground">No Work Orders found</div>
            <p className="mt-1 text-xs text-muted-foreground">
              Adjust your view tab or filters to inspect other Work Order records.
            </p>
          </div>
        ) : viewMode === 'list' ? (
          <div className="space-y-2.5" data-testid="work-orders-list-view">
            {items.map((wo) => (
              <WorkOrderCard
                key={wo.id}
                workOrder={wo}
                layout="list"
                onOpen={(id) =>
                  navigate(`/work-orders/${id}`, {
                    state: { fromWorkOrdersSearch: searchParams.toString() },
                  })
                }
              />
            ))}
          </div>
        ) : (
          <div
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
            data-testid="work-orders-grid-view"
          >
            {items.map((wo) => (
              <WorkOrderCard
                key={wo.id}
                workOrder={wo}
                layout="grid"
                onOpen={(id) =>
                  navigate(`/work-orders/${id}`, {
                    state: { fromWorkOrdersSearch: searchParams.toString() },
                  })
                }
              />
            ))}
          </div>
        )}

        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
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
          />
        </div>
      </div>
    </div>
  );
}

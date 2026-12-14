import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Users,
  Wrench,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { TablePagination } from '@/components/ui/TablePagination';
import { WorkOrderStatusBadge } from '@/features/work-orders/components/WorkOrderStatusBadge';
import { useWorkOrderActionMutation } from '@/features/work-orders/hooks/useWorkOrderMutations';
import { useWorkOrdersListQuery } from '@/features/work-orders/hooks/useWorkOrderQueries';
import type {
  WorkOrderListParams,
  WorkOrderPriority,
  WorkOrderStatus,
  WorkOrderSummary,
} from '@/features/work-orders/types/workOrder.types';
import { formatDateTime, getPriorityBadgeClass } from '@/features/work-orders/utils/workOrderStatus';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { useTechnicianSummaryCounts } from '../hooks/useDashboardData';

interface OperatorDashboardProps {
  canViewTeams: boolean;
}

type TechnicianQueueTab = 'ALL' | 'READY' | 'IN_PROGRESS' | 'ON_HOLD' | 'OVERDUE' | 'COMPLETED';
type AssignmentKindFilter = 'ALL' | 'USER' | 'TEAM';

const QUEUE_TABS: { id: TechnicianQueueTab; label: string; statuses?: WorkOrderStatus[] }[] = [
  { id: 'ALL', label: 'All Assigned' },
  { id: 'READY', label: 'Ready to Start', statuses: ['OPEN', 'ASSIGNED'] },
  { id: 'IN_PROGRESS', label: 'In Progress', statuses: ['IN_PROGRESS'] },
  { id: 'ON_HOLD', label: 'On Hold', statuses: ['ON_HOLD'] },
  { id: 'OVERDUE', label: 'Overdue', statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'] },
  { id: 'COMPLETED', label: 'Completed', statuses: ['COMPLETED', 'VERIFIED', 'CLOSED'] },
];

export function OperatorDashboardSection({ canViewTeams }: OperatorDashboardProps) {
  const navigate = useNavigate();
  const { hasPermission } = useAuthStore();
  const canReadWorkOrders = hasPermission('work_orders.read');
  const canStartWork = hasPermission('work_orders.start');
  const canReadAssets = hasPermission('assets.read');
  const canViewPm = hasPermission('pm.occurrences.view');

  const [queueTab, setQueueTab] = useState<TechnicianQueueTab>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<WorkOrderPriority | ''>('');
  const [assignmentKind, setAssignmentKind] = useState<AssignmentKindFilter>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingWoId, setPendingWoId] = useState<string | null>(null);

  const todayStartMs = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return start.getTime();
  }, []);
  const overdueCutoffIso = useMemo(() => new Date(todayStartMs - 1).toISOString(), [todayStartMs]);
  const activeTabDef = QUEUE_TABS.find((t) => t.id === queueTab);

  const queryParams = useMemo<WorkOrderListParams>(
    () => ({
      statuses: activeTabDef?.statuses,
      priority: priorityFilter || undefined,
      assignee_type: assignmentKind === 'ALL' ? undefined : assignmentKind,
      due_to: queueTab === 'OVERDUE' ? overdueCutoffIso : undefined,
      search: searchInput.trim() || undefined,
      sort_by: 'due_at',
      sort_dir: 'asc',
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
      pageSize,
    ]
  );

  const summaryQuery = useTechnicianSummaryCounts(overdueCutoffIso, canReadWorkOrders);
  const queueQuery = useWorkOrdersListQuery(queryParams, canReadWorkOrders);
  const actionMutation = useWorkOrderActionMutation();

  const items = queueQuery.data?.items ?? [];
  const summary = summaryQuery.data ?? { ready: 0, inProgress: 0, overdue: 0, completed: 0 };

  const total = queueQuery.data?.total ?? 0;
  const errorStatus = (queueQuery.error as { response?: { status?: number } } | null)?.response
    ?.status;

  const isOverdue = (wo: WorkOrderSummary): boolean => {
    if (!wo.due_at) return false;
    if (['COMPLETED', 'VERIFIED', 'CLOSED', 'CANCELLED'].includes(wo.status)) return false;
    return new Date(wo.due_at).getTime() < todayStartMs;
  };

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
        navigate(`/work-orders/${wo.id}/execute`);
      } catch (err: unknown) {
        const msg =
          (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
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
        navigate(`/work-orders/${wo.id}/execute`);
      } catch (err: unknown) {
        const msg =
          (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Unable to resume Work Order.';
        setActionError(msg);
      } finally {
        setPendingWoId(null);
      }
      return;
    }

    navigate(`/work-orders/${wo.id}/execute`);
  };

  const renderActionLabel = (wo: WorkOrderSummary) => {
    if (
      (wo.status === 'OPEN' || wo.status === 'ASSIGNED') &&
      canStartWork &&
      (!wo.requires_approval || wo.approved_at)
    ) {
      return (
        <>
          <Play className="h-3.5 w-3.5" />
          Start Work
        </>
      );
    }
    if (wo.status === 'IN_PROGRESS') {
      return (
        <>
          <ArrowRight className="h-3.5 w-3.5" />
          Continue Work
        </>
      );
    }
    if (wo.status === 'ON_HOLD' && canStartWork) {
      return (
        <>
          <RotateCcw className="h-3.5 w-3.5" />
          Resume Work
        </>
      );
    }
    return (
      <>
        <ArrowRight className="h-3.5 w-3.5" />
        View
      </>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary">
            <Wrench className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-bold tracking-tight text-foreground uppercase">
              Technician Execution Queue
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Work Orders assigned directly to you or your active maintenance teams
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canViewPm && (
            <Button variant="outline" size="sm" asChild>
              <Link to="/pm/assignments">
                <CalendarClock className="mr-1.5 h-3.5 w-3.5 text-info" />
                PM Schedule
              </Link>
            </Button>
          )}
          {canReadAssets && (
            <Button variant="outline" size="sm" asChild>
              <Link to="/assets/qr">
                <QrCode className="mr-1.5 h-3.5 w-3.5 text-primary" />
                Asset QR
              </Link>
            </Button>
          )}
          {canViewTeams && (
            <Button variant="outline" size="sm" asChild>
              <Link to="/teams">
                <Users className="mr-1.5 h-3.5 w-3.5 text-primary" />
                Teams
              </Link>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void queueQuery.refetch();
              void summaryQuery.refetch();
            }}
            disabled={queueQuery.isFetching || !canReadWorkOrders}
          >
            <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', queueQuery.isFetching && 'animate-spin')} />
            Refresh
          </Button>
        </div>
      </div>

      {!canReadWorkOrders ? (
        <Alert type="warning">
          You do not have permission (<code>work_orders.read</code>) to view assigned Work Orders.
        </Alert>
      ) : (
        <>
          {/* Technician KPI Summary Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => {
                setQueueTab('READY');
                setPage(1);
              }}
              className={cn(
                'flex items-start justify-between gap-3 rounded-lg border bg-card p-4 text-left shadow-card transition-all hover:border-primary/40',
                queueTab === 'READY' ? 'border-primary ring-1 ring-primary/30' : 'border-border'
              )}
            >
              <div>
                <div className="text-xs font-medium text-foreground">Ready to Start</div>
                <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-foreground">
                  {summary.ready}
                </div>
                <div className="mt-1.5 text-[10px] font-semibold uppercase tracking-wider text-info">
                  OPEN / ASSIGNED
                </div>
              </div>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-info/20 bg-info/10 text-info">
                <ClipboardList className="h-4 w-4" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setQueueTab('IN_PROGRESS');
                setPage(1);
              }}
              className={cn(
                'flex items-start justify-between gap-3 rounded-lg border bg-card p-4 text-left shadow-card transition-all hover:border-primary/40',
                queueTab === 'IN_PROGRESS' ? 'border-primary ring-1 ring-primary/30' : 'border-border'
              )}
            >
              <div>
                <div className="text-xs font-medium text-foreground">In Progress</div>
                <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-foreground">
                  {summary.inProgress}
                </div>
                <div className="mt-1.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
                  ACTIVE TASK
                </div>
              </div>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
                <Play className="h-4 w-4" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setQueueTab('OVERDUE');
                setPage(1);
              }}
              className={cn(
                'flex items-start justify-between gap-3 rounded-lg border bg-card p-4 text-left shadow-card transition-all hover:border-destructive/50',
                queueTab === 'OVERDUE'
                  ? 'border-destructive ring-1 ring-destructive/30'
                  : 'border-border'
              )}
            >
              <div>
                <div className="text-xs font-medium text-foreground">Overdue Tasks</div>
                <div
                  className={cn(
                    'mt-1.5 font-mono text-2xl font-bold tabular-nums',
                    summary.overdue > 0 ? 'text-destructive' : 'text-foreground'
                  )}
                >
                  {summary.overdue}
                </div>
                <div className="mt-1.5 text-[10px] font-semibold uppercase tracking-wider text-destructive">
                  NEEDS ATTENTION
                </div>
              </div>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-destructive/20 bg-destructive/10 text-destructive">
                <AlertTriangle className="h-4 w-4" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setQueueTab('COMPLETED');
                setPage(1);
              }}
              className={cn(
                'flex items-start justify-between gap-3 rounded-lg border bg-card p-4 text-left shadow-card transition-all hover:border-success/50',
                queueTab === 'COMPLETED' ? 'border-success ring-1 ring-success/30' : 'border-border'
              )}
            >
              <div>
                <div className="text-xs font-medium text-foreground">Completed</div>
                <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-foreground">
                  {summary.completed}
                </div>
                <div className="mt-1.5 text-[10px] font-semibold uppercase tracking-wider text-success">
                  FINISHED
                </div>
              </div>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-success/20 bg-success/10 text-success">
                <CheckCircle2 className="h-4 w-4" />
              </div>
            </button>
          </div>

          {/* Queue Tabs + Total Badge */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3 shadow-card">
            <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Technician queue views">
              {QUEUE_TABS.map((tab) => {
                const active = queueTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setQueueTab(tab.id);
                      setPage(1);
                    }}
                    className={cn(
                      'min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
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
            <span className="font-mono text-xs text-muted-foreground">
              Total matching: <strong className="text-foreground">{total}</strong>
            </span>
          </div>

          {/* Filter Controls */}
          <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-card p-3 shadow-card sm:grid-cols-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <input
                type="text"
                aria-label="Search assigned work orders"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setPage(1);
                }}
                placeholder="Search WO # or title..."
                className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <select
              aria-label="Filter queue by priority"
              value={priorityFilter}
              onChange={(e) => {
                setPriorityFilter(e.target.value as WorkOrderPriority | '');
                setPage(1);
              }}
              className="h-9 rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">All Priorities</option>
              <option value="LOW">LOW</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
              <option value="CRITICAL">CRITICAL</option>
            </select>

            <select
              aria-label="Filter queue by assignment type"
              value={assignmentKind}
              onChange={(e) => {
                setAssignmentKind(e.target.value as AssignmentKindFilter);
                setPage(1);
              }}
              className="h-9 rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
            >
              <option value="ALL">Direct &amp; Team Assignments</option>
              <option value="USER">Direct Only</option>
              <option value="TEAM">Team Only</option>
            </select>
          </div>

          {actionError && <Alert type="error">{actionError}</Alert>}

          {queueQuery.isError && (
            <Alert type="error">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {errorStatus === 403
                    ? 'Access denied: you do not have permission to view these Work Orders.'
                    : 'Unable to load your assigned Work Orders. Verify connectivity and retry.'}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void queueQuery.refetch()}
                >
                  Retry
                </Button>
              </div>
            </Alert>
          )}

          {/* Responsive Queue List */}
          <div className="space-y-2.5">
            {queueQuery.isLoading ? (
              <div className="rounded-lg border border-border bg-card p-8 text-center text-xs text-muted-foreground shadow-card">
                Loading assigned Work Orders...
              </div>
            ) : items.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border bg-card p-8 text-center shadow-card">
                <ClipboardList className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
                <div className="text-sm font-medium text-foreground">
                  No assigned Work Orders in this queue
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Switch queue tabs or adjust search and priority filters.
                </p>
              </div>
            ) : (
              items.map((wo) => {
                const overdue = isOverdue(wo);
                const assignmentLabel =
                  wo.active_assignment?.assignee_type === 'TEAM' ? 'Team' : 'Direct';

                return (
                  <div
                    key={wo.id}
                    className={cn(
                      'flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-card transition-colors hover:border-primary/40 sm:flex-row sm:items-center sm:justify-between',
                      overdue ? 'border-destructive/50' : 'border-border'
                    )}
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-primary">
                          {wo.work_order_number}
                        </span>
                        <WorkOrderStatusBadge status={wo.status} />
                        <span
                          className={cn(
                            'inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium',
                            getPriorityBadgeClass(wo.priority)
                          )}
                        >
                          {wo.priority}
                        </span>
                        <span className="rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                          {assignmentLabel}
                        </span>
                        <span className="rounded border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {wo.source_type}
                        </span>
                        {overdue && (
                          <span className="inline-flex items-center gap-1 rounded border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-destructive">
                            <AlertTriangle className="h-3 w-3" />
                            OVERDUE
                          </span>
                        )}
                        {(wo.status === 'OPEN' || wo.status === 'ASSIGNED') &&
                          wo.requires_approval &&
                          !wo.approved_at && (
                            <span className="inline-flex items-center gap-1 rounded border border-warning/30 bg-warning/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-warning">
                              Approval Needed
                            </span>
                          )}
                      </div>

                      <div className="text-sm font-semibold text-foreground">{wo.title}</div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-muted-foreground">
                        <span>
                          Machine:{' '}
                          <strong className="text-foreground">
                            {wo.asset_name || wo.asset_id}
                          </strong>
                          {wo.asset_code ? ` (${wo.asset_code})` : ''}
                        </span>
                        <span>Due: {formatDateTime(wo.due_at)}</span>
                        {wo.assignee_name && <span>Assignee: {wo.assignee_name}</span>}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={wo.status === 'IN_PROGRESS' ? 'primary' : 'outline'}
                        isLoading={pendingWoId === wo.id}
                        disabled={pendingWoId !== null && pendingWoId !== wo.id}
                        onClick={() => void handlePrimaryAction(wo)}
                        className="min-h-[40px] gap-1.5"
                      >
                        {renderActionLabel(wo)}
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {total > pageSize && (
            <TablePagination
              page={page}
              pageSize={pageSize}
              total={total}
              onPageChange={setPage}
              onPageSizeChange={(next) => {
                setPageSize(next);
                setPage(1);
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  Play,
  RotateCcw,
  Search,
  Users,
  Wrench,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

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
import {
  formatSourceLabel,
  formatWorkOrderDueLabel,
  getPriorityBadgeClass,
} from '@/features/work-orders/utils/workOrderStatus';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

interface OperatorDashboardProps {
  canViewTeams: boolean;
}

type TechnicianQueueTab = 'ALL' | 'READY' | 'IN_PROGRESS' | 'ON_HOLD' | 'OVERDUE' | 'COMPLETED';
type AssignmentKindFilter = 'ALL' | 'USER' | 'TEAM';

const QUEUE_TABS: { id: TechnicianQueueTab; label: string; statuses?: WorkOrderStatus[] }[] = [
  { id: 'READY', label: 'Ready to Start', statuses: ['OPEN', 'ASSIGNED'] },
  { id: 'IN_PROGRESS', label: 'In Progress', statuses: ['IN_PROGRESS'] },
  { id: 'OVERDUE', label: 'Overdue', statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'] },
  { id: 'ON_HOLD', label: 'On Hold', statuses: ['ON_HOLD'] },
  { id: 'COMPLETED', label: 'Completed', statuses: ['COMPLETED', 'VERIFIED', 'CLOSED'] },
  { id: 'ALL', label: 'All Assigned' },
];

function getTaskLeftAccent(wo: WorkOrderSummary, overdue: boolean): string {
  if (overdue) return 'border-l-destructive';
  switch (wo.status) {
    case 'IN_PROGRESS':
      return 'border-l-info';
    case 'ON_HOLD':
      return 'border-l-warning';
    case 'COMPLETED':
    case 'VERIFIED':
    case 'CLOSED':
      return 'border-l-success';
    case 'CANCELLED':
      return 'border-l-muted-foreground';
    default:
      return 'border-l-primary';
  }
}

export function OperatorDashboardSection(_props: OperatorDashboardProps) {
  const navigate = useNavigate();
  const { hasPermission } = useAuthStore();
  const canReadWorkOrders = hasPermission('work_orders.read');
  const canStartWork = hasPermission('work_orders.start');

  const [queueTab, setQueueTab] = useState<TechnicianQueueTab>('READY');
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
      pageSize,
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

  const total = queueQuery.data?.total ?? 0;
  const readyCount = readyCountQuery.data?.total ?? 0;
  const inProgressCount = inProgressCountQuery.data?.total ?? 0;
  const overdueCount = overdueCountQuery.data?.total ?? 0;
  const completedCount = completedCountQuery.data?.total ?? 0;
  const onHoldCount = onHoldCountQuery.data?.total ?? 0;
  const allAssignedCount = allAssignedCountQuery.data?.total ?? 0;

  const tabCounts: Record<TechnicianQueueTab, number> = {
    READY: readyCount,
    IN_PROGRESS: inProgressCount,
    OVERDUE: overdueCount,
    ON_HOLD: onHoldCount,
    COMPLETED: completedCount,
    ALL: allAssignedCount,
  };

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

  const getPrimaryActionConfig = (wo: WorkOrderSummary) => {
    if (
      (wo.status === 'OPEN' || wo.status === 'ASSIGNED') &&
      canStartWork &&
      (!wo.requires_approval || wo.approved_at)
    ) {
      return {
        variant: 'primary' as const,
        content: (
          <>
            <Play className="h-4 w-4" />
            Start Work
          </>
        ),
      };
    }
    if (wo.status === 'IN_PROGRESS') {
      return {
        variant: 'primary' as const,
        content: (
          <>
            <ArrowRight className="h-4 w-4" />
            Continue Work
          </>
        ),
      };
    }
    if (wo.status === 'ON_HOLD' && canStartWork) {
      return {
        variant: 'warning' as const,
        content: (
          <>
            <RotateCcw className="h-4 w-4" />
            Resume Work
          </>
        ),
      };
    }
    return {
      variant: 'outline' as const,
      content: (
        <>
          <ArrowRight className="h-4 w-4" />
          View
        </>
      ),
    };
  };

  return (
    <div className="space-y-5">
      {/* Compact Shop-Floor Section Heading */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary">
            <Wrench className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold tracking-tight text-foreground">
              Technician Execution Queue
            </h2>
            <p className="text-xs text-muted-foreground">
              Your assigned machines and daily shop-floor tasks
            </p>
          </div>
        </div>
      </div>

      {!canReadWorkOrders ? (
        <Alert type="warning">
          You do not have permission (<code>work_orders.read</code>) to view assigned Work Orders.
        </Alert>
      ) : (
        <>
          {/* Large, Touch-Friendly Shop-Floor KPI Tiles */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => {
                setQueueTab('READY');
                setPage(1);
              }}
              className={cn(
                'group relative flex min-h-[104px] flex-col justify-between rounded-xl border bg-card p-4 text-left shadow-card transition-all hover:shadow-card-hover',
                queueTab === 'READY'
                  ? 'border-primary bg-primary/[0.04] ring-2 ring-primary/25'
                  : 'border-border hover:border-primary/40'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">Ready to Start</span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <ClipboardList className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-3xl font-bold tabular-nums text-foreground">
                  {readyCount}
                </span>
                <span className="text-[11px] text-muted-foreground">Waiting</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setQueueTab('IN_PROGRESS');
                setPage(1);
              }}
              className={cn(
                'group relative flex min-h-[104px] flex-col justify-between rounded-xl border bg-card p-4 text-left shadow-card transition-all hover:shadow-card-hover',
                queueTab === 'IN_PROGRESS'
                  ? 'border-info bg-info/[0.05] ring-2 ring-info/25'
                  : 'border-border hover:border-info/40'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">In Progress</span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-info/10 text-info">
                  <Play className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-3xl font-bold tabular-nums text-foreground">
                  {inProgressCount}
                </span>
                <span className="text-[11px] text-muted-foreground">Active now</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setQueueTab('OVERDUE');
                setPage(1);
              }}
              className={cn(
                'group relative flex min-h-[104px] flex-col justify-between rounded-xl border bg-card p-4 text-left shadow-card transition-all hover:shadow-card-hover',
                queueTab === 'OVERDUE'
                  ? 'border-destructive bg-destructive/[0.06] ring-2 ring-destructive/25'
                  : overdueCount > 0
                    ? 'border-destructive/40 bg-destructive/[0.03] hover:border-destructive/60'
                    : 'border-border hover:border-destructive/40'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">Overdue</span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
                  <AlertTriangle className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span
                  className={cn(
                    'font-mono text-3xl font-bold tabular-nums',
                    overdueCount > 0 ? 'text-destructive' : 'text-foreground'
                  )}
                >
                  {overdueCount}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {overdueCount > 0 ? 'Needs attention' : 'All caught up'}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setQueueTab('COMPLETED');
                setPage(1);
              }}
              className={cn(
                'group relative flex min-h-[104px] flex-col justify-between rounded-xl border bg-card p-4 text-left shadow-card transition-all hover:shadow-card-hover',
                queueTab === 'COMPLETED'
                  ? 'border-success bg-success/[0.05] ring-2 ring-success/25'
                  : 'border-border hover:border-success/40'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">Completed</span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-success/10 text-success">
                  <CheckCircle2 className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-3xl font-bold tabular-nums text-foreground">
                  {completedCount}
                </span>
                <span className="text-[11px] text-muted-foreground">Finished</span>
              </div>
            </button>
          </div>

          {/* Simplified Filter & Queue Switcher Bar */}
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 shadow-card">
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div
                className="flex w-full items-center gap-1 overflow-x-auto pb-0.5 sm:w-auto sm:flex-wrap sm:pb-0"
                role="tablist"
                aria-label="Technician queue views"
              >
                {QUEUE_TABS.map((tab) => {
                  const active = queueTab === tab.id;
                  const count = tabCounts[tab.id];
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
                        'inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all sm:min-h-[38px]',
                        active
                          ? 'bg-primary text-primary-foreground shadow-sm'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                      )}
                    >
                      <span>{tab.label}</span>
                      {count > 0 && (
                        <span
                          className={cn(
                            'rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums',
                            active
                              ? 'bg-primary-foreground/20 text-primary-foreground'
                              : tab.id === 'OVERDUE'
                                ? 'bg-destructive/15 text-destructive'
                                : 'bg-muted text-foreground'
                          )}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <span className="self-start rounded-md bg-muted/60 px-2.5 py-1 font-mono text-xs tabular-nums text-muted-foreground sm:self-auto">
                Showing <strong className="text-foreground">{total}</strong>{' '}
                {total === 1 ? 'task' : 'tasks'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 border-t border-border/60 pt-3 sm:grid-cols-12">
              <div className="relative sm:col-span-6">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  aria-label="Search assigned work orders"
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search by machine name, task, or WO number..."
                  className="min-h-[42px] w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <select
                aria-label="Filter queue by assignment type"
                value={assignmentKind}
                onChange={(e) => {
                  setAssignmentKind(e.target.value as AssignmentKindFilter);
                  setPage(1);
                }}
                className="min-h-[42px] rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 sm:col-span-3"
              >
                <option value="ALL">My Direct &amp; Team Tasks</option>
                <option value="USER">Assigned to Me</option>
                <option value="TEAM">Assigned to My Team</option>
              </select>

              <select
                aria-label="Filter queue by priority"
                value={priorityFilter}
                onChange={(e) => {
                  setPriorityFilter(e.target.value as WorkOrderPriority | '');
                  setPage(1);
                }}
                className="min-h-[42px] rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 sm:col-span-3"
              >
                <option value="">All Priorities</option>
                <option value="CRITICAL">Critical</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>
            </div>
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

          {/* Clean, Machine-First Shop-Floor Task Cards */}
          <div className="space-y-3">
            {queueQuery.isLoading ? (
              <div className="rounded-xl border border-border bg-card p-10 text-center text-sm text-muted-foreground shadow-card">
                Loading your tasks...
              </div>
            ) : items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center shadow-card">
                <CheckCircle2 className="mx-auto mb-2.5 h-8 w-8 text-success/70" />
                <div className="text-base font-semibold text-foreground">
                  No tasks in {activeTabDef?.label ?? 'this queue'}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Switch to another tab above or clear your search filter to check other tasks.
                </p>
              </div>
            ) : (
              items.map((wo) => {
                const overdue = isOverdue(wo);
                const isTeam = wo.active_assignment?.assignee_type === 'TEAM';
                const assignmentLabel = isTeam ? 'Team' : 'Direct';
                const actionCfg = getPrimaryActionConfig(wo);
                const dueLabel = formatWorkOrderDueLabel(wo.due_at, wo.source_type);

                return (
                  <div
                    key={wo.id}
                    className={cn(
                      'flex flex-col gap-4 rounded-xl border border-l-4 bg-card p-4 shadow-card transition-all hover:shadow-card-hover sm:flex-row sm:items-center sm:justify-between sm:p-5',
                      getTaskLeftAccent(wo, overdue),
                      overdue
                        ? 'border-destructive/40 bg-destructive/[0.02]'
                        : 'border-border hover:border-primary/40'
                    )}
                  >
                    <div className="min-w-0 flex-1 space-y-2">
                      {/* Top Meta Strip */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-primary">
                          {wo.work_order_number}
                        </span>
                        <WorkOrderStatusBadge status={wo.status} />
                        {overdue && (
                          <span className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-destructive">
                            <AlertTriangle className="h-3 w-3" />
                            OVERDUE
                          </span>
                        )}
                        <span
                          className={cn(
                            'inline-flex rounded border px-2 py-0.5 font-mono text-[10px] font-semibold',
                            getPriorityBadgeClass(wo.priority)
                          )}
                        >
                          {wo.priority}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px] font-medium text-foreground">
                          {isTeam && <Users className="h-3 w-3 text-muted-foreground" />}
                          {assignmentLabel}
                        </span>
                        <span className="rounded border border-border bg-muted/40 px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                          {formatSourceLabel(wo.source_type)}
                        </span>
                        {(wo.status === 'OPEN' || wo.status === 'ASSIGNED') &&
                          wo.requires_approval &&
                          !wo.approved_at && (
                            <span className="inline-flex items-center gap-1 rounded border border-warning/40 bg-warning/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-warning">
                              Approval Needed
                            </span>
                          )}
                      </div>

                      {/* Prominent Machine Name + Task Title */}
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 text-base font-bold tracking-tight text-foreground">
                            <Wrench className="h-4 w-4 shrink-0 text-primary" />
                            {wo.asset_name || wo.asset_id}
                          </span>
                          {wo.asset_code && (
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                              {wo.asset_code}
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground">{wo.title}</p>
                      </div>

                      {/* Friendly Schedule Info */}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 font-mono tabular-nums',
                            overdue ? 'font-semibold text-destructive' : 'text-muted-foreground'
                          )}
                        >
                          {overdue ? (
                            <Clock className="h-3.5 w-3.5" />
                          ) : (
                            <CalendarClock className="h-3.5 w-3.5" />
                          )}
                          Due: {dueLabel}
                        </span>
                        {wo.assignee_name && (
                          <span className="text-muted-foreground">
                            Assigned to: <strong className="text-foreground">{wo.assignee_name}</strong>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Single Big Tactile Primary CTA */}
                    <div className="flex w-full shrink-0 items-center sm:w-auto sm:pl-4">
                      <Button
                        type="button"
                        size="lg"
                        variant={actionCfg.variant}
                        isLoading={pendingWoId === wo.id}
                        disabled={pendingWoId !== null && pendingWoId !== wo.id}
                        onClick={() => void handlePrimaryAction(wo)}
                        className="min-h-[48px] w-full justify-center gap-2 px-5 text-sm font-semibold sm:w-auto sm:min-w-[152px]"
                      >
                        {actionCfg.content}
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {total > pageSize && (
            <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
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
            </div>
          )}
        </>
      )}
    </div>
  );
}

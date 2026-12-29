/**
 * Public QR scan landing page at /a/:assetCode.
 * Basic identity is visible without login; after login, displays maintenance
 * work orders for the scanned machine assigned to the logged-in user/team.
 */

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Calendar,
  ChevronRight,
  ClipboardList,
  FileText,
  Lock,
  LogIn,
  MapPin,
  Play,
  Wrench,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';

import { MaintOpsLogo } from '@/components/branding';
import { Button } from '@/components/ui/Button';
import { WorkOrderStatusBadge } from '@/features/work-orders/components/WorkOrderStatusBadge';
import { workOrdersApi } from '@/features/work-orders/api/workOrders.api';
import type { WorkOrderSummary } from '@/features/work-orders/types/workOrder.types';
import { publicAssetsApi } from '@/lib/api/public-assets.api';
import { usersApi } from '@/lib/api/users.api';
import { formatDate } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

function DetailRow({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-border/60 py-2.5 last:border-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd className="text-sm text-foreground sm:text-right">{value?.trim() ? value : '—'}</dd>
    </div>
  );
}

const ACTIVE_WO_STATUSES = new Set([
  'PENDING_APPROVAL',
  'ASSIGNED',
  'IN_PROGRESS',
  'ON_HOLD',
  'COMPLETED',
]);

const EXECUTABLE_WO_STATUSES = new Set(['ASSIGNED', 'IN_PROGRESS', 'ON_HOLD']);

export function PublicAssetScanPage() {
  const { assetCode = '' } = useParams<{ assetCode: string }>();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);

  const [showCompleted, setShowCompleted] = useState(false);

  const canReadWorkOrders = isAuthenticated && hasPermission('work_orders.read');
  const canExecuteWorkOrders = isAuthenticated && hasPermission('work_orders.execute');

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['public-asset', assetCode],
    queryFn: ({ signal }) => publicAssetsApi.getByCode(assetCode, signal),
    enabled: assetCode.trim().length > 0,
    retry: false,
  });

  const userTeamsQuery = useQuery({
    queryKey: ['scan-user-teams', user?.id],
    queryFn: () => usersApi.getUserTeams(user!.id).catch(() => []),
    enabled: isAuthenticated && Boolean(user?.id),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const assetWorkOrdersQuery = useQuery({
    queryKey: ['scan-asset-work-orders', data?.id, user?.id],
    queryFn: ({ signal }) =>
      workOrdersApi.list(
        {
          asset_id: data!.id,
          page: 1,
          page_size: 50,
          sort_by: 'due_at',
          sort_dir: 'asc',
        },
        signal
      ),
    enabled: canReadWorkOrders && Boolean(data?.id),
    staleTime: 30 * 1000,
  });

  const myTeamIds = useMemo(
    () => new Set((userTeamsQuery.data ?? []).map((t) => t.id)),
    [userTeamsQuery.data]
  );

  const myMachineWorkOrders = useMemo<WorkOrderSummary[]>(() => {
    const items = assetWorkOrdersQuery.data?.items ?? [];
    if (!user?.id) return [];

    return items.filter((wo) => {
      const assignment = wo.active_assignment;
      if (!assignment) return false;
      if (assignment.user_id && assignment.user_id === user.id) return true;
      if (assignment.team_id && myTeamIds.has(assignment.team_id)) return true;
      return false;
    });
  }, [assetWorkOrdersQuery.data?.items, myTeamIds, user?.id]);

  const visibleWorkOrders = useMemo(() => {
    if (showCompleted) return myMachineWorkOrders;
    return myMachineWorkOrders.filter((wo) => ACTIVE_WO_STATUSES.has(wo.status));
  }, [myMachineWorkOrders, showCompleted]);

  const loginRedirect = `/login?next=${encodeURIComponent(`/a/${assetCode}`)}`;
  const detailPath = data ? `/assets/${encodeURIComponent(data.asset_code)}` : '/assets';

  return (
    <div
      className="min-h-screen bg-background text-foreground"
      data-testid="public-asset-scan-page"
    >
      <header className="mx-auto flex max-w-lg items-center justify-between px-4 py-5">
        <MaintOpsLogo variant="compact" size="sm" />
        {!isAuthenticated && (
          <Button variant="outline" size="sm" asChild>
            <Link to={loginRedirect}>
              <LogIn className="mr-1.5 h-3.5 w-3.5" />
              Sign in
            </Link>
          </Button>
        )}
      </header>

      <main className="mx-auto max-w-lg px-4 pb-16">
        {isLoading && (
          <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground shadow-card">
            Loading asset…
          </div>
        )}

        {isError && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-8 text-center">
            <AlertTriangle className="mx-auto h-8 w-8 text-destructive" />
            <h1 className="mt-3 font-display text-lg font-semibold text-foreground">
              Asset not found
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              No active asset matches code{' '}
              <span className="font-mono font-semibold text-foreground">{assetCode}</span>.
            </p>
            <p className="mt-3 text-xs text-muted-foreground">
              {(error as { response?: { data?: { message?: string } } })?.response?.data
                ?.message ?? 'Check the label or ask an administrator.'}
            </p>
          </div>
        )}

        {data && (
          <div className="space-y-4">
            <section className="rounded-xl border border-border bg-card p-5 shadow-card">
              <p className="font-mono text-xs font-semibold text-primary">{data.asset_code}</p>
              <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-foreground">
                {data.name}
              </h1>
              {data.description && (
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {data.description}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <span className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground">
                  {data.status.replaceAll('_', ' ')}
                </span>
                <span className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground">
                  {data.asset_level}
                </span>
                {data.criticality_rating && (
                  <span className="rounded-full border border-warning/30 bg-warning/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-warning">
                    {data.criticality_rating}
                  </span>
                )}
              </div>

              <dl className="mt-4">
                <DetailRow label="Category" value={data.category?.name} />
                <DetailRow
                  label="Location"
                  value={
                    data.location
                      ? `${data.location.name} (${data.location.location_code})`
                      : null
                  }
                />
                <DetailRow label="Manufacturer" value={data.manufacturer} />
                <DetailRow label="Model" value={data.model} />
                <DetailRow label="Serial" value={data.serial_number} />
              </dl>

              {data.location && (
                <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  {data.location.name}
                </p>
              )}
            </section>

            {isAuthenticated ? (
              <>
                {canReadWorkOrders && (
                  <section
                    className="rounded-xl border border-border bg-card p-5 shadow-card"
                    data-testid="scan-assigned-maintenance"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ClipboardList className="h-4 w-4 text-primary" />
                        <h2 className="font-display text-sm font-semibold text-foreground">
                          My Maintenance Tasks
                        </h2>
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-primary">
                          {visibleWorkOrders.length}
                        </span>
                      </div>
                      {myMachineWorkOrders.length > visibleWorkOrders.length || showCompleted ? (
                        <button
                          type="button"
                          onClick={() => setShowCompleted((prev) => !prev)}
                          className="text-[11px] font-medium text-primary hover:underline"
                        >
                          {showCompleted ? 'Hide closed/cancelled' : 'Show all history'}
                        </button>
                      ) : null}
                    </div>

                    <p className="mb-3 text-xs text-muted-foreground">
                      Preventive &amp; maintenance tasks on{' '}
                      <span className="font-semibold text-foreground">{data.name}</span> assigned to{' '}
                      <span className="font-semibold text-foreground">
                        {user?.full_name || user?.email || 'you'}
                      </span>
                      .
                    </p>

                    {assetWorkOrdersQuery.isLoading ? (
                      <div className="rounded-lg border border-border/60 bg-muted/20 p-4 text-center text-xs text-muted-foreground">
                        Loading your assigned maintenance tasks…
                      </div>
                    ) : assetWorkOrdersQuery.isError ? (
                      <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                        Unable to load maintenance tasks for this machine.
                      </div>
                    ) : visibleWorkOrders.length === 0 ? (
                      <div className="rounded-lg border border-border/60 bg-muted/20 p-4 text-center text-xs text-muted-foreground">
                        No open maintenance tasks assigned to you for this machine.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {visibleWorkOrders.map((wo) => {
                          const canExecute =
                            canExecuteWorkOrders && EXECUTABLE_WO_STATUSES.has(wo.status);
                          const targetUrl = canExecute
                            ? `/work-orders/${wo.id}/execute`
                            : `/work-orders/${wo.id}`;

                          return (
                            <div
                              key={wo.id}
                              className="rounded-lg border border-border bg-background p-3.5 transition-colors hover:border-primary/40"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-xs font-semibold text-primary">
                                    {wo.work_order_number}
                                  </span>
                                  <span className="rounded border border-info/30 bg-info/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-info">
                                    {wo.work_type}
                                  </span>
                                </div>
                                <WorkOrderStatusBadge status={wo.status} />
                              </div>

                              <p className="mt-1.5 text-sm font-medium text-foreground">
                                {wo.title}
                              </p>

                              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-3 text-[11px] text-muted-foreground font-mono">
                                  <span className="inline-flex items-center gap-1">
                                    <Calendar className="h-3 w-3" />
                                    Due: {wo.due_at ? formatDate(wo.due_at) : 'No due date'}
                                  </span>
                                  <span>Priority: {wo.priority}</span>
                                </div>

                                <Button
                                  variant={canExecute ? 'primary' : 'outline'}
                                  size="sm"
                                  asChild
                                >
                                  <Link to={targetUrl}>
                                    {canExecute ? (
                                      <>
                                        <Play className="mr-1.5 h-3 w-3" />
                                        Open Checklist
                                      </>
                                    ) : (
                                      <>
                                        View
                                        <ChevronRight className="ml-1 h-3.5 w-3.5" />
                                      </>
                                    )}
                                  </Link>
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                )}

                <section className="rounded-xl border border-border bg-card p-5 shadow-card">
                  <div className="mb-3 flex items-center gap-2">
                    <Wrench className="h-4 w-4 text-primary" />
                    <h2 className="font-display text-sm font-semibold text-foreground">
                      Quick actions
                    </h2>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button variant="primary" size="sm" asChild className="justify-start">
                      <Link to={detailPath}>
                        <Wrench className="mr-2 h-3.5 w-3.5" />
                        Open asset
                      </Link>
                    </Button>
                    {canReadWorkOrders && (
                      <Button variant="secondary" size="sm" asChild className="justify-start">
                        <Link to={`/work-orders?asset_id=${data.id}`}>
                          <ClipboardList className="mr-2 h-3.5 w-3.5" />
                          All asset work orders
                        </Link>
                      </Button>
                    )}
                    <Button variant="secondary" size="sm" asChild className="justify-start">
                      <Link to={detailPath}>
                        <FileText className="mr-2 h-3.5 w-3.5" />
                        Asset documents
                      </Link>
                    </Button>
                  </div>
                </section>
              </>
            ) : (
              <section className="rounded-xl border border-border bg-card p-5 shadow-card">
                <div className="mb-3 flex items-center gap-2">
                  <Lock className="h-4 w-4 text-primary" />
                  <h2 className="font-display text-sm font-semibold text-foreground">
                    Maintenance actions
                  </h2>
                </div>
                <p className="mb-4 text-xs text-muted-foreground">
                  Work orders, PM checklists, and asset documents require a MaintOps account.
                </p>

                <Button variant="primary" size="sm" asChild className="w-full">
                  <Link to={loginRedirect}>
                    <LogIn className="mr-2 h-3.5 w-3.5" />
                    Sign in to view your maintenance tasks
                  </Link>
                </Button>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

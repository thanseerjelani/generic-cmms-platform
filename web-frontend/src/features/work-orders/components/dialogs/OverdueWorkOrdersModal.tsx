import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Clock, Play, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useAuthStore } from '@/store/auth.store';

import { useWorkOrdersListQuery } from '../../hooks/useWorkOrderQueries';
import type { WorkOrderSummary } from '../../types/workOrder.types';
import { WorkOrderStatusBadge } from '../WorkOrderStatusBadge';

export const OVERDUE_MODAL_DISMISSED_KEY = 'maintops:overdue_wo_modal_dismissed';

function formatOverdueAge(dueIso: string): string {
  const dueMs = new Date(dueIso).getTime();
  if (Number.isNaN(dueMs)) return 'Overdue';
  const diffHours = Math.max(1, Math.floor((Date.now() - dueMs) / (1000 * 60 * 60)));
  if (diffHours < 24) return `${diffHours}h overdue`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d overdue`;
}

export function OverdueWorkOrdersModal() {
  const navigate = useNavigate();
  const { user, hasPermission } = useAuthStore();

  const isTechnicianQueueUser =
    Boolean(user?.id) &&
    hasPermission('work_orders.read') &&
    hasPermission('work_orders.start') &&
    !hasPermission('work_orders.assign');

  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !user?.id) return false;
    return window.sessionStorage.getItem(OVERDUE_MODAL_DISMISSED_KEY) === user.id;
  });

  const queueQuery = useWorkOrdersListQuery(
    {
      statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'],
      page: 1,
      page_size: 50,
    },
    isTechnicianQueueUser && !dismissed
  );

  const overdueItems = useMemo<WorkOrderSummary[]>(() => {
    const items = queueQuery.data?.items ?? [];
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayStartMs = todayStart.getTime();
    return items
      .filter((wo) => wo.due_at && new Date(wo.due_at).getTime() < todayStartMs)
      .sort((a, b) => new Date(a.due_at!).getTime() - new Date(b.due_at!).getTime());
  }, [queueQuery.data?.items]);

  const isOpen = isTechnicianQueueUser && !dismissed && overdueItems.length > 0;

  const handleDismiss = () => {
    if (typeof window !== 'undefined' && user?.id) {
      window.sessionStorage.setItem(OVERDUE_MODAL_DISMISSED_KEY, user.id);
    }
    setDismissed(true);
  };

  const handleOpenWorkOrder = (wo: WorkOrderSummary) => {
    handleDismiss();
    if (wo.status === 'IN_PROGRESS') {
      navigate(`/work-orders/${wo.id}/execute`);
    } else {
      navigate(`/work-orders/${wo.id}`);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleDismiss}
      className="max-w-2xl"
      data-testid="overdue-work-orders-modal"
    >
      <div className="rounded-xl border border-border bg-card shadow-card-elevated overflow-hidden">
        <div className="flex items-start justify-between gap-3 border-b border-border bg-destructive/5 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-destructive/30 bg-destructive/10 text-destructive">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold tracking-tight text-foreground">
                Overdue Work Orders ({overdueItems.length})
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                You have assigned Work Orders past their due time. Select one to open or continue
                execution.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close overdue work orders dialog"
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[400px] divide-y divide-border overflow-y-auto px-5 py-2">
          {overdueItems.map((wo) => (
            <div
              key={wo.id}
              className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-primary">
                    {wo.work_order_number}
                  </span>
                  <WorkOrderStatusBadge status={wo.status} />
                  {wo.due_at && (
                    <span className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-destructive">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {formatOverdueAge(wo.due_at)}
                    </span>
                  )}
                </div>
                <div className="truncate text-sm font-bold text-foreground">
                  {wo.asset_name || wo.asset_code || wo.asset_id}
                </div>
                <div className="truncate text-xs text-muted-foreground">{wo.title}</div>
                {wo.due_at && (
                  <div className="font-mono text-[11px] text-destructive/90 tabular-nums">
                    Due {new Date(wo.due_at).toLocaleString()}
                  </div>
                )}
              </div>

              <Button
                type="button"
                size="md"
                variant="primary"
                onClick={() => handleOpenWorkOrder(wo)}
                className="min-h-[44px] w-full shrink-0 gap-1.5 sm:w-auto sm:min-w-[116px]"
              >
                {wo.status === 'IN_PROGRESS' ? (
                  <>
                    <Play className="h-4 w-4" />
                    Continue
                  </>
                ) : (
                  <>
                    <ArrowRight className="h-4 w-4" />
                    Open
                  </>
                )}
              </Button>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border bg-muted/20 px-5 py-3">
          <Button type="button" size="sm" variant="outline" onClick={handleDismiss}>
            Dismiss for Now
          </Button>
        </div>
      </div>
    </Modal>
  );
}

import {
  CheckCircle2,
  CircleDot,
  History,
  Lock,
  PauseCircle,
  Play,
  ShieldCheck,
  User,
  XCircle,
} from 'lucide-react';

import { cn } from '@/lib/utils';

import type { WorkOrderStatusHistory } from '../types/workOrder.types';
import { formatDateTime } from '../utils/workOrderStatus';
import { WorkOrderStatusBadge } from './WorkOrderStatusBadge';

interface WorkOrderLifecycleTimelineProps {
  history: WorkOrderStatusHistory[];
}

function getEventNodeStyle(toStatus: string): { icon: typeof CircleDot; classes: string } {
  switch (toStatus) {
    case 'IN_PROGRESS':
      return { icon: Play, classes: 'border-info/40 bg-info/15 text-info' };
    case 'ON_HOLD':
      return { icon: PauseCircle, classes: 'border-warning/40 bg-warning/15 text-warning' };
    case 'COMPLETED':
      return { icon: CheckCircle2, classes: 'border-success/40 bg-success/15 text-success' };
    case 'VERIFIED':
      return { icon: ShieldCheck, classes: 'border-success/40 bg-success/15 text-success' };
    case 'CLOSED':
      return { icon: Lock, classes: 'border-border bg-muted text-foreground' };
    case 'CANCELLED':
      return {
        icon: XCircle,
        classes: 'border-destructive/40 bg-destructive/15 text-destructive',
      };
    default:
      return { icon: CircleDot, classes: 'border-primary/40 bg-primary/15 text-primary' };
  }
}

export function WorkOrderLifecycleTimeline({ history }: WorkOrderLifecycleTimelineProps) {
  const ordered = [...history].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-primary" />
          <h2 className="font-display text-sm font-bold tracking-tight text-foreground">
            Lifecycle History
          </h2>
        </div>
        <span className="rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
          {ordered.length} event{ordered.length === 1 ? '' : 's'}
        </span>
      </div>

      {ordered.length === 0 ? (
        <div className="p-5 text-xs text-muted-foreground">
          No persisted lifecycle history entries found.
        </div>
      ) : (
        <ol className="p-5">
          {ordered.map((entry, idx) => {
            const { icon: Icon, classes } = getEventNodeStyle(entry.to_status);
            const isLast = idx === ordered.length - 1;

            return (
              <li key={entry.id} className="relative flex gap-3.5 pb-5 last:pb-0">
                {!isLast && (
                  <span
                    aria-hidden="true"
                    className="absolute left-[13px] top-7 bottom-0 w-px bg-border"
                  />
                )}
                <div
                  className={cn(
                    'relative z-10 mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border',
                    classes
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                </div>

                <div className="min-w-0 flex-1 space-y-1.5 pt-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {entry.action && (
                        <span className="font-mono text-xs font-bold text-foreground">
                          {entry.action}
                        </span>
                      )}
                      {entry.from_status ? (
                        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                          <WorkOrderStatusBadge status={entry.from_status} />
                          <span className="text-xs">→</span>
                          <WorkOrderStatusBadge status={entry.to_status} />
                        </span>
                      ) : (
                        <WorkOrderStatusBadge status={entry.to_status} />
                      )}
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {formatDateTime(entry.created_at)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <User className="h-3 w-3" />
                      <strong className="font-medium text-foreground">
                        {entry.actor_name || entry.actor_system || 'System'}
                      </strong>
                    </span>
                  </div>

                  {entry.reason && (
                    <div className="rounded-md border border-border/70 bg-muted/30 px-2.5 py-1.5 text-xs text-foreground">
                      {entry.reason}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

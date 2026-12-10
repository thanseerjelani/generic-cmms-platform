import { History } from 'lucide-react';

import type { WorkOrderStatusHistory } from '../types/workOrder.types';
import { formatDateTime } from '../utils/workOrderStatus';
import { WorkOrderStatusBadge } from './WorkOrderStatusBadge';

interface WorkOrderLifecycleTimelineProps {
  history: WorkOrderStatusHistory[];
}

export function WorkOrderLifecycleTimeline({ history }: WorkOrderLifecycleTimelineProps) {
  const ordered = [...history].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );

  return (
    <section className="rounded-lg border border-border bg-card shadow-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-primary" />
          <h2 className="font-display text-sm font-semibold text-foreground">
            Lifecycle History
          </h2>
        </div>
        <span className="font-mono text-xs text-muted-foreground">{ordered.length} event(s)</span>
      </div>

      {ordered.length === 0 ? (
        <div className="p-4 text-xs text-muted-foreground">
          No persisted lifecycle history entries found.
        </div>
      ) : (
        <ol className="divide-y divide-border">
          {ordered.map((entry) => (
            <li key={entry.id} className="px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-foreground">{entry.action}</span>
                  {entry.from_status ? (
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <WorkOrderStatusBadge status={entry.from_status} />
                      <span>→</span>
                      <WorkOrderStatusBadge status={entry.to_status} />
                    </span>
                  ) : (
                    <WorkOrderStatusBadge status={entry.to_status} />
                  )}
                </div>
                <span className="font-mono tabular-nums text-[11px] text-muted-foreground">
                  {formatDateTime(entry.created_at)}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                <span>
                  Actor:{' '}
                  <strong className="text-foreground">
                    {entry.actor_name || entry.actor_system || 'System'}
                  </strong>
                </span>
                {entry.reason && (
                  <span>
                    Reason / Notes: <span className="text-foreground">{entry.reason}</span>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

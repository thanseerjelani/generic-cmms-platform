/**
 * AssetStatusHistoryCard — Chronological immutable status change event log (Scope C).
 * Renders previous -> new status transitions, actor, timestamp, and optional reason.
 */

import React from 'react';
import { ArrowRight, Clock, History, Loader2, User as UserIcon } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { AssetStatusBadge } from '@/features/assets/components/AssetStatusBadge';
import { extractApiErrorMessage } from '@/features/assets/utils/asset-view.utils';
import type { AssetStatus, AssetStatusHistoryItem } from '@/features/assets/types/asset.types';

export interface AssetStatusHistoryCardProps {
  items: AssetStatusHistoryItem[];
  total: number;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  currentStatus: AssetStatus;
}

export const AssetStatusHistoryCard: React.FC<AssetStatusHistoryCardProps> = ({
  items,
  total,
  isLoading,
  isError,
  error,
  onRetry,
  currentStatus,
}) => {
  return (
    <section
      className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card"
      data-testid="card-status-history"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-info/30 bg-info/10 text-info">
            <History className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-foreground">Status History</h2>
            <p className="text-xs text-muted-foreground">
              Immutable operational transition audit log
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">Current Status:</span>
          <AssetStatusBadge status={currentStatus} />
        </div>
      </div>

      {isLoading ? (
        <div
          className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground"
          data-testid="status-history-loading"
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading status history...</span>
        </div>
      ) : isError ? (
        <div data-testid="status-history-error">
          <Alert type="error" title="Could not load status history">
            <div className="flex items-center justify-between gap-3">
              <span>{extractApiErrorMessage(error)}</span>
              <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                Retry
              </Button>
            </div>
          </Alert>
        </div>
      ) : items.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center gap-1.5 py-10 text-center"
          data-testid="status-history-empty"
        >
          <History className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm font-medium text-foreground">No status transitions recorded</p>
          <p className="text-xs text-muted-foreground">
            Operational status changes will be logged here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="text-xs text-muted-foreground">
            Total records: <span className="font-mono font-semibold text-foreground">{total}</span>
          </div>

          <div className="overflow-x-auto rounded-md border border-border">
            <table
              className="w-full text-left text-xs"
              data-testid="status-history-table"
            >
              <thead className="border-b border-border bg-muted/40 font-semibold text-muted-foreground">
                <tr>
                  <th className="px-3.5 py-2.5">Transition</th>
                  <th className="px-3.5 py-2.5">Changed By</th>
                  <th className="px-3.5 py-2.5">Date & Time</th>
                  <th className="px-3.5 py-2.5">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((entry) => (
                  <tr
                    key={entry.id}
                    className="bg-card hover:bg-muted/20"
                    data-testid={`status-history-row-${entry.id}`}
                  >
                    <td className="px-3.5 py-3 align-top whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <AssetStatusBadge status={entry.previous_status as AssetStatus} />
                        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                        <AssetStatusBadge status={entry.new_status as AssetStatus} />
                      </div>
                    </td>

                    <td className="px-3.5 py-3 align-top whitespace-nowrap">
                      <div className="flex items-center gap-1.5 font-medium text-foreground">
                        <UserIcon className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                        <span>{entry.changed_by_name || 'System / Administrator'}</span>
                      </div>
                    </td>

                    <td className="px-3.5 py-3 align-top whitespace-nowrap font-mono text-muted-foreground">
                      <div className="flex items-center gap-1.5">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        <span>{new Date(entry.changed_at).toLocaleString()}</span>
                      </div>
                    </td>

                    <td className="px-3.5 py-3 align-top text-foreground">
                      {entry.reason ? (
                        <span className="italic">"{entry.reason}"</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};

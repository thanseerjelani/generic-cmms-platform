import { ChevronDown, ChevronRight, ClipboardCheck, ShieldAlert } from 'lucide-react';
import { useState } from 'react';

import { cn } from '@/lib/utils';

import type { TodayAssignedMachineSummary } from '../types/pm.types';

interface TodayAssignedCheckpointsPanelProps {
  machineCount: number;
  totalCheckpointCount: number;
  machines: TodayAssignedMachineSummary[];
  isLoading: boolean;
}

export function TodayAssignedCheckpointsPanel({
  machineCount,
  totalCheckpointCount,
  machines,
  isLoading,
}: TodayAssignedCheckpointsPanelProps) {
  const [expandedAssetIds, setExpandedAssetIds] = useState<Set<string>>(new Set());

  const toggleAsset = (assetId: string) => {
    setExpandedAssetIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) {
        next.delete(assetId);
      } else {
        next.add(assetId);
      }
      return next;
    });
  };

  return (
    <aside className="rounded-lg border border-border bg-card shadow-card flex flex-col">
      <div className="flex items-start justify-between gap-2 border-b border-border px-4 py-3">
        <div>
          <h2 className="font-display text-sm font-semibold tracking-tight text-foreground">
            Assigned Checkpoints — Today
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            <span className="font-mono tabular-nums">{machineCount}</span> machine(s) — expand to
            view checkpoints
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-primary">
          {totalCheckpointCount}
        </span>
      </div>

      <div className="max-h-[620px] divide-y divide-border overflow-y-auto">
        {isLoading ? (
          <div className="px-4 py-10 text-center text-xs text-muted-foreground">
            Loading today&apos;s assigned checkpoints...
          </div>
        ) : machines.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-muted-foreground">
            <ClipboardCheck className="mx-auto mb-2 h-6 w-6 opacity-50" />
            No checkpoints due today for the active filters.
          </div>
        ) : (
          machines.map((machine) => {
            const isExpanded = expandedAssetIds.has(machine.asset_id);
            return (
              <div key={machine.asset_id} className="bg-card">
                <button
                  type="button"
                  onClick={() => toggleAsset(machine.asset_id)}
                  className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-muted/40"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {isExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-foreground">
                        {machine.asset_name_snapshot || machine.asset_code_snapshot || 'Asset'}
                      </div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {machine.asset_code_snapshot && (
                          <span className="font-mono">{machine.asset_code_snapshot} · </span>
                        )}
                        {machine.assignee_name_snapshot || machine.assignee_type}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {machine.overdue_count > 0 && (
                      <span
                        title="Overdue checkpoints"
                        className="inline-flex items-center gap-0.5 rounded bg-destructive/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-destructive"
                      >
                        <ShieldAlert className="h-2.5 w-2.5" />
                        {machine.overdue_count}
                      </span>
                    )}
                    <span className="inline-flex h-5 min-w-[22px] items-center justify-center rounded bg-info/10 px-1.5 font-mono text-[11px] font-semibold tabular-nums text-info">
                      {machine.due_checkpoint_count}
                    </span>
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-border/60 bg-muted/30 px-3.5 py-2 space-y-1.5">
                    {machine.checkpoints.map((cp) => (
                      <div
                        key={cp.schedule_checkpoint_rule_id}
                        className="rounded border border-border bg-card px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                            {cp.checkpoint_code_snapshot}
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            Every {cp.interval_value} {cp.interval_unit}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-foreground">{cp.prompt_snapshot}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                          <span>{cp.group_name_snapshot}</span>
                          {cp.is_required_snapshot && (
                            <span className="rounded bg-warning/10 px-1 py-0.2 font-medium text-warning">
                              Compulsory
                            </span>
                          )}
                          {(cp.photo_evidence_policy !== 'DISABLED' ||
                            cp.video_evidence_policy !== 'DISABLED' ||
                            cp.document_evidence_policy !== 'DISABLED') && (
                            <span
                              className={cn(
                                'rounded bg-info/10 px-1 py-0.2 font-mono text-info'
                              )}
                            >
                              {[
                                cp.photo_evidence_policy !== 'DISABLED'
                                  ? `Photo:${cp.photo_evidence_policy}`
                                  : null,
                                cp.video_evidence_policy !== 'DISABLED'
                                  ? `Video:${cp.video_evidence_policy}`
                                  : null,
                                cp.document_evidence_policy !== 'DISABLED'
                                  ? `Doc:${cp.document_evidence_policy}`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}

import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ExternalLink,
  ShieldAlert,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/utils';

import type { PmIntervalUnit, TodayAssignedMachineSummary } from '../types/pm.types';

const CADENCE_LABELS: { unit: PmIntervalUnit; label: string }[] = [
  { unit: 'DAY', label: 'Daily' },
  { unit: 'WEEK', label: 'Weekly' },
  { unit: 'MONTH', label: 'Monthly' },
  { unit: 'YEAR', label: 'Yearly' },
];

interface TodayAssignedCheckpointsPanelProps {
  machineCount: number;
  totalCheckpointCount: number;
  machines: TodayAssignedMachineSummary[];
  isLoading: boolean;
  selectedDateKey?: string;
  canOpenWorkOrder?: boolean;
}

function formatSelectedDayLabel(dateKey?: string): string {
  if (!dateKey) return 'Today';
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (dateKey === todayKey) return 'Today';
  const parsed = new Date(`${dateKey}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateKey;
  return parsed.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function TodayAssignedCheckpointsPanel({
  machineCount,
  totalCheckpointCount,
  machines,
  isLoading,
  selectedDateKey,
  canOpenWorkOrder = true,
}: TodayAssignedCheckpointsPanelProps) {
  const navigate = useNavigate();
  const [expandedAssetIds, setExpandedAssetIds] = useState<Set<string>>(new Set());
  const dayLabel = formatSelectedDayLabel(selectedDateKey);

  const cadenceBreakdown = useMemo(() => {
    const counts: Record<PmIntervalUnit, number> = {
      DAY: 0,
      WEEK: 0,
      MONTH: 0,
      YEAR: 0,
    };
    for (const machine of machines) {
      for (const cp of machine.checkpoints) {
        if (cp.interval_unit in counts) {
          counts[cp.interval_unit] += 1;
        }
      }
    }
    return CADENCE_LABELS.filter((entry) => counts[entry.unit] > 0).map((entry) => ({
      ...entry,
      count: counts[entry.unit],
    }));
  }, [machines]);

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
    <aside className="rounded-lg border border-border bg-card shadow-card flex flex-col xl:h-full xl:overflow-hidden">
      <div className="border-b border-border px-4 py-3 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold tracking-tight text-foreground">
              Assigned Checkpoints — {dayLabel}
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

        {cadenceBreakdown.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" data-testid="cadence-breakdown">
            {cadenceBreakdown.map((item) => (
              <span
                key={item.unit}
                className="inline-flex items-center gap-1 rounded border border-border bg-muted/60 px-2 py-0.5 text-[11px] text-foreground"
              >
                <span className="font-mono font-semibold tabular-nums">{item.count}</span>
                <span className="text-muted-foreground">{item.label}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 max-h-[620px] xl:max-h-none divide-y divide-border overflow-y-auto">
        {isLoading ? (
          <div className="px-4 py-10 text-center text-xs text-muted-foreground">
            Loading assigned checkpoints for {dayLabel}...
          </div>
        ) : machines.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-muted-foreground">
            <ClipboardCheck className="mx-auto mb-2 h-6 w-6 opacity-50" />
            No checkpoints assigned for {dayLabel} with the active filters.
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
                    {machine.checkpoints.map((cp) => {
                      const dueMs = cp.rule_due_at ? new Date(cp.rule_due_at).getTime() : NaN;
                      const todayStart = new Date();
                      todayStart.setHours(0, 0, 0, 0);
                      const isOverdue =
                        machine.overdue_count > 0 &&
                        !Number.isNaN(dueMs) &&
                        dueMs < todayStart.getTime();
                      const overdueTooltip = cp.rule_due_at
                        ? `Overdue — due ${new Date(cp.rule_due_at).toLocaleString()}`
                        : 'Overdue checkpoint';
                      const canNavigate = Boolean(cp.work_order_id && canOpenWorkOrder);

                      const cardContent = (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                                {cp.checkpoint_code_snapshot}
                              </span>
                              {isOverdue && (
                                <Tooltip title={overdueTooltip} placement="top">
                                  <span
                                    aria-label="Overdue checkpoint"
                                    className="inline-flex items-center justify-center rounded border border-destructive/30 bg-destructive/10 p-0.5 text-destructive cursor-help"
                                  >
                                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                  </span>
                                </Tooltip>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[10px] text-muted-foreground">
                                Every {cp.interval_value} {cp.interval_unit}
                              </span>
                              {canNavigate && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-primary">
                                  WO
                                  <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                                </span>
                              )}
                            </div>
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
                            {!cp.work_order_id && (
                              <span className="ml-auto font-mono text-[10px] text-muted-foreground/80">
                                Scheduled
                              </span>
                            )}
                          </div>
                        </>
                      );

                      if (canNavigate && cp.work_order_id) {
                        return (
                          <button
                            key={cp.schedule_checkpoint_rule_id}
                            type="button"
                            onClick={() => navigate(`/work-orders/${cp.work_order_id}`)}
                            title="Open linked Work Order"
                            className={cn(
                              'w-full rounded border bg-card px-2.5 py-1.5 text-left text-xs transition-colors hover:border-primary/50 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              isOverdue ? 'border-destructive/40' : 'border-border'
                            )}
                          >
                            {cardContent}
                          </button>
                        );
                      }

                      return (
                        <div
                          key={cp.schedule_checkpoint_rule_id}
                          className={cn(
                            'rounded border bg-card px-2.5 py-1.5 text-xs',
                            isOverdue ? 'border-destructive/40' : 'border-border'
                          )}
                        >
                          {cardContent}
                        </div>
                      );
                    })}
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

import { AlertTriangle, ArrowDownRight, CheckCircle2, ClipboardCheck } from 'lucide-react';

import { cn } from '@/lib/utils';

import type {
  MissingCheckpointItem,
  WorkOrderExecutionCompleteness,
} from '../types/execution.types';

interface ExecutionProgressSummaryProps {
  completeness: WorkOrderExecutionCompleteness;
  onJumpToCheckpoint?: (versionId: string, checkpointId: string) => void;
}

const REASON_LABELS: Record<MissingCheckpointItem['reason'], string> = {
  MISSING_REQUIRED_RESPONSE: 'Answer required',
  MISSING_REQUIRED_PHOTO: 'Photo required',
  MISSING_REQUIRED_VIDEO: 'Video required',
  MISSING_REQUIRED_DOCUMENT: 'Document required',
};

export function ExecutionProgressSummary({
  completeness,
  onJumpToCheckpoint,
}: ExecutionProgressSummaryProps) {
  const pct =
    completeness.required_checkpoints > 0
      ? Math.round((completeness.required_answered / completeness.required_checkpoints) * 100)
      : 100;

  return (
    <section
      className={cn(
        'rounded-xl border bg-card p-4 shadow-card space-y-3.5 transition-colors',
        completeness.ready_for_submission ? 'border-success/40' : 'border-border'
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div
            className={cn(
              'flex h-8 w-8 items-center justify-center rounded-lg border',
              completeness.ready_for_submission
                ? 'border-success/30 bg-success/10 text-success'
                : 'border-primary/25 bg-primary/10 text-primary'
            )}
          >
            <ClipboardCheck className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-bold tracking-tight text-foreground">
              Checklist Progress &amp; Readiness
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Complete all highlighted compulsory checkpoints to finish this Work Order
            </p>
          </div>
        </div>

        {completeness.ready_for_submission ? (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-success/40 bg-success/10 px-3 py-1 font-mono text-xs font-semibold text-success">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Ready to Submit
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-warning/40 bg-warning/10 px-3 py-1 font-mono text-xs font-semibold text-warning">
            <AlertTriangle className="h-3.5 w-3.5" />
            {completeness.missing_items.length > 0
              ? `${completeness.missing_items.length} Item${completeness.missing_items.length === 1 ? '' : 's'} Remaining`
              : 'Incomplete Requirements'}
          </span>
        )}
      </div>

      {/* Progress Bar */}
      <div className="space-y-1.5">
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              'h-full rounded-full transition-all duration-300',
              completeness.ready_for_submission ? 'bg-success' : 'bg-primary'
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-muted-foreground tabular-nums">
          <span>
            Required answered:{' '}
            <strong className="text-foreground">
              {completeness.required_answered}/{completeness.required_checkpoints}
            </strong>{' '}
            ({pct}%)
          </span>
          <span>
            Total: <strong className="text-foreground">{completeness.total_checkpoints}</strong> ·
            Optional answered:{' '}
            <strong className="text-foreground">{completeness.optional_answered}</strong>
          </span>
        </div>
      </div>

      {/* Evidence Summary Counts */}
      {(completeness.missing_required_photo_count > 0 ||
        completeness.missing_required_video_count > 0 ||
        completeness.missing_required_document_count > 0) && (
        <div className="flex flex-wrap gap-2 font-mono text-[11px]">
          {completeness.missing_required_photo_count > 0 && (
            <span className="rounded-md border border-warning/40 bg-warning/10 px-2.5 py-0.5 font-semibold text-warning">
              Missing Photos: {completeness.missing_required_photo_count}
            </span>
          )}
          {completeness.missing_required_video_count > 0 && (
            <span className="rounded-md border border-warning/40 bg-warning/10 px-2.5 py-0.5 font-semibold text-warning">
              Missing Videos: {completeness.missing_required_video_count}
            </span>
          )}
          {completeness.missing_required_document_count > 0 && (
            <span className="rounded-md border border-warning/40 bg-warning/10 px-2.5 py-0.5 font-semibold text-warning">
              Missing Documents: {completeness.missing_required_document_count}
            </span>
          )}
        </div>
      )}

      {/* Quick-Jump Missing Items */}
      {completeness.missing_items.length > 0 && (
        <div className="rounded-lg border border-warning/30 bg-warning/[0.04] p-3 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-warning">
            Tap to Jump to Pending Required Items ({completeness.missing_items.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {completeness.missing_items.map((item, idx) => (
              <button
                key={`${item.checklist_template_version_id}-${item.template_checkpoint_id}-${item.reason}-${idx}`}
                type="button"
                onClick={() =>
                  onJumpToCheckpoint?.(
                    item.checklist_template_version_id,
                    item.template_checkpoint_id
                  )
                }
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-warning/40 bg-card px-2.5 py-1 font-mono text-[11px] text-foreground shadow-sm hover:border-primary hover:text-primary transition-colors"
              >
                <span className="font-bold text-primary">{item.checkpoint_code}</span>
                <span className="text-muted-foreground">· {REASON_LABELS[item.reason]}</span>
                <ArrowDownRight className="h-3 w-3 text-muted-foreground" />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

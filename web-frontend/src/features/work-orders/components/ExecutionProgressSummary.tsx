import { AlertTriangle, CheckCircle2, ClipboardCheck } from 'lucide-react';

import type {
  MissingCheckpointItem,
  WorkOrderExecutionCompleteness,
} from '../types/execution.types';

interface ExecutionProgressSummaryProps {
  completeness: WorkOrderExecutionCompleteness;
  onJumpToCheckpoint?: (versionId: string, checkpointId: string) => void;
}

const REASON_LABELS: Record<MissingCheckpointItem['reason'], string> = {
  MISSING_REQUIRED_RESPONSE: 'Missing required response',
  MISSING_REQUIRED_PHOTO: 'Missing required photo',
  MISSING_REQUIRED_VIDEO: 'Missing required video',
  MISSING_REQUIRED_DOCUMENT: 'Missing required document',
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
    <section className="rounded-lg border border-border bg-card p-4 shadow-card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-primary" />
          <h2 className="font-display text-sm font-semibold text-foreground">
            Execution Progress &amp; Readiness
          </h2>
        </div>
        {completeness.ready_for_submission ? (
          <span className="inline-flex items-center gap-1 rounded border border-success/30 bg-success/10 px-2 py-0.5 font-mono text-[11px] font-medium text-success">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Ready to Submit
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded border border-warning/30 bg-warning/10 px-2 py-0.5 font-mono text-[11px] font-medium text-warning">
            <AlertTriangle className="h-3.5 w-3.5" />
            Incomplete Requirements
          </span>
        )}
      </div>

      {/* Progress Bar */}
      <div className="space-y-1">
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full bg-primary transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
          <span>
            Required answered:{' '}
            <strong className="text-foreground">
              {completeness.required_answered}/{completeness.required_checkpoints}
            </strong>{' '}
            ({pct}%)
          </span>
          <span>
            Total checkpoints: <strong className="text-foreground">{completeness.total_checkpoints}</strong>{' '}
            · Optional answered:{' '}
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
            <span className="rounded border border-warning/30 bg-warning/10 px-2 py-0.5 text-warning">
              Missing Photos: {completeness.missing_required_photo_count}
            </span>
          )}
          {completeness.missing_required_video_count > 0 && (
            <span className="rounded border border-warning/30 bg-warning/10 px-2 py-0.5 text-warning">
              Missing Videos: {completeness.missing_required_video_count}
            </span>
          )}
          {completeness.missing_required_document_count > 0 && (
            <span className="rounded border border-warning/30 bg-warning/10 px-2 py-0.5 text-warning">
              Missing Documents: {completeness.missing_required_document_count}
            </span>
          )}
        </div>
      )}

      {/* Missing Items Jump List */}
      {completeness.missing_items.length > 0 && (
        <div className="rounded-md border border-border bg-muted/30 p-3 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Pending Required Items ({completeness.missing_items.length})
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
                className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 font-mono text-[10px] text-foreground hover:border-primary hover:text-primary transition-colors"
              >
                <span className="font-semibold">{item.checkpoint_code}</span>
                <span className="text-muted-foreground">· {REASON_LABELS[item.reason]}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

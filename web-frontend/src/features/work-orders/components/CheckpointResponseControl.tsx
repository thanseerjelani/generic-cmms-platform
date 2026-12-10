import { CheckCircle2, Circle } from 'lucide-react';

import { cn } from '@/lib/utils';
import type {
  WorkOrderCheckpointEvidence,
  WorkOrderCheckpointResponse,
} from '../types/execution.types';
import type { WorkOrderCheckpointSnapshot } from '../types/workOrder.types';
import { CheckpointEvidenceUploader } from './CheckpointEvidenceUploader';

export interface LocalCheckpointDraft {
  booleanValue: boolean | null;
  numericValue: string;
  textValue: string;
  remarks: string;
  dirty: boolean;
}

interface CheckpointResponseControlProps {
  workOrderId: string;
  checklistTemplateVersionId: string;
  rule: WorkOrderCheckpointSnapshot;
  persisted: WorkOrderCheckpointResponse | undefined;
  draft: LocalCheckpointDraft;
  evidence: WorkOrderCheckpointEvidence[];
  isEditable: boolean;
  hasMissingError?: boolean;
  onChange: (patch: Partial<LocalCheckpointDraft>) => void;
}

export function CheckpointResponseControl({
  workOrderId,
  checklistTemplateVersionId,
  rule,
  persisted,
  draft,
  evidence,
  isEditable,
  hasMissingError = false,
  onChange,
}: CheckpointResponseControlProps) {
  const isAnswered =
    rule.response_type === 'BOOLEAN'
      ? draft.booleanValue !== null
      : rule.response_type === 'NUMERIC'
        ? draft.numericValue.trim() !== ''
        : draft.textValue.trim() !== '';

  const statusBadge =
    persisted?.status === 'SUBMITTED' ? (
      <span className="inline-flex items-center gap-1 rounded border border-success/30 bg-success/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-success">
        <CheckCircle2 className="h-3 w-3" />
        Submitted
      </span>
    ) : persisted ? (
      <span className="inline-flex items-center gap-1 rounded border border-info/30 bg-info/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-info">
        Draft (v{persisted.version}){draft.dirty ? ' · Unsaved' : ''}
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
        <Circle className="h-2.5 w-2.5" />
        {draft.dirty ? 'Unsaved' : 'Unanswered'}
      </span>
    );

  return (
    <div
      id={`cp-${rule.checklist_template_version_id}-${rule.template_checkpoint_id}`}
      className={cn(
        'rounded-lg border bg-card p-4 transition-colors space-y-3',
        hasMissingError ? 'border-warning/70 ring-1 ring-warning/30' : 'border-border'
      )}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold text-primary">
              #{rule.display_order} · {rule.checkpoint_code}
            </span>
            {rule.is_required ? (
              <span className="rounded border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-destructive">
                Compulsory
              </span>
            ) : (
              <span className="rounded border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                Optional
              </span>
            )}
            <span className="rounded border border-border bg-muted/30 px-1.5 py-0.5 font-mono text-[10px] text-foreground">
              {rule.response_type}
            </span>
            <span className="font-mono text-[10px] text-muted-foreground">
              Every {rule.interval_value} {rule.interval_unit}
            </span>
          </div>

          <h4 className="text-sm font-semibold text-foreground">{rule.prompt}</h4>

          {rule.instructions && (
            <p className="text-xs text-muted-foreground leading-relaxed">{rule.instructions}</p>
          )}

          {(rule.expected_value || rule.unit) && (
            <div className="flex flex-wrap gap-3 font-mono text-[11px] text-muted-foreground">
              {rule.expected_value && (
                <span>
                  Expected: <strong className="text-foreground">{rule.expected_value}</strong>
                </span>
              )}
              {rule.unit && (
                <span>
                  Unit: <strong className="text-foreground">{rule.unit}</strong>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="shrink-0">{statusBadge}</div>
      </div>

      {/* Response Input Control */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
        <div className="md:col-span-6">
          {rule.response_type === 'BOOLEAN' && (
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">Response (Yes / No)</div>
              <div className="inline-flex rounded-md border border-border bg-background p-0.5">
                <button
                  type="button"
                  disabled={!isEditable}
                  onClick={() => onChange({ booleanValue: true })}
                  aria-pressed={draft.booleanValue === true}
                  className={cn(
                    'min-h-[44px] min-w-[80px] rounded px-4 text-xs font-semibold transition-colors',
                    draft.booleanValue === true
                      ? 'bg-success text-white'
                      : 'text-muted-foreground hover:text-foreground disabled:opacity-60'
                  )}
                >
                  Yes
                </button>
                <button
                  type="button"
                  disabled={!isEditable}
                  onClick={() => onChange({ booleanValue: false })}
                  aria-pressed={draft.booleanValue === false}
                  className={cn(
                    'min-h-[44px] min-w-[80px] rounded px-4 text-xs font-semibold transition-colors',
                    draft.booleanValue === false
                      ? 'bg-destructive text-destructive-foreground'
                      : 'text-muted-foreground hover:text-foreground disabled:opacity-60'
                  )}
                >
                  No
                </button>
              </div>
              {!isAnswered && (
                <div className="font-mono text-[10px] text-muted-foreground">Not selected</div>
              )}
            </div>
          )}

          {rule.response_type === 'NUMERIC' && (
            <div className="space-y-1">
              <label
                htmlFor={`num-${rule.checklist_template_version_id}-${rule.template_checkpoint_id}`}
                className="block text-[11px] font-medium text-muted-foreground"
              >
                Numeric Reading{rule.unit ? ` (${rule.unit})` : ''}
              </label>
              <input
                id={`num-${rule.checklist_template_version_id}-${rule.template_checkpoint_id}`}
                type="text"
                inputMode="decimal"
                disabled={!isEditable}
                value={draft.numericValue}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '' || /^-?\d*(\.\d*)?$/.test(val)) {
                    onChange({ numericValue: val });
                  }
                }}
                placeholder={rule.expected_value ? `Expected ${rule.expected_value}` : 'Enter reading...'}
                className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 font-mono text-sm tabular-nums text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary disabled:bg-muted/40"
              />
            </div>
          )}

          {rule.response_type === 'TEXT' && (
            <div className="space-y-1">
              <label
                htmlFor={`txt-${rule.checklist_template_version_id}-${rule.template_checkpoint_id}`}
                className="block text-[11px] font-medium text-muted-foreground"
              >
                Observation / Text Response
              </label>
              <textarea
                id={`txt-${rule.checklist_template_version_id}-${rule.template_checkpoint_id}`}
                rows={2}
                disabled={!isEditable}
                value={draft.textValue}
                onChange={(e) => onChange({ textValue: e.target.value })}
                placeholder="Enter text response..."
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary disabled:bg-muted/40"
              />
            </div>
          )}
        </div>

        <div className="md:col-span-6 space-y-1">
          <label
            htmlFor={`rem-${rule.checklist_template_version_id}-${rule.template_checkpoint_id}`}
            className="block text-[11px] font-medium text-muted-foreground"
          >
            Remarks (Optional)
          </label>
          <textarea
            id={`rem-${rule.checklist_template_version_id}-${rule.template_checkpoint_id}`}
            rows={2}
            disabled={!isEditable}
            value={draft.remarks}
            onChange={(e) => onChange({ remarks: e.target.value })}
            placeholder="Technician notes or observations..."
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary disabled:bg-muted/40"
          />
        </div>
      </div>

      {/* Policy-governed Evidence Uploader */}
      <CheckpointEvidenceUploader
        workOrderId={workOrderId}
        checklistTemplateVersionId={checklistTemplateVersionId}
        templateCheckpointId={rule.template_checkpoint_id}
        photoPolicy={rule.photo_evidence_policy ?? 'DISABLED'}
        videoPolicy={rule.video_evidence_policy ?? 'DISABLED'}
        documentPolicy={rule.document_evidence_policy ?? 'DISABLED'}
        evidence={evidence}
        isEditable={isEditable}
      />
    </div>
  );
}

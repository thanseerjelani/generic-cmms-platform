import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Circle,
  Info,
  Target,
  X,
  XCircle,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import type {
  WorkOrderCheckpointEvidence,
  WorkOrderCheckpointResponse,
} from '../types/execution.types';
import type { WorkOrderCheckpointSnapshot } from '../types/workOrder.types';
import {
  matchesNumericExpected,
  matchesTextExpected,
  parseBooleanExpected,
} from '../utils/submissionHistory.utils';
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
  isHighlighted?: boolean;
  stepIndex?: number;
  onChange: (patch: Partial<LocalCheckpointDraft>) => void;
}

function evaluateDraftConformity(
  rule: WorkOrderCheckpointSnapshot,
  draft: LocalCheckpointDraft
): 'unanswered' | 'conforming' | 'non_conforming' {
  if (rule.response_type === 'BOOLEAN') {
    if (draft.booleanValue === null) return 'unanswered';
    const expected = parseBooleanExpected(rule.expected_value) ?? true;
    return draft.booleanValue === expected ? 'conforming' : 'non_conforming';
  }
  if (rule.response_type === 'NUMERIC') {
    const trimmed = draft.numericValue.trim();
    if (!trimmed) return 'unanswered';
    const num = Number(trimmed);
    if (Number.isNaN(num)) return 'non_conforming';
    return matchesNumericExpected(num, rule.expected_value) ? 'conforming' : 'non_conforming';
  }
  const trimmed = draft.textValue.trim();
  if (!trimmed) return 'unanswered';
  return matchesTextExpected(trimmed, rule.expected_value) ? 'conforming' : 'non_conforming';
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
  isHighlighted = false,
  stepIndex,
  onChange,
}: CheckpointResponseControlProps) {
  const conformity = evaluateDraftConformity(rule, draft);
  const isAnswered = conformity !== 'unanswered';
  const stepNumber = String(stepIndex ?? rule.display_order).padStart(2, '0');

  const cardHighlightClass =
    hasMissingError && !isAnswered
      ? 'border-warning/60 border-l-warning bg-warning/[0.04] ring-1 ring-warning/25'
      : conformity === 'non_conforming'
        ? 'border-destructive/50 border-l-destructive bg-destructive/[0.03]'
        : conformity === 'conforming' && !hasMissingError
          ? 'border-success/40 border-l-success bg-success/[0.02]'
          : hasMissingError
            ? 'border-warning/60 border-l-warning bg-warning/[0.03]'
            : rule.is_required
              ? 'border-border border-l-warning/80 bg-card'
              : 'border-border border-l-border bg-card';

  const stepCircleClass =
    conformity === 'non_conforming'
      ? 'border-destructive bg-destructive text-destructive-foreground'
      : conformity === 'conforming' && !hasMissingError
        ? 'border-success bg-success text-white'
        : hasMissingError || rule.is_required
          ? 'border-warning/50 bg-warning/15 text-warning'
          : 'border-border bg-muted text-muted-foreground';

  const statusBadge =
    persisted?.status === 'SUBMITTED' ? (
      <span className="inline-flex items-center gap-1 rounded-md border border-success/40 bg-success/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-success">
        <CheckCircle2 className="h-3 w-3" />
        Submitted
      </span>
    ) : conformity === 'non_conforming' ? (
      <span className="inline-flex items-center gap-1 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-destructive">
        <AlertTriangle className="h-3 w-3" />
        Attention Flagged
      </span>
    ) : persisted ? (
      <span className="inline-flex items-center gap-1 rounded-md border border-info/40 bg-info/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-info">
        Draft (v{persisted.version}){draft.dirty ? ' · Unsaved' : ''}
      </span>
    ) : isAnswered ? (
      <span className="inline-flex items-center gap-1 rounded-md border border-success/40 bg-success/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-success">
        <Check className="h-3 w-3" />
        Answered · Unsaved
      </span>
    ) : hasMissingError ? (
      <span className="inline-flex items-center gap-1 rounded-md border border-warning/50 bg-warning/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-warning">
        <AlertTriangle className="h-3 w-3" />
        Action Required
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
        <Circle className="h-2.5 w-2.5" />
        Unanswered
      </span>
    );

  return (
    <div
      id={`cp-${rule.checklist_template_version_id}-${rule.template_checkpoint_id}`}
      className={cn(
        'rounded-xl border border-l-4 p-4 sm:p-5 transition-all space-y-4 focus-within:ring-2 focus-within:ring-primary/25 focus-within:border-primary/50',
        cardHighlightClass,
        isHighlighted && 'ring-2 ring-primary ring-offset-2 ring-offset-background'
      )}
    >
      {/* Header Row with Prominent Step Badge & Highlighted Prompt */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div
            className={cn(
              'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border font-mono text-xs font-bold tabular-nums transition-colors',
              stepCircleClass
            )}
          >
            {conformity === 'conforming' && !hasMissingError ? (
              <Check className="h-4.5 w-4.5" />
            ) : conformity === 'non_conforming' ? (
              <X className="h-4.5 w-4.5" />
            ) : (
              stepNumber
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-primary">
                #{rule.display_order} · {rule.checkpoint_code}
              </span>
              {rule.is_required ? (
                <span className="rounded border border-destructive/35 bg-destructive/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-destructive">
                  Compulsory
                </span>
              ) : (
                <span className="rounded border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                  Optional
                </span>
              )}
              <span className="rounded border border-border bg-muted/40 px-2 py-0.5 font-mono text-[10px] font-medium text-foreground">
                {rule.response_type}
              </span>
              <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                Every {rule.interval_value} {rule.interval_unit}
              </span>
            </div>

            <h4 className="text-base font-bold leading-snug text-foreground">{rule.prompt}</h4>

            {rule.instructions && (
              <div className="flex items-start gap-2 rounded-lg border border-border/70 bg-muted/35 px-3 py-2 text-xs text-muted-foreground leading-relaxed">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>{rule.instructions}</span>
              </div>
            )}

            {(rule.expected_value || rule.unit) && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-primary/25 bg-primary/[0.06] px-2.5 py-1 font-mono text-xs text-foreground">
                  <Target className="h-3.5 w-3.5 text-primary" />
                  {rule.expected_value && (
                    <span>
                      Expected: <strong>{rule.expected_value}</strong>
                    </span>
                  )}
                  {rule.unit && (
                    <span>
                      {rule.expected_value ? ' · ' : ''}Unit: <strong>{rule.unit}</strong>
                    </span>
                  )}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="shrink-0">{statusBadge}</div>
      </div>

      {/* Response Input Control + Remarks */}
      <div className="grid grid-cols-1 gap-4 border-t border-border/60 pt-3.5 md:grid-cols-12">
        <div className="md:col-span-6">
          {rule.response_type === 'BOOLEAN' && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-muted-foreground">
                Select Result (Yes / No)
              </div>
              <div className="inline-flex w-full gap-2 sm:w-auto">
                <button
                  type="button"
                  disabled={!isEditable}
                  onClick={() => onChange({ booleanValue: true })}
                  aria-pressed={draft.booleanValue === true}
                  className={cn(
                    'inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg border px-5 text-sm font-bold transition-all sm:flex-none sm:min-w-[116px]',
                    draft.booleanValue === true
                      ? 'border-success bg-success text-white shadow-sm'
                      : 'border-border bg-background text-foreground hover:border-success/60 hover:bg-success/5 disabled:opacity-60'
                  )}
                >
                  <Check className="h-4 w-4" />
                  Yes
                </button>
                <button
                  type="button"
                  disabled={!isEditable}
                  onClick={() => onChange({ booleanValue: false })}
                  aria-pressed={draft.booleanValue === false}
                  className={cn(
                    'inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg border px-5 text-sm font-bold transition-all sm:flex-none sm:min-w-[116px]',
                    draft.booleanValue === false
                      ? 'border-destructive bg-destructive text-destructive-foreground shadow-sm'
                      : 'border-border bg-background text-foreground hover:border-destructive/60 hover:bg-destructive/5 disabled:opacity-60'
                  )}
                >
                  <X className="h-4 w-4" />
                  No
                </button>
              </div>
              {!isAnswered && (
                <div className="font-mono text-[11px] text-muted-foreground">Not selected yet</div>
              )}
              {conformity === 'non_conforming' && (
                <div className="inline-flex items-center gap-1 text-xs font-medium text-destructive">
                  <XCircle className="h-3.5 w-3.5" />
                  Does not match expected result ({rule.expected_value || 'Yes'})
                </div>
              )}
            </div>
          )}

          {rule.response_type === 'NUMERIC' && (
            <div className="space-y-1.5">
              <label
                htmlFor={`num-${rule.checklist_template_version_id}-${rule.template_checkpoint_id}`}
                className="block text-xs font-semibold text-muted-foreground"
              >
                Numeric Reading{rule.unit ? ` (${rule.unit})` : ''}
              </label>
              <div className="relative flex items-center">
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
                  placeholder={
                    rule.expected_value ? `Target: ${rule.expected_value}` : 'Enter reading...'
                  }
                  className={cn(
                    'min-h-[48px] w-full rounded-lg border bg-background px-3.5 font-mono text-base font-semibold tabular-nums text-foreground placeholder:font-normal placeholder:text-muted-foreground focus:outline-none focus:ring-2 disabled:bg-muted/40',
                    rule.unit ? 'pr-16' : '',
                    conformity === 'non_conforming'
                      ? 'border-destructive focus:border-destructive focus:ring-destructive/20'
                      : conformity === 'conforming'
                        ? 'border-success/60 focus:border-success focus:ring-success/20'
                        : 'border-border focus:border-primary focus:ring-primary/20'
                  )}
                />
                {rule.unit && (
                  <span className="pointer-events-none absolute right-2.5 rounded-md border border-border bg-muted px-2 py-1 font-mono text-xs font-semibold text-muted-foreground">
                    {rule.unit}
                  </span>
                )}
              </div>
              {isAnswered && rule.expected_value && (
                <div
                  className={cn(
                    'inline-flex items-center gap-1 text-xs font-medium',
                    conformity === 'conforming' ? 'text-success' : 'text-destructive'
                  )}
                >
                  {conformity === 'conforming' ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Within expected range ({rule.expected_value})
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Outside expected target ({rule.expected_value})
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {rule.response_type === 'TEXT' && (
            <div className="space-y-1.5">
              <label
                htmlFor={`txt-${rule.checklist_template_version_id}-${rule.template_checkpoint_id}`}
                className="block text-xs font-semibold text-muted-foreground"
              >
                Observation / Text Response
              </label>
              <textarea
                id={`txt-${rule.checklist_template_version_id}-${rule.template_checkpoint_id}`}
                rows={2}
                disabled={!isEditable}
                value={draft.textValue}
                onChange={(e) => onChange({ textValue: e.target.value })}
                placeholder="Enter your observation..."
                className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:bg-muted/40"
              />
            </div>
          )}
        </div>

        <div className="md:col-span-6 space-y-1.5">
          <label
            htmlFor={`rem-${rule.checklist_template_version_id}-${rule.template_checkpoint_id}`}
            className="block text-xs font-semibold text-muted-foreground"
          >
            Remarks (Optional)
          </label>
          <textarea
            id={`rem-${rule.checklist_template_version_id}-${rule.template_checkpoint_id}`}
            rows={2}
            disabled={!isEditable}
            value={draft.remarks}
            onChange={(e) => onChange({ remarks: e.target.value })}
            placeholder="Add any shop-floor notes or anomalies..."
            className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:bg-muted/40"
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

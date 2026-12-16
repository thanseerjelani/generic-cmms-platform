import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CheckSquare,
  Circle,
  FileText,
  Layers,
  MessageSquare,
  Target,
  Video,
  XCircle,
} from 'lucide-react';

import { cn } from '@/lib/utils';

import type {
  WorkOrderCheckpointEvidence,
  WorkOrderCheckpointResponse,
} from '../types/execution.types';
import type { WorkOrderChecklist, WorkOrderCheckpointSnapshot } from '../types/workOrder.types';
import {
  matchesNumericExpected,
  matchesTextExpected,
  parseBooleanExpected,
} from '../utils/submissionHistory.utils';

interface WorkOrderChecklistSnapshotPanelProps {
  checklist: WorkOrderChecklist | null;
  responses?: WorkOrderCheckpointResponse[];
  evidence?: WorkOrderCheckpointEvidence[];
}

type CheckpointResultState = 'conforming' | 'non_conforming' | 'pending_required' | 'pending_optional';

function evaluateRuleResponse(
  rule: WorkOrderCheckpointSnapshot,
  resp: WorkOrderCheckpointResponse | undefined
): { state: CheckpointResultState; displayValue: string | null } {
  if (!resp) {
    return {
      state: rule.is_required ? 'pending_required' : 'pending_optional',
      displayValue: null,
    };
  }

  if (rule.response_type === 'BOOLEAN') {
    if (resp.boolean_value === null || resp.boolean_value === undefined) {
      return {
        state: rule.is_required ? 'pending_required' : 'pending_optional',
        displayValue: null,
      };
    }
    const expected = parseBooleanExpected(rule.expected_value) ?? true;
    return {
      state: resp.boolean_value === expected ? 'conforming' : 'non_conforming',
      displayValue: resp.boolean_value ? 'Yes' : 'No',
    };
  }

  if (rule.response_type === 'NUMERIC') {
    if (resp.numeric_value === null || resp.numeric_value === undefined) {
      return {
        state: rule.is_required ? 'pending_required' : 'pending_optional',
        displayValue: null,
      };
    }
    const ok = matchesNumericExpected(Number(resp.numeric_value), rule.expected_value);
    const valStr = `${resp.numeric_value}${rule.unit ? ` ${rule.unit}` : ''}`;
    return {
      state: ok ? 'conforming' : 'non_conforming',
      displayValue: valStr,
    };
  }

  const trimmed = resp.text_value?.trim() ?? '';
  if (!trimmed) {
    return {
      state: rule.is_required ? 'pending_required' : 'pending_optional',
      displayValue: null,
    };
  }
  const ok = matchesTextExpected(trimmed, rule.expected_value);
  return {
    state: ok ? 'conforming' : 'non_conforming',
    displayValue: trimmed,
  };
}

export function WorkOrderChecklistSnapshotPanel({
  checklist,
  responses = [],
  evidence = [],
}: WorkOrderChecklistSnapshotPanelProps) {
  if (!checklist) {
    return (
      <section className="rounded-xl border border-border bg-card p-5 shadow-card">
        <h2 className="font-display text-sm font-semibold text-foreground">
          Checklist &amp; Checkpoint Snapshot
        </h2>
        <p className="mt-2 text-xs text-muted-foreground">
          No checklist snapshot is attached to this Work Order.
        </p>
      </section>
    );
  }

  const sources = checklist.checklist_sources_snapshot;
  const rules = [...checklist.checkpoint_rules_snapshot].sort(
    (a, b) => a.display_order - b.display_order
  );

  const responsesByKey = new Map<string, WorkOrderCheckpointResponse>();
  for (const r of responses) {
    responsesByKey.set(`${r.checklist_template_version_id}:${r.template_checkpoint_id}`, r);
  }

  const evidenceCountByKey = new Map<string, number>();
  for (const ev of evidence) {
    const k = `${ev.checklist_template_version_id}:${ev.template_checkpoint_id}`;
    evidenceCountByKey.set(k, (evidenceCountByKey.get(k) ?? 0) + 1);
  }

  let conformingCount = 0;
  let issueCount = 0;
  let compulsoryCount = 0;
  for (const cp of rules) {
    if (cp.is_required) compulsoryCount += 1;
    const verId = cp.checklist_template_version_id ?? checklist.checklist_template_version_id;
    const { state } = evaluateRuleResponse(cp, responsesByKey.get(`${verId}:${cp.template_checkpoint_id}`));
    if (state === 'conforming') conformingCount += 1;
    if (state === 'non_conforming') issueCount += 1;
  }

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <CheckSquare className="h-4 w-4 text-primary" />
          <h2 className="font-display text-sm font-bold tracking-tight text-foreground">
            Checklist &amp; Highlighted Checkpoints
          </h2>
          {checklist.is_multi_checklist && (
            <span className="inline-flex items-center gap-1 rounded-md border border-info/30 bg-info/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-info">
              <Layers className="h-3 w-3" />
              Multi-Checklist ({sources.length} sources)
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
          <span className="rounded-md border border-border bg-muted/50 px-2 py-0.5 text-muted-foreground">
            <strong className="text-foreground">{rules.length}</strong> checkpoint
            {rules.length === 1 ? '' : 's'}
          </span>
          {compulsoryCount > 0 && (
            <span className="rounded-md border border-warning/30 bg-warning/10 px-2 py-0.5 font-semibold text-warning">
              {compulsoryCount} Compulsory
            </span>
          )}
          {conformingCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md border border-success/30 bg-success/10 px-2 py-0.5 font-semibold text-success">
              <CheckCircle2 className="h-3 w-3" />
              {conformingCount} OK
            </span>
          )}
          {issueCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-0.5 font-semibold text-destructive">
              <AlertTriangle className="h-3 w-3" />
              {issueCount} Flagged
            </span>
          )}
        </div>
      </div>

      {/* Authoritative Checklist Sources Snapshot */}
      <div className="border-b border-border bg-muted/25 px-5 py-3">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Source Checklists (Immutable Snapshot)
        </div>
        <div className="flex flex-wrap gap-2">
          {sources.map((src) => (
            <div
              key={src.checklist_template_version_id}
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs shadow-sm"
            >
              <span className="font-mono font-bold text-primary">{src.checklist_template_code}</span>
              <span className="font-medium text-foreground">{src.checklist_template_name}</span>
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                v{src.checklist_version_number}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Highlighted Checkpoint Cards */}
      <div className="divide-y divide-border/70 p-4 space-y-3">
        {rules.map((cp, idx) => {
          const verId = cp.checklist_template_version_id ?? checklist.checklist_template_version_id;
          const respKey = `${verId}:${cp.template_checkpoint_id}`;
          const resp = responsesByKey.get(respKey);
          const evCount = evidenceCountByKey.get(respKey) ?? 0;
          const { state, displayValue } = evaluateRuleResponse(cp, resp);
          const stepNumber = String(cp.display_order || idx + 1).padStart(2, '0');

          const cardTone =
            state === 'conforming'
              ? 'border-success/35 border-l-success bg-success/[0.02]'
              : state === 'non_conforming'
                ? 'border-destructive/45 border-l-destructive bg-destructive/[0.03]'
                : state === 'pending_required'
                  ? 'border-warning/35 border-l-warning bg-warning/[0.02]'
                  : 'border-border border-l-border bg-card';

          const stepCircleTone =
            state === 'conforming'
              ? 'border-success bg-success text-white'
              : state === 'non_conforming'
                ? 'border-destructive bg-destructive text-destructive-foreground'
                : state === 'pending_required'
                  ? 'border-warning/50 bg-warning/10 text-warning'
                  : 'border-border bg-muted text-muted-foreground';

          const hasPhoto = cp.photo_evidence_policy && cp.photo_evidence_policy !== 'DISABLED';
          const hasVideo = cp.video_evidence_policy && cp.video_evidence_policy !== 'DISABLED';
          const hasDoc = cp.document_evidence_policy && cp.document_evidence_policy !== 'DISABLED';

          return (
            <div
              key={`${verId ?? 'v'}-${cp.template_checkpoint_id}-${idx}`}
              className={cn(
                'rounded-xl border border-l-4 p-4 transition-colors',
                cardTone
              )}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  {/* Numbered Step Circle */}
                  <div
                    className={cn(
                      'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-mono text-xs font-bold tabular-nums',
                      stepCircleTone
                    )}
                  >
                    {state === 'conforming' ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : state === 'non_conforming' ? (
                      <XCircle className="h-4 w-4" />
                    ) : (
                      stepNumber
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    {/* Badges */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] font-bold text-primary">
                        {cp.checkpoint_code}
                      </span>
                      {cp.is_required ? (
                        <span className="rounded border border-warning/40 bg-warning/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-warning">
                          COMPULSORY
                        </span>
                      ) : (
                        <span className="rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          OPTIONAL
                        </span>
                      )}
                      <span className="rounded border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                        {cp.response_type}
                      </span>
                      {cp.interval_value && cp.interval_unit && (
                        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                          Every {cp.interval_value} {cp.interval_unit}
                        </span>
                      )}
                    </div>

                    {/* Checkpoint Prompt */}
                    <div className="text-sm font-semibold text-foreground">{cp.prompt}</div>

                    {cp.instructions && (
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {cp.instructions}
                      </p>
                    )}

                    {/* Target / Source / Evidence Metadata Row */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5 text-[11px] text-muted-foreground">
                      {(cp.expected_value || cp.unit) && (
                        <span className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 font-mono text-[10px] text-foreground">
                          <Target className="h-3 w-3 text-primary" />
                          Expected: <strong>{cp.expected_value || '—'}</strong>
                          {cp.unit ? ` (${cp.unit})` : ''}
                        </span>
                      )}
                      <span>
                        Checklist:{' '}
                        <strong className="text-foreground">
                          {cp.checklist_template_name || checklist.template_name_snapshot}
                        </strong>{' '}
                        <span className="font-mono">
                          ({cp.checklist_template_code || checklist.template_code_snapshot} · v
                          {cp.checklist_version_number ?? checklist.version_number_snapshot})
                        </span>
                      </span>

                      {(hasPhoto || hasVideo || hasDoc) && (
                        <span className="inline-flex flex-wrap items-center gap-1 font-mono text-[10px]">
                          {hasPhoto && (
                            <span className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-foreground">
                              <Camera className="h-3 w-3" /> {cp.photo_evidence_policy}
                            </span>
                          )}
                          {hasVideo && (
                            <span className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-foreground">
                              <Video className="h-3 w-3" /> {cp.video_evidence_policy}
                            </span>
                          )}
                          {hasDoc && (
                            <span className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-foreground">
                              <FileText className="h-3 w-3" /> {cp.document_evidence_policy}
                            </span>
                          )}
                        </span>
                      )}
                    </div>

                    {resp?.remarks && (
                      <div className="mt-1.5 flex items-start gap-1.5 rounded-md border border-border/70 bg-background/80 px-2.5 py-1.5 text-xs text-foreground">
                        <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span>{resp.remarks}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right-side Recorded Answer Pill */}
                <div className="flex shrink-0 flex-row items-center gap-2 sm:flex-col sm:items-end">
                  {displayValue !== null ? (
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-bold tabular-nums',
                        state === 'conforming'
                          ? 'border-success/40 bg-success/10 text-success'
                          : 'border-destructive/40 bg-destructive/10 text-destructive'
                      )}
                    >
                      {state === 'conforming' ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" />
                      )}
                      {displayValue}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/50 px-2.5 py-1 font-mono text-[11px] text-muted-foreground">
                      <Circle className="h-2.5 w-2.5" />
                      Pending
                    </span>
                  )}
                  {evCount > 0 && (
                    <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-primary">
                      {evCount} attachment{evCount === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

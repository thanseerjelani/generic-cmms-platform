import { useState } from 'react';
import { CheckCircle2, Layers } from 'lucide-react';

import { cn } from '@/lib/utils';

import type {
  MissingCheckpointItem,
  WorkOrderCheckpointEvidence,
  WorkOrderCheckpointResponse,
} from '../types/execution.types';
import type {
  WorkOrderChecklist,
  WorkOrderCheckpointSnapshot,
} from '../types/workOrder.types';
import { CheckpointResponseControl, type LocalCheckpointDraft } from './CheckpointResponseControl';

interface ChecklistExecutionSectionProps {
  workOrderId: string;
  checklist: WorkOrderChecklist;
  responsesByKey: Map<string, WorkOrderCheckpointResponse>;
  draftsByKey: Map<string, LocalCheckpointDraft>;
  evidenceByKey: Map<string, WorkOrderCheckpointEvidence[]>;
  missingItems: MissingCheckpointItem[];
  isEditable: boolean;
  highlightedCheckpointKey?: string | null;
  onDraftChange: (key: string, patch: Partial<LocalCheckpointDraft>) => void;
}

type CheckpointFilter = 'ALL' | 'PENDING' | 'COMPULSORY' | 'ANSWERED';

function checkpointKey(versionId: string, checkpointId: string): string {
  return `${versionId}::${checkpointId}`;
}

function isRuleAnswered(
  rule: WorkOrderCheckpointSnapshot,
  draft: LocalCheckpointDraft
): boolean {
  if (rule.response_type === 'BOOLEAN') return draft.booleanValue !== null;
  if (rule.response_type === 'NUMERIC') return draft.numericValue.trim() !== '';
  return draft.textValue.trim() !== '';
}

export function ChecklistExecutionSection({
  workOrderId,
  checklist,
  responsesByKey,
  draftsByKey,
  evidenceByKey,
  missingItems,
  isEditable,
  highlightedCheckpointKey = null,
  onDraftChange,
}: ChecklistExecutionSectionProps) {
  const [filter, setFilter] = useState<CheckpointFilter>('ALL');

  const missingKeys = new Set(
    missingItems.map((m) => checkpointKey(m.checklist_template_version_id, m.template_checkpoint_id))
  );

  // Group strictly by checklist_template_version_id using immutable snapshot order
  const groupsMap = new Map<
    string,
    {
      versionId: string;
      code: string;
      name: string;
      versionNumber: number;
      rules: WorkOrderCheckpointSnapshot[];
    }
  >();

  for (const src of [...checklist.checklist_sources_snapshot].sort(
    (a, b) => a.display_order - b.display_order
  )) {
    groupsMap.set(src.checklist_template_version_id, {
      versionId: src.checklist_template_version_id,
      code: src.checklist_template_code,
      name: src.checklist_template_name,
      versionNumber: src.checklist_version_number,
      rules: [],
    });
  }

  for (const rule of [...checklist.checkpoint_rules_snapshot].sort(
    (a, b) => a.display_order - b.display_order
  )) {
    const ruleVerId = rule.checklist_template_version_id ?? checklist.checklist_template_version_id;
    const existing = groupsMap.get(ruleVerId);
    if (existing) {
      existing.rules.push(rule);
    } else {
      groupsMap.set(ruleVerId, {
        versionId: ruleVerId,
        code: rule.checklist_template_code || checklist.template_code_snapshot,
        name: rule.checklist_template_name || checklist.template_name_snapshot,
        versionNumber: rule.checklist_version_number ?? checklist.version_number_snapshot,
        rules: [rule],
      });
    }
  }

  const groups = Array.from(groupsMap.values()).filter((g) => g.rules.length > 0);

  const resolveDraft = (
    key: string,
    persisted: WorkOrderCheckpointResponse | undefined
  ): LocalCheckpointDraft =>
    draftsByKey.get(key) ?? {
      booleanValue: persisted?.boolean_value ?? null,
      numericValue:
        persisted?.numeric_value !== null && persisted?.numeric_value !== undefined
          ? String(persisted.numeric_value)
          : '',
      textValue: persisted?.text_value ?? '',
      remarks: persisted?.remarks ?? '',
      dirty: false,
    };

  let totalRules = 0;
  let pendingCount = 0;
  let compulsoryCount = 0;
  let answeredCount = 0;

  for (const grp of groups) {
    for (const rule of grp.rules) {
      totalRules += 1;
      const ruleVerId = rule.checklist_template_version_id ?? checklist.checklist_template_version_id;
      const key = checkpointKey(ruleVerId, rule.template_checkpoint_id);
      const answered = isRuleAnswered(rule, resolveDraft(key, responsesByKey.get(key)));
      if (answered) answeredCount += 1;
      else pendingCount += 1;
      if (rule.is_required) compulsoryCount += 1;
    }
  }

  const filterButtons: Array<{ id: CheckpointFilter; label: string; count: number }> = [
    { id: 'ALL', label: 'All Checkpoints', count: totalRules },
    { id: 'PENDING', label: 'Pending', count: pendingCount },
    { id: 'COMPULSORY', label: 'Compulsory', count: compulsoryCount },
    { id: 'ANSWERED', label: 'Answered', count: answeredCount },
  ];

  let runningIndex = 0;

  return (
    <div className="space-y-5">
      {/* Checkpoint Filter Strip */}
      {totalRules > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-2.5 shadow-card">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter checkpoints">
            {filterButtons.map((btn) => {
              const active = filter === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setFilter(btn.id)}
                  className={cn(
                    'inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-all',
                    active
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <span>{btn.label}</span>
                  <span
                    className={cn(
                      'rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums',
                      active ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-muted text-foreground'
                    )}
                  >
                    {btn.count}
                  </span>
                </button>
              );
            })}
          </div>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {answeredCount}/{totalRules} answered
          </span>
        </div>
      )}

      {groups.map((grp) => {
        const groupAnswered = grp.rules.filter((rule) => {
          const ruleVerId =
            rule.checklist_template_version_id ?? checklist.checklist_template_version_id;
          const key = checkpointKey(ruleVerId, rule.template_checkpoint_id);
          return isRuleAnswered(rule, resolveDraft(key, responsesByKey.get(key)));
        }).length;

        const visibleRules = grp.rules.map((rule) => {
          runningIndex += 1;
          return { rule, stepIndex: runningIndex };
        }).filter(({ rule }) => {
          const ruleVerId =
            rule.checklist_template_version_id ?? checklist.checklist_template_version_id;
          const key = checkpointKey(ruleVerId, rule.template_checkpoint_id);
          const answered = isRuleAnswered(rule, resolveDraft(key, responsesByKey.get(key)));
          if (filter === 'PENDING') return !answered;
          if (filter === 'COMPULSORY') return rule.is_required;
          if (filter === 'ANSWERED') return answered;
          return true;
        });

        const groupComplete = groupAnswered === grp.rules.length;

        return (
          <section key={grp.versionId} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Layers className="h-4 w-4 text-primary" />
                <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-primary">
                  {grp.code}
                </span>
                <h3 className="font-display text-sm font-bold text-foreground">{grp.name}</h3>
                <span className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  v{grp.versionNumber}
                </span>
              </div>
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums',
                  groupComplete
                    ? 'border-success/35 bg-success/10 text-success'
                    : 'border-border bg-card text-muted-foreground'
                )}
              >
                {groupComplete && <CheckCircle2 className="h-3 w-3" />}
                {groupAnswered}/{grp.rules.length} checkpoint{grp.rules.length === 1 ? '' : 's'}
              </span>
            </div>

            {visibleRules.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-card p-5 text-center text-xs text-muted-foreground">
                No checkpoints in this checklist match the current filter.
              </div>
            ) : (
              <div className="space-y-3">
                {visibleRules.map(({ rule, stepIndex }) => {
                  const ruleVerId =
                    rule.checklist_template_version_id ?? checklist.checklist_template_version_id;
                  const key = checkpointKey(ruleVerId, rule.template_checkpoint_id);
                  const persisted = responsesByKey.get(key);
                  const draft = resolveDraft(key, persisted);
                  const evList = evidenceByKey.get(key) ?? [];

                  return (
                    <CheckpointResponseControl
                      key={key}
                      workOrderId={workOrderId}
                      checklistTemplateVersionId={ruleVerId}
                      rule={rule}
                      persisted={persisted}
                      draft={draft}
                      evidence={evList}
                      isEditable={isEditable}
                      hasMissingError={missingKeys.has(key)}
                      isHighlighted={highlightedCheckpointKey === key}
                      stepIndex={stepIndex}
                      onChange={(patch) => onDraftChange(key, patch)}
                    />
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

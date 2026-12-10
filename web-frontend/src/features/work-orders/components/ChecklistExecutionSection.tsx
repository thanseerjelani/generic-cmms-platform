import { Layers } from 'lucide-react';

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
  onDraftChange: (key: string, patch: Partial<LocalCheckpointDraft>) => void;
}

function checkpointKey(versionId: string, checkpointId: string): string {
  return `${versionId}::${checkpointId}`;
}

export function ChecklistExecutionSection({
  workOrderId,
  checklist,
  responsesByKey,
  draftsByKey,
  evidenceByKey,
  missingItems,
  isEditable,
  onDraftChange,
}: ChecklistExecutionSectionProps) {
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

  return (
    <div className="space-y-5">
      {groups.map((grp) => (
        <section key={grp.versionId} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              <span className="font-mono text-xs font-bold text-primary">{grp.code}</span>
              <h3 className="font-display text-sm font-semibold text-foreground">{grp.name}</h3>
              <span className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                v{grp.versionNumber}
              </span>
            </div>
            <span className="font-mono text-[11px] text-muted-foreground">
              {grp.rules.length} checkpoint(s)
            </span>
          </div>

          <div className="space-y-3">
            {grp.rules.map((rule) => {
              const ruleVerId =
                rule.checklist_template_version_id ?? checklist.checklist_template_version_id;
              const key = checkpointKey(ruleVerId, rule.template_checkpoint_id);
              const persisted = responsesByKey.get(key);
              const draft = draftsByKey.get(key) ?? {
                booleanValue: persisted?.boolean_value ?? null,
                numericValue:
                  persisted?.numeric_value !== null && persisted?.numeric_value !== undefined
                    ? String(persisted.numeric_value)
                    : '',
                textValue: persisted?.text_value ?? '',
                remarks: persisted?.remarks ?? '',
                dirty: false,
              };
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
                  onChange={(patch) => onDraftChange(key, patch)}
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

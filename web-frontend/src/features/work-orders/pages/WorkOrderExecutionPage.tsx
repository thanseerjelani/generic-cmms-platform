import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Play,
  RotateCcw,
  Save,
  Send,
} from 'lucide-react';
import { Link, useBeforeUnload, useParams } from 'react-router-dom';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useAuthStore } from '@/store/auth.store';
import { ChecklistExecutionSection } from '../components/ChecklistExecutionSection';
import type { LocalCheckpointDraft } from '../components/CheckpointResponseControl';
import { ExecutionProgressSummary } from '../components/ExecutionProgressSummary';
import { WorkOrderLifecycleTimeline } from '../components/WorkOrderLifecycleTimeline';
import { WorkOrderStatusBadge } from '../components/WorkOrderStatusBadge';
import {
  useSaveExecutionResponsesMutation,
  useSubmitExecutionMutation,
  useWorkOrderActionMutation,
} from '../hooks/useWorkOrderMutations';
import { useWorkOrderExecutionQuery } from '../hooks/useWorkOrderQueries';
import type {
  CheckpointResponseItemInput,
  MissingCheckpointItem,
  WorkOrderCheckpointEvidence,
  WorkOrderCheckpointResponse,
} from '../types/execution.types';
import {
  formatDateTime,
  formatOverdueBannerMessage,
  getPriorityBadgeClass,
  isWorkOrderOverdue,
} from '../utils/workOrderStatus';

function checkpointKey(versionId: string, checkpointId: string): string {
  return `${versionId}::${checkpointId}`;
}

export function WorkOrderExecutionPage() {
  const { workOrderId } = useParams<{ workOrderId: string }>();
  const { user, hasPermission } = useAuthStore();

  const canRead = hasPermission('work_orders.read');
  const canStart = hasPermission('work_orders.start');
  const canComplete = hasPermission('work_orders.complete');

  const execQuery = useWorkOrderExecutionQuery(workOrderId, canRead);
  const saveMutation = useSaveExecutionResponsesMutation(workOrderId ?? '');
  const submitMutation = useSubmitExecutionMutation(workOrderId ?? '');
  const actionMutation = useWorkOrderActionMutation();

  const [draftsByKey, setDraftsByKey] = useState<Map<string, LocalCheckpointDraft>>(new Map());
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [conflictBanner, setConflictBanner] = useState<string | null>(null);
  const [submitMissing, setSubmitMissing] = useState<MissingCheckpointItem[]>([]);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [completionNotes, setCompletionNotes] = useState('');

  const data = execQuery.data;
  const wo = data?.work_order;
  const checklist = wo?.checklist ?? null;
  const isInProgress = wo?.status === 'IN_PROGRESS';
  const isEditable = Boolean(isInProgress && canComplete);

  const responsesByKey = useMemo(() => {
    const map = new Map<string, WorkOrderCheckpointResponse>();
    for (const r of data?.responses ?? []) {
      map.set(checkpointKey(r.checklist_template_version_id, r.template_checkpoint_id), r);
    }
    return map;
  }, [data?.responses]);

  const evidenceByKey = useMemo(() => {
    const map = new Map<string, WorkOrderCheckpointEvidence[]>();
    for (const ev of data?.evidence ?? []) {
      const k = checkpointKey(ev.checklist_template_version_id, ev.template_checkpoint_id);
      const list = map.get(k) ?? [];
      list.push(ev);
      map.set(k, list);
    }
    return map;
  }, [data?.evidence]);

  const hasDirtyChanges = useMemo(
    () => Array.from(draftsByKey.values()).some((d) => d.dirty),
    [draftsByKey]
  );

  useBeforeUnload(
    useCallback(
      (event) => {
        if (hasDirtyChanges && isEditable) {
          event.preventDefault();
        }
      },
      [hasDirtyChanges, isEditable]
    )
  );

  // Clear stale local drafts only when switching workOrderId
  useEffect(() => {
    setDraftsByKey(new Map());
    setFeedbackMsg(null);
    setErrorMsg(null);
    setConflictBanner(null);
    setSubmitMissing([]);
  }, [workOrderId]);

  const handleDraftChange = (key: string, patch: Partial<LocalCheckpointDraft>) => {
    setFeedbackMsg(null);
    setConflictBanner(null);
    setDraftsByKey((prev) => {
      const next = new Map(prev);
      const persisted = responsesByKey.get(key);
      const current = next.get(key) ?? {
        booleanValue: persisted?.boolean_value ?? null,
        numericValue:
          persisted?.numeric_value !== null && persisted?.numeric_value !== undefined
            ? String(persisted.numeric_value)
            : '',
        textValue: persisted?.text_value ?? '',
        remarks: persisted?.remarks ?? '',
        dirty: false,
      };
      next.set(key, { ...current, ...patch, dirty: true });
      return next;
    });
  };

  const buildDirtyPayload = (): CheckpointResponseItemInput[] => {
    if (!checklist) return [];
    const ruleByKey = new Map(
      checklist.checkpoint_rules_snapshot.map((r) => [
        checkpointKey(
          r.checklist_template_version_id ?? checklist.checklist_template_version_id,
          r.template_checkpoint_id
        ),
        r,
      ])
    );

    const payload: CheckpointResponseItemInput[] = [];
    for (const [key, draft] of draftsByKey.entries()) {
      if (!draft.dirty) continue;
      const rule = ruleByKey.get(key);
      if (!rule) continue;
      const persisted = responsesByKey.get(key);
      const item: CheckpointResponseItemInput = {
        checklist_template_version_id:
          rule.checklist_template_version_id ?? checklist.checklist_template_version_id,
        template_checkpoint_id: rule.template_checkpoint_id,
        remarks: draft.remarks.trim() || null,
        expected_version: persisted?.version ?? null,
      };
      if (rule.response_type === 'BOOLEAN') {
        item.boolean_value = draft.booleanValue;
      } else if (rule.response_type === 'NUMERIC') {
        const trimmed = draft.numericValue.trim();
        item.numeric_value = trimmed === '' ? null : trimmed;
      } else if (rule.response_type === 'TEXT') {
        const trimmed = draft.textValue.trim();
        item.text_value = trimmed === '' ? null : trimmed;
      }
      payload.push(item);
    }
    return payload;
  };

  const handleSaveDraft = async (silentIfClean = false): Promise<boolean> => {
    setErrorMsg(null);
    setConflictBanner(null);
    const items = buildDirtyPayload();
    if (items.length === 0) {
      if (!silentIfClean) {
        setFeedbackMsg('All checkpoint responses are already saved.');
      }
      return true;
    }

    try {
      await saveMutation.mutateAsync({ responses: items });
      setDraftsByKey((prev) => {
        const next = new Map(prev);
        for (const [k, v] of next.entries()) {
          if (v.dirty) {
            next.set(k, { ...v, dirty: false });
          }
        }
        return next;
      });
      if (!silentIfClean) {
        setFeedbackMsg('Draft checkpoint responses saved.');
      }
      return true;
    } catch (err: unknown) {
      const resp = (
        err as { response?: { status?: number; data?: { message?: string } } }
      )?.response;
      if (resp?.status === 409) {
        setConflictBanner(
          'Version conflict detected: another user updated one or more checkpoints. Your local unsaved answers are preserved below — review and save again after refreshing.'
        );
        void execQuery.refetch();
      } else {
        setErrorMsg(resp?.data?.message || 'Unable to save draft responses.');
      }
      return false;
    }
  };

  const handleConfirmSubmit = async () => {
    if (!wo) return;
    setErrorMsg(null);
    setSubmitMissing([]);

    if (hasDirtyChanges) {
      const saved = await handleSaveDraft(true);
      if (!saved) {
        setConfirmSubmitOpen(false);
        return;
      }
    }

    try {
      await submitMutation.mutateAsync(completionNotes.trim() || undefined);
      setConfirmSubmitOpen(false);
      setFeedbackMsg('Checklist execution submitted and Work Order marked COMPLETED.');
    } catch (err: unknown) {
      setConfirmSubmitOpen(false);
      const resp = (
        err as {
          response?: {
            data?: {
              message?: string;
              detail?: { missing_items?: MissingCheckpointItem[] };
            };
          };
        }
      )?.response;
      const missing = resp?.data?.detail?.missing_items ?? [];
      if (missing.length > 0) {
        setSubmitMissing(missing);
      }
      setErrorMsg(
        resp?.data?.message ||
          'Submission blocked: compulsory checkpoint responses or required evidence are missing.'
      );
    }
  };

  const handleJumpToCheckpoint = (versionId: string, checkpointId: string) => {
    const el = document.getElementById(`cp-${versionId}-${checkpointId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  if (execQuery.isLoading) {
    return (
      <div className="rounded-lg border border-border bg-card p-8 text-center text-xs text-muted-foreground shadow-card">
        Loading Work Order execution workspace...
      </div>
    );
  }

  if (execQuery.isError || !data || !wo) {
    const errStatus = (execQuery.error as { response?: { status?: number } } | null)?.response
      ?.status;
    return (
      <div className="space-y-4">
        <Link to="/">
          <Button type="button" variant="outline" size="sm">
            <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
            Back to Dashboard
          </Button>
        </Link>
        <Alert type="error">
          {errStatus === 404
            ? 'Work Order not found or outside your assignment/organization scope.'
            : errStatus === 403
              ? 'Access denied: you do not have permission to execute this Work Order.'
              : 'Unable to load Work Order execution details.'}
        </Alert>
      </div>
    );
  }

  const effectiveMissing = submitMissing.length > 0 ? submitMissing : data.completeness.missing_items;

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/">
            <Button type="button" variant="outline" size="sm">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              Technician Dashboard
            </Button>
          </Link>
          <Link to={`/work-orders/${wo.id}`}>
            <Button type="button" variant="ghost" size="sm">
              Work Order Details
            </Button>
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(wo.status === 'OPEN' || wo.status === 'ASSIGNED') &&
            wo.requires_approval &&
            !wo.approved_at && (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1 text-xs font-medium text-warning">
                Approval Needed
              </span>
            )}
          {(wo.status === 'OPEN' || wo.status === 'ASSIGNED') &&
            canStart &&
            (!wo.requires_approval || wo.approved_at) && (
              <Button
                type="button"
                size="sm"
                variant="primary"
                isLoading={actionMutation.isPending}
                onClick={async () => {
                  setErrorMsg(null);
                  try {
                    await actionMutation.mutateAsync({ workOrderId: wo.id, action: 'start' });
                    setFeedbackMsg('Work Order started.');
                  } catch (err: unknown) {
                    setErrorMsg(
                      (err as { response?: { data?: { message?: string } } })?.response?.data
                        ?.message || 'Unable to start Work Order.'
                    );
                  }
                }}
              >
                <Play className="mr-1.5 h-3.5 w-3.5" />
                Start Work
              </Button>
            )}

          {wo.status === 'ON_HOLD' && canStart && (
            <Button
              type="button"
              size="sm"
              variant="primary"
              isLoading={actionMutation.isPending}
              onClick={async () => {
                setErrorMsg(null);
                try {
                  await actionMutation.mutateAsync({ workOrderId: wo.id, action: 'resume' });
                  setFeedbackMsg('Work Order resumed.');
                } catch (err: unknown) {
                  setErrorMsg(
                    (err as { response?: { data?: { message?: string } } })?.response?.data
                      ?.message || 'Unable to resume Work Order.'
                  );
                }
              }}
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              Resume Work
            </Button>
          )}

          {isEditable && (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                isLoading={saveMutation.isPending}
                onClick={() => void handleSaveDraft(false)}
              >
                <Save className="mr-1.5 h-3.5 w-3.5" />
                Save Draft{hasDirtyChanges ? ' *' : ''}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="primary"
                isLoading={submitMutation.isPending}
                onClick={() => setConfirmSubmitOpen(true)}
              >
                <Send className="mr-1.5 h-3.5 w-3.5" />
                Submit &amp; Complete
              </Button>
            </>
          )}
        </div>
      </div>

      {feedbackMsg && <Alert type="success">{feedbackMsg}</Alert>}
      {conflictBanner && <Alert type="warning">{conflictBanner}</Alert>}
      {errorMsg && <Alert type="error">{errorMsg}</Alert>}

      {/* Machine & Work Order Context Header */}
      <section className="rounded-lg border border-border bg-card p-5 shadow-card space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-primary">
                {wo.work_order_number}
              </span>
              <WorkOrderStatusBadge status={wo.status} />
              {isWorkOrderOverdue(wo.due_at, wo.status) && (
                <span className="inline-flex items-center gap-1 rounded border border-destructive/30 bg-destructive/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-destructive">
                  <AlertTriangle className="h-3 w-3" />
                  OVERDUE
                </span>
              )}
              <span
                className={`inline-flex rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${getPriorityBadgeClass(
                  wo.priority
                )}`}
              >
                {wo.priority}
              </span>
              <span className="rounded border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-foreground">
                {wo.source_type} · {wo.work_type}
              </span>
            </div>
            <h1 className="font-display text-lg font-semibold tracking-tight text-foreground">
              {wo.title}
            </h1>
          </div>
          <div className="text-right font-mono text-[11px] text-muted-foreground space-y-0.5">
            <div>Due: {formatDateTime(wo.due_at)}</div>
            <div>Scheduled: {formatDateTime(wo.scheduled_start_at)}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-3">
          <div className="rounded-md border border-border bg-muted/30 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Machine / Asset
            </div>
            <div className="mt-1 font-semibold text-foreground">
              {wo.asset_name || wo.asset_id}
            </div>
            {wo.asset_code && (
              <div className="font-mono text-[11px] text-muted-foreground">{wo.asset_code}</div>
            )}
          </div>

          <div className="rounded-md border border-border bg-muted/30 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Assigned To
            </div>
            <div className="mt-1 font-semibold text-foreground">
              {wo.assignee_name || user?.full_name || 'Assigned'}
            </div>
            {wo.active_assignment && (
              <div className="font-mono text-[11px] text-muted-foreground">
                {wo.active_assignment.assignee_type}
              </div>
            )}
          </div>

          <div className="rounded-md border border-border bg-muted/30 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Verification Policy
            </div>
            <div className="mt-1 font-mono font-semibold text-foreground">
              {wo.requires_verification ? 'REQUIRED (Supervisor)' : 'NOT REQUIRED'}
            </div>
          </div>
        </div>

        {isWorkOrderOverdue(wo.due_at, wo.status) && wo.due_at && (
          <Alert type="error">{formatOverdueBannerMessage(wo.due_at)}</Alert>
        )}

        {!isInProgress && (
          <Alert
            type={
              wo.status === 'COMPLETED' || wo.status === 'VERIFIED' || wo.status === 'CLOSED'
                ? 'success'
                : (wo.status === 'OPEN' || wo.status === 'ASSIGNED') &&
                    wo.requires_approval &&
                    !wo.approved_at
                  ? 'warning'
                  : 'info'
            }
          >
            {wo.status === 'OPEN' || wo.status === 'ASSIGNED'
              ? wo.requires_approval && !wo.approved_at
                ? 'Approval needed: a Manager or Supervisor must approve this Work Order before execution can start.'
                : 'Read-only preview: click Start Work to begin entering checkpoint responses and uploading evidence.'
              : wo.status === 'ON_HOLD'
                ? 'Work Order is ON HOLD. Resume Work to continue checkpoint execution.'
                : `Work Order is ${wo.status}. Execution responses and evidence are locked read-only.`}
          </Alert>
        )}
      </section>

      {/* Backend-Driven Completeness Summary */}
      <ExecutionProgressSummary
        completeness={data.completeness}
        onJumpToCheckpoint={handleJumpToCheckpoint}
      />

      {/* Multi-Checklist Grouped Execution */}
      {checklist ? (
        <ChecklistExecutionSection
          workOrderId={wo.id}
          checklist={checklist}
          responsesByKey={responsesByKey}
          draftsByKey={draftsByKey}
          evidenceByKey={evidenceByKey}
          missingItems={effectiveMissing}
          isEditable={isEditable}
          onDraftChange={handleDraftChange}
        />
      ) : (
        <section className="rounded-lg border border-border bg-card p-6 text-center shadow-card">
          <ClipboardCheck className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
          <div className="text-sm font-medium text-foreground">
            Manual Work Order (No Checklist Attached)
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Use the Work Order details page to complete this Work Order.
          </p>
        </section>
      )}

      {/* Lifecycle History */}
      <WorkOrderLifecycleTimeline history={wo.status_history} />

      {/* Submit Confirmation Dialog */}
      <ConfirmDialog
        isOpen={confirmSubmitOpen}
        onClose={() => setConfirmSubmitOpen(false)}
        title="Submit Checklist & Complete Work Order"
        description={`Are you sure you want to submit ${wo.work_order_number}? Once completed, checkpoint responses and evidence become read-only.`}
        variant="primary"
        confirmText="Submit & Complete"
        isLoading={submitMutation.isPending || saveMutation.isPending}
        onConfirm={handleConfirmSubmit}
      >
        <div className="mt-3 space-y-1.5">
          <label className="block text-xs font-medium text-foreground">
            Completion Notes (Optional)
          </label>
          <textarea
            rows={2}
            value={completionNotes}
            onChange={(e) => setCompletionNotes(e.target.value)}
            placeholder="Summarize maintenance observations..."
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          />
          {!data.completeness.ready_for_submission && (
            <div className="flex items-center gap-1.5 text-[11px] text-warning">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              Backend validation will verify all compulsory checkpoints and evidence before completing.
            </div>
          )}
        </div>
      </ConfirmDialog>
    </div>
  );
}

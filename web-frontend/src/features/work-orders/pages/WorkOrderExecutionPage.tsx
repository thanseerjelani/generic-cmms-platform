import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Play,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  User,
  Wrench,
} from 'lucide-react';
import { Link, useBeforeUnload, useLocation, useParams } from 'react-router-dom';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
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
  formatSourceLabel,
  formatWorkOrderDueLabel,
  getPriorityBadgeClass,
  isWorkOrderOverdue,
} from '../utils/workOrderStatus';

function checkpointKey(versionId: string, checkpointId: string): string {
  return `${versionId}::${checkpointId}`;
}

export function WorkOrderExecutionPage() {
  const { workOrderId } = useParams<{ workOrderId: string }>();
  const location = useLocation();
  const fromWorkOrdersSearch = (
    location.state as { fromWorkOrdersSearch?: string } | null
  )?.fromWorkOrdersSearch;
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
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);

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
    setHighlightedKey(null);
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

  const formatMissingMessage = (missing: MissingCheckpointItem[]): string => {
    const counts = {
      response: 0,
      photo: 0,
      video: 0,
      document: 0,
    };
    const codes = new Set<string>();
    for (const item of missing) {
      if (item.checkpoint_code) codes.add(item.checkpoint_code);
      if (item.reason === 'MISSING_REQUIRED_RESPONSE') counts.response += 1;
      else if (item.reason === 'MISSING_REQUIRED_PHOTO') counts.photo += 1;
      else if (item.reason === 'MISSING_REQUIRED_VIDEO') counts.video += 1;
      else if (item.reason === 'MISSING_REQUIRED_DOCUMENT') counts.document += 1;
    }
    const parts: string[] = [];
    if (counts.response > 0) parts.push(`${counts.response} required response`);
    if (counts.photo > 0) parts.push(`${counts.photo} required photo`);
    if (counts.video > 0) parts.push(`${counts.video} required video`);
    if (counts.document > 0) parts.push(`${counts.document} required document`);
    const codeLabel = codes.size > 0 ? ` (${Array.from(codes).slice(0, 3).join(', ')})` : '';
    return `Cannot submit Work Order: missing ${parts.join(', ')}${codeLabel}.`;
  };

  const handleRequestSubmit = () => {
    if (!data) return;
    setErrorMsg(null);

    const rules = data.work_order.checklist?.checkpoint_rules_snapshot ?? [];
    const liveMissing: MissingCheckpointItem[] = [];

    for (const rule of rules) {
      const versionId =
        rule.checklist_template_version_id || checklist?.checklist_template_version_id || '';
      const key = checkpointKey(versionId, rule.template_checkpoint_id);
      const draft = draftsByKey.get(key);
      const saved = responsesByKey.get(key);

      const answered = draft
        ? rule.response_type === 'BOOLEAN'
          ? draft.booleanValue !== null
          : rule.response_type === 'NUMERIC'
            ? draft.numericValue.trim() !== '' && !Number.isNaN(Number(draft.numericValue))
            : draft.textValue.trim() !== ''
        : Boolean(
            saved &&
              (saved.boolean_value !== null ||
                saved.numeric_value !== null ||
                (saved.text_value && saved.text_value.trim() !== ''))
          );

      if (rule.is_required && !answered) {
        liveMissing.push({
          checklist_template_version_id: versionId,
          template_checkpoint_id: rule.template_checkpoint_id,
          checkpoint_code: rule.checkpoint_code,
          reason: 'MISSING_REQUIRED_RESPONSE',
        });
      }

      const evList = evidenceByKey.get(key) ?? [];
      if (
        rule.photo_evidence_policy === 'REQUIRED' &&
        !evList.some((ev) => ev.evidence_type === 'PHOTO')
      ) {
        liveMissing.push({
          checklist_template_version_id: versionId,
          template_checkpoint_id: rule.template_checkpoint_id,
          checkpoint_code: rule.checkpoint_code,
          reason: 'MISSING_REQUIRED_PHOTO',
        });
      }
      if (
        rule.video_evidence_policy === 'REQUIRED' &&
        !evList.some((ev) => ev.evidence_type === 'VIDEO')
      ) {
        liveMissing.push({
          checklist_template_version_id: versionId,
          template_checkpoint_id: rule.template_checkpoint_id,
          checkpoint_code: rule.checkpoint_code,
          reason: 'MISSING_REQUIRED_VIDEO',
        });
      }
      if (
        rule.document_evidence_policy === 'REQUIRED' &&
        !evList.some((ev) => ev.evidence_type === 'DOCUMENT')
      ) {
        liveMissing.push({
          checklist_template_version_id: versionId,
          template_checkpoint_id: rule.template_checkpoint_id,
          checkpoint_code: rule.checkpoint_code,
          reason: 'MISSING_REQUIRED_DOCUMENT',
        });
      }
    }

    if (liveMissing.length > 0) {
      const msg = formatMissingMessage(liveMissing);
      setSubmitMissing(liveMissing);
      setErrorMsg(msg);
      toast.error(msg);
      handleJumpToCheckpoint(
        liveMissing[0].checklist_template_version_id,
        liveMissing[0].template_checkpoint_id
      );
      return;
    }

    setConfirmSubmitOpen(true);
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
        handleJumpToCheckpoint(
          missing[0].checklist_template_version_id,
          missing[0].template_checkpoint_id
        );
      }
      const msg =
        resp?.data?.message ||
        'Submission blocked: compulsory checkpoint responses or required evidence are missing.';
      setErrorMsg(msg);
      toast.error(msg);
    }
  };

  const handleJumpToCheckpoint = (versionId: string, checkpointId: string) => {
    const key = checkpointKey(versionId, checkpointId);
    setHighlightedKey(key);
    const el = document.getElementById(`cp-${versionId}-${checkpointId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    window.setTimeout(() => {
      setHighlightedKey((current) => (current === key ? null : current));
    }, 2200);
  };

  if (execQuery.isLoading) {
    return (
      <div className="rounded-xl border border-border bg-card p-10 text-center text-sm text-muted-foreground shadow-card">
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

  const effectiveMissing =
    submitMissing.length > 0 ? submitMissing : data.completeness.missing_items;
  const overdue = isWorkOrderOverdue(wo.due_at, wo.status);
  const canStartNow =
    (wo.status === 'OPEN' || wo.status === 'ASSIGNED') &&
    canStart &&
    (!wo.requires_approval || Boolean(wo.approved_at));
  const needsApproval =
    (wo.status === 'OPEN' || wo.status === 'ASSIGNED') &&
    wo.requires_approval &&
    !wo.approved_at;

  return (
    <div className={cn('space-y-4', isEditable && 'pb-24')}>
      {/* Top Navigation & Start/Resume Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/">
            <Button type="button" variant="outline" size="sm">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              Technician Dashboard
            </Button>
          </Link>
          <Link
            to={`/work-orders/${wo.id}`}
            state={{ fromWorkOrdersSearch }}
          >
            <Button type="button" variant="ghost" size="sm">
              Work Order Details
            </Button>
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {needsApproval && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-3 py-1 text-xs font-semibold text-warning">
              Approval Needed
            </span>
          )}
          {canStartNow && (
            <Button
              type="button"
              size="md"
              variant="primary"
              isLoading={actionMutation.isPending}
              className="min-h-[42px] gap-1.5 px-5 font-semibold"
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
              <Play className="h-4 w-4" />
              Start Work
            </Button>
          )}

          {wo.status === 'ON_HOLD' && canStart && (
            <Button
              type="button"
              size="md"
              variant="warning"
              isLoading={actionMutation.isPending}
              className="min-h-[42px] gap-1.5 px-5 font-semibold"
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
              <RotateCcw className="h-4 w-4" />
              Resume Work
            </Button>
          )}
        </div>
      </div>

      {feedbackMsg && <Alert type="success">{feedbackMsg}</Alert>}
      {conflictBanner && <Alert type="warning">{conflictBanner}</Alert>}
      {errorMsg && <Alert type="error">{errorMsg}</Alert>}

      {/* Machine-First Execution Context Card */}
      <section className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/80 pb-4">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-primary/10 px-2.5 py-0.5 font-mono text-sm font-bold text-primary">
                {wo.work_order_number}
              </span>
              <WorkOrderStatusBadge status={wo.status} />
              {overdue && (
                <span className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-destructive">
                  <AlertTriangle className="h-3 w-3" />
                  OVERDUE
                </span>
              )}
              <span
                className={cn(
                  'inline-flex rounded border px-2 py-0.5 font-mono text-[10px] font-semibold',
                  getPriorityBadgeClass(wo.priority)
                )}
              >
                {wo.priority}
              </span>
              <span className="rounded border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px] font-medium text-foreground">
                {formatSourceLabel(wo.source_type)} · {wo.work_type}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Wrench className="h-5 w-5 shrink-0 text-primary" />
              <h1 className="font-display text-xl font-bold tracking-tight text-foreground">
                {wo.asset_name || wo.asset_id}
              </h1>
              {wo.asset_code && (
                <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
                  {wo.asset_code}
                </span>
              )}
            </div>
            <p className="text-sm text-muted-foreground">{wo.title}</p>
          </div>

          <div className="rounded-lg border border-border/80 bg-muted/30 px-3.5 py-2.5 text-right font-mono text-[11px] tabular-nums text-muted-foreground space-y-1">
            <div className="flex items-center justify-end gap-1.5">
              <CalendarClock className="h-3.5 w-3.5" />
              Due:{' '}
              <strong className={overdue ? 'text-destructive' : 'text-foreground'}>
                {formatWorkOrderDueLabel(wo.due_at, wo.source_type)}
              </strong>
            </div>
            <div>Scheduled: {formatDateTime(wo.scheduled_start_at)}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          <div className="flex items-center gap-3 rounded-lg border border-border/80 bg-muted/25 p-3">
            <User className="h-4 w-4 shrink-0 text-primary" />
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Assigned To
              </div>
              <div className="mt-0.5 text-sm font-semibold text-foreground">
                {wo.assignee_name || user?.full_name || 'Assigned'}
                {wo.active_assignment && (
                  <span className="ml-2 font-mono text-[11px] font-normal text-muted-foreground">
                    ({wo.active_assignment.assignee_type})
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-lg border border-border/80 bg-muted/25 p-3">
            <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Verification Policy
              </div>
              <div className="mt-0.5 font-mono text-xs font-semibold text-foreground">
                {wo.requires_verification ? 'REQUIRED (Supervisor)' : 'NOT REQUIRED'}
              </div>
            </div>
          </div>
        </div>

        {overdue && wo.due_at && (
          <Alert type="error">{formatOverdueBannerMessage(wo.due_at)}</Alert>
        )}

        {!isInProgress && (
          <Alert
            type={
              wo.status === 'COMPLETED' || wo.status === 'VERIFIED' || wo.status === 'CLOSED'
                ? 'success'
                : needsApproval
                  ? 'warning'
                  : 'info'
            }
          >
            {wo.status === 'OPEN' || wo.status === 'ASSIGNED'
              ? needsApproval
                ? 'Approval needed: a Manager or Supervisor must approve this Work Order before execution can start.'
                : 'Read-only preview: click Start Work above to begin entering checkpoint responses and uploading evidence.'
              : wo.status === 'ON_HOLD'
                ? 'Work Order is ON HOLD. Resume Work above to continue checkpoint execution.'
                : `Work Order is ${wo.status}. Execution responses and evidence are locked read-only.`}
          </Alert>
        )}
      </section>

      {/* Backend-Driven Completeness Summary */}
      <ExecutionProgressSummary
        completeness={data.completeness}
        onJumpToCheckpoint={handleJumpToCheckpoint}
      />

      {/* Multi-Checklist Grouped Highlighted Checkpoints */}
      {checklist ? (
        <ChecklistExecutionSection
          workOrderId={wo.id}
          checklist={checklist}
          responsesByKey={responsesByKey}
          draftsByKey={draftsByKey}
          evidenceByKey={evidenceByKey}
          missingItems={effectiveMissing}
          isEditable={isEditable}
          highlightedCheckpointKey={highlightedKey}
          onDraftChange={handleDraftChange}
        />
      ) : (
        <section className="rounded-xl border border-border bg-card p-8 text-center shadow-card">
          <ClipboardCheck className="mx-auto mb-2 h-7 w-7 text-muted-foreground" />
          <div className="text-sm font-semibold text-foreground">
            Manual Work Order (No Checklist Attached)
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Use the Work Order details page to complete this Work Order.
          </p>
        </section>
      )}

      {/* Lifecycle History */}
      <WorkOrderLifecycleTimeline history={wo.status_history} />

      {/* Sticky Shop-Floor Execution Dock (Save Draft & Submit & Complete) */}
      {isEditable && (
        <div className="sticky bottom-3 z-20 rounded-xl border border-border bg-card/95 p-3.5 shadow-card-elevated backdrop-blur">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5 text-xs">
              {data.completeness.ready_for_submission ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-success">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  All required checkpoints ready — tap Submit &amp; Complete
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <ClipboardCheck className="h-4 w-4 shrink-0 text-primary" />
                  <span className="font-mono tabular-nums">
                    <strong className="text-foreground">
                      {data.completeness.required_answered}/{data.completeness.required_checkpoints}
                    </strong>{' '}
                    required saved
                  </span>
                  {hasDirtyChanges && (
                    <span className="rounded bg-warning/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-warning">
                      Unsaved changes
                    </span>
                  )}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                size="md"
                variant="outline"
                isLoading={saveMutation.isPending}
                onClick={() => void handleSaveDraft(false)}
                className="min-h-[44px] flex-1 gap-1.5 sm:flex-none"
              >
                <Save className="h-4 w-4" />
                Save Draft{hasDirtyChanges ? ' *' : ''}
              </Button>
              <Button
                type="button"
                size="md"
                variant="primary"
                isLoading={submitMutation.isPending}
                onClick={handleRequestSubmit}
                className="min-h-[44px] flex-1 gap-1.5 px-5 font-semibold sm:flex-none"
              >
                <Send className="h-4 w-4" />
                Submit &amp; Complete
              </Button>
            </div>
          </div>
        </div>
      )}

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
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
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

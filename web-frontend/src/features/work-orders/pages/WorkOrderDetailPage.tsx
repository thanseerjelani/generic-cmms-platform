import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  Layers,
  Paperclip,
  User,
  Users,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

import { workOrdersApi } from '../api/workOrders.api';
import { EvidenceAttachmentList } from '../components/EvidenceAttachmentList';
import { EvidencePreviewModal } from '../components/EvidencePreviewModal';
import { WorkOrderActionBar } from '../components/WorkOrderActionBar';
import { WorkOrderChecklistSnapshotPanel } from '../components/WorkOrderChecklistSnapshotPanel';
import { WorkOrderLifecycleStepper } from '../components/WorkOrderLifecycleStepper';
import { WorkOrderLifecycleTimeline } from '../components/WorkOrderLifecycleTimeline';
import { WorkOrderStatusBadge } from '../components/WorkOrderStatusBadge';
import {
  useWorkOrderDetailQuery,
  useWorkOrderExecutionQuery,
} from '../hooks/useWorkOrderQueries';
import type { WorkOrderCheckpointEvidence } from '../types/execution.types';
import { triggerEvidenceDownload } from '../utils/evidenceMedia';
import {
  formatDateTime,
  formatOverdueBannerMessage,
  formatSourceLabel,
  formatWorkOrderDueLabel,
  getPriorityBadgeClass,
  isWorkOrderOverdue,
} from '../utils/workOrderStatus';

export function WorkOrderDetailPage() {
  const { workOrderId } = useParams<{ workOrderId: string }>();
  const location = useLocation();
  const fromWorkOrdersSearch = (
    location.state as { fromWorkOrdersSearch?: string } | null
  )?.fromWorkOrdersSearch;
  const backToWorkOrdersPath = fromWorkOrdersSearch
    ? `/work-orders?${fromWorkOrdersSearch}`
    : '/work-orders';
  const { user } = useAuthStore();
  const permissions = user?.effective_permissions ?? [];

  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [previewEvidenceId, setPreviewEvidenceId] = useState<string | null>(null);
  const [downloadingEvidenceId, setDownloadingEvidenceId] = useState<string | null>(null);

  const detailQuery = useWorkOrderDetailQuery(workOrderId);
  const wo = detailQuery.data;
  const canRead = permissions.includes('work_orders.read');
  const executionQuery = useWorkOrderExecutionQuery(
    workOrderId,
    Boolean(wo?.checklist) && canRead
  );
  const uploadedEvidence = executionQuery.data?.evidence ?? [];
  const recordedResponses = executionQuery.data?.responses ?? [];
  const errorStatus = (detailQuery.error as { response?: { status?: number } } | null)?.response
    ?.status;

  const handleDownloadEvidence = async (ev: WorkOrderCheckpointEvidence) => {
    if (!wo) return;
    setActionErr(null);
    setDownloadingEvidenceId(ev.id);
    try {
      const blob = await workOrdersApi.downloadExecutionEvidence(wo.id, ev.id);
      triggerEvidenceDownload(blob, ev.file_name);
    } catch {
      setActionErr(`Unable to download "${ev.file_name}".`);
    } finally {
      setDownloadingEvidenceId(null);
    }
  };

  if (detailQuery.isLoading) {
    return (
      <div className="rounded-xl border border-border bg-card p-8 text-center text-xs text-muted-foreground shadow-card">
        Loading Work Order details...
      </div>
    );
  }

  if (detailQuery.isError || !wo) {
    return (
      <div className="space-y-3">
        <Link to={backToWorkOrdersPath}>
          <Button type="button" size="sm" variant="outline">
            <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
            Back to Work Orders
          </Button>
        </Link>
        <Alert type="error">
          {errorStatus === 403
            ? 'Access denied: you do not have permission to view this Work Order.'
            : errorStatus === 404
              ? 'Work Order was not found or is outside your organization scope.'
              : 'Unable to load Work Order details.'}
        </Alert>
      </div>
    );
  }

  const overdue = isWorkOrderOverdue(wo.due_at, wo.status);
  const isTeam = wo.active_assignment?.assignee_type === 'TEAM';
  const originSnap = wo.origin?.origin_snapshot ?? {};
  const occCode =
    typeof originSnap.pm_occurrence_code === 'string' ? originSnap.pm_occurrence_code : null;
  const schedCode =
    typeof originSnap.pm_schedule_code === 'string' ? originSnap.pm_schedule_code : null;
  const batchCode =
    typeof originSnap.pm_assignment_batch_code === 'string'
      ? originSnap.pm_assignment_batch_code
      : null;

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <Link to={backToWorkOrdersPath}>
            <Button type="button" size="sm" variant="outline">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              Back to Work Orders
            </Button>
          </Link>
          {wo.checklist && (
            <Link
              to={`/work-orders/${wo.id}/execute`}
              state={{ fromWorkOrdersSearch }}
            >
              <Button type="button" size="sm" variant="primary" className="gap-1.5">
                <ClipboardCheck className="h-3.5 w-3.5" />
                {wo.status === 'IN_PROGRESS' ? 'Execute Checklist' : 'View Execution'}
              </Button>
            </Link>
          )}
        </div>

        <WorkOrderActionBar
          workOrder={wo}
          permissions={permissions}
          onFeedback={(msg) => {
            setActionErr(null);
            setFeedbackMsg(msg);
          }}
          onError={(msg) => {
            setFeedbackMsg(null);
            setActionErr(msg);
          }}
        />
      </div>

      {feedbackMsg && <Alert type="success">{feedbackMsg}</Alert>}
      {actionErr && <Alert type="error">{actionErr}</Alert>}
      {overdue && wo.due_at && (
        <Alert type="error">{formatOverdueBannerMessage(wo.due_at)}</Alert>
      )}

      {/* Overview Hero Card */}
      <section className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card">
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
            <h1 className="font-display text-xl font-bold tracking-tight text-foreground">
              {wo.title}
            </h1>
            {wo.description && (
              <p className="text-sm text-muted-foreground leading-relaxed">{wo.description}</p>
            )}
          </div>

          <div className="rounded-lg border border-border/80 bg-muted/30 px-3.5 py-2.5 text-right font-mono text-[11px] tabular-nums text-muted-foreground space-y-1">
            <div>
              Due:{' '}
              <strong className={overdue ? 'text-destructive' : 'text-foreground'}>
                {formatWorkOrderDueLabel(wo.due_at, wo.source_type)}
              </strong>
            </div>
            <div>Created: {formatDateTime(wo.created_at)}</div>
            {wo.completed_at && (
              <div className="text-success">Completed: {formatDateTime(wo.completed_at)}</div>
            )}
            {wo.verified_at && (
              <div className="text-success">Verified: {formatDateTime(wo.verified_at)}</div>
            )}
            {wo.closed_at && <div>Closed: {formatDateTime(wo.closed_at)}</div>}
            {wo.cancelled_at && (
              <div className="text-destructive">Cancelled: {formatDateTime(wo.cancelled_at)}</div>
            )}
          </div>
        </div>

        {/* Visual Lifecycle Stepper */}
        <WorkOrderLifecycleStepper
          status={wo.status}
          requiresVerification={wo.requires_verification}
        />

        {/* Structured Metadata Grid */}
        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-border/80 bg-muted/25 p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <Wrench className="h-3.5 w-3.5 text-primary" />
              Machine / Asset
            </div>
            <div className="mt-1.5 text-sm font-semibold text-foreground">
              {wo.asset_name || wo.asset_id}
            </div>
            {wo.asset_code && (
              <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                {wo.asset_code}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-border/80 bg-muted/25 p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {isTeam ? (
                <Users className="h-3.5 w-3.5 text-primary" />
              ) : (
                <User className="h-3.5 w-3.5 text-primary" />
              )}
              Assigned To
            </div>
            <div className="mt-1.5 text-sm font-semibold text-foreground">
              {wo.assignee_name || 'Unassigned'}
            </div>
            {wo.active_assignment && (
              <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                {wo.active_assignment.assignee_type} ·{' '}
                {formatDateTime(wo.active_assignment.assigned_at)}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-border/80 bg-muted/25 p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <CalendarClock className="h-3.5 w-3.5 text-primary" />
              Schedule &amp; Policy
            </div>
            <div className="mt-1.5 text-foreground">
              Verification:{' '}
              <span className="font-mono font-semibold">
                {wo.requires_verification ? 'REQUIRED' : 'NOT REQUIRED'}
              </span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
              Approval: {wo.requires_approval ? (wo.approved_at ? 'APPROVED' : 'PENDING') : 'OFF'}
            </div>
          </div>

          <div className="rounded-lg border border-border/80 bg-muted/25 p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <Layers className="h-3.5 w-3.5 text-primary" />
              Work Origin
            </div>
            {wo.origin?.source_type === 'PM_OCCURRENCE' ? (
              <div className="mt-1.5 space-y-0.5 font-mono text-[11px] text-muted-foreground">
                <div className="font-semibold text-foreground">
                  {occCode || wo.pm_occurrence_id || 'PM Occurrence'}
                </div>
                {schedCode && <div>Schedule: {schedCode}</div>}
                {batchCode && <div>Batch: {batchCode}</div>}
                <Link
                  to="/pm/assignments"
                  className="mt-1 inline-flex items-center gap-1 font-sans text-xs font-medium text-primary hover:underline"
                >
                  <CalendarDays className="h-3 w-3" />
                  View in PM Assignments
                </Link>
              </div>
            ) : (
              <div className="mt-1.5 text-sm font-semibold text-foreground">
                {formatSourceLabel(wo.source_type)} · {wo.work_type}
              </div>
            )}
          </div>
        </div>

        {wo.completion_notes && (
          <div className="rounded-lg border border-success/30 bg-success/[0.04] px-4 py-3 text-xs">
            <div className="font-semibold text-success">Completion Notes</div>
            <p className="mt-1 text-foreground">{wo.completion_notes}</p>
          </div>
        )}

        {wo.cancellation_reason && (
          <Alert type="warning">Cancellation Reason: {wo.cancellation_reason}</Alert>
        )}
      </section>

      {/* Uploaded Execution Evidence Gallery (In-App View + Download) */}
      {uploadedEvidence.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Paperclip className="h-4 w-4 text-primary" />
              <h2 className="font-display text-sm font-bold tracking-tight text-foreground">
                Uploaded Execution Evidence
              </h2>
              <span className="rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground tabular-nums">
                {uploadedEvidence.length} file{uploadedEvidence.length === 1 ? '' : 's'}
              </span>
            </div>
            <span className="text-xs text-muted-foreground">
              Click any item to preview inside the app or download the original
            </span>
          </div>
          <div className="p-4">
            <EvidenceAttachmentList
              evidence={uploadedEvidence}
              onView={(ev) => setPreviewEvidenceId(ev.id)}
              onDownload={(ev) => void handleDownloadEvidence(ev)}
              downloadingId={downloadingEvidenceId}
              layout="gallery"
            />
          </div>
        </section>
      )}

      {/* Highlighted Checkpoints & Recorded Answers */}
      <WorkOrderChecklistSnapshotPanel
        checklist={wo.checklist}
        responses={recordedResponses}
        evidence={uploadedEvidence}
      />

      {/* Persisted Core Lifecycle History */}
      <WorkOrderLifecycleTimeline history={wo.status_history} />

      <EvidencePreviewModal
        workOrderId={wo.id}
        items={uploadedEvidence}
        activeEvidenceId={previewEvidenceId}
        onSelectEvidence={setPreviewEvidenceId}
        onClose={() => setPreviewEvidenceId(null)}
      />
    </div>
  );
}

import { AlertTriangle, ArrowLeft, CalendarDays, Layers, Paperclip, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

import { workOrdersApi } from '../api/workOrders.api';
import { EvidenceAttachmentList } from '../components/EvidenceAttachmentList';
import { EvidencePreviewModal } from '../components/EvidencePreviewModal';
import { WorkOrderActionBar } from '../components/WorkOrderActionBar';
import { WorkOrderChecklistSnapshotPanel } from '../components/WorkOrderChecklistSnapshotPanel';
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
  getPriorityBadgeClass,
  isWorkOrderOverdue,
} from '../utils/workOrderStatus';

export function WorkOrderDetailPage() {
  const { workOrderId } = useParams<{ workOrderId: string }>();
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
      <div className="rounded-lg border border-border bg-card p-6 text-xs text-muted-foreground shadow-card">
        Loading Work Order details...
      </div>
    );
  }

  if (detailQuery.isError || !wo) {
    return (
      <div className="space-y-3">
        <Link to="/work-orders">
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/work-orders">
            <Button type="button" size="sm" variant="outline">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              Back to Work Orders
            </Button>
          </Link>
          {wo.checklist && (
            <Link to={`/work-orders/${wo.id}/execute`}>
              <Button type="button" size="sm" variant="primary">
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
      {isWorkOrderOverdue(wo.due_at, wo.status) && wo.due_at && (
        <Alert type="error">{formatOverdueBannerMessage(wo.due_at)}</Alert>
      )}

      {/* Overview Header Card */}
      <section className="rounded-lg border border-border bg-card p-5 shadow-card">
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
                className={cn(
                  'inline-flex rounded border px-2 py-0.5 font-mono text-[10px] font-medium',
                  getPriorityBadgeClass(wo.priority)
                )}
              >
                {wo.priority}
              </span>
              <span className="rounded border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px] text-foreground">
                {formatSourceLabel(wo.source_type)} · {wo.work_type}
              </span>
            </div>
            <h1 className="font-display text-lg font-semibold tracking-tight text-foreground">
              {wo.title}
            </h1>
            {wo.description && <p className="text-xs text-muted-foreground">{wo.description}</p>}
          </div>

          <div className="text-right font-mono text-[11px] text-muted-foreground space-y-0.5">
            <div>Created: {formatDateTime(wo.created_at)}</div>
            <div>Due: {formatDateTime(wo.due_at)}</div>
            {wo.completed_at && <div>Completed: {formatDateTime(wo.completed_at)}</div>}
            {wo.verified_at && <div>Verified: {formatDateTime(wo.verified_at)}</div>}
            {wo.closed_at && <div>Closed: {formatDateTime(wo.closed_at)}</div>}
            {wo.cancelled_at && <div>Cancelled: {formatDateTime(wo.cancelled_at)}</div>}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 text-xs md:grid-cols-3">
          <div className="rounded-md border border-border bg-muted/30 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <Wrench className="h-3.5 w-3.5" />
              Asset
            </div>
            <div className="mt-1 font-medium text-foreground">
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
            <div className="mt-1 font-medium text-foreground">
              {wo.assignee_name || 'Unassigned'}
            </div>
            {wo.active_assignment && (
              <div className="font-mono text-[11px] text-muted-foreground">
                {wo.active_assignment.assignee_type} · Assigned{' '}
                {formatDateTime(wo.active_assignment.assigned_at)}
              </div>
            )}
          </div>

          <div className="rounded-md border border-border bg-muted/30 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <Layers className="h-3.5 w-3.5" />
              Verification & Origin
            </div>
            <div className="mt-1 text-foreground">
              Verification:{' '}
              <span className="font-mono font-medium">
                {wo.requires_verification ? 'REQUIRED' : 'NOT REQUIRED'}
              </span>
            </div>
            {wo.origin?.source_type === 'PM_OCCURRENCE' && (
              <div className="mt-1 space-y-0.5 font-mono text-[11px] text-muted-foreground">
                <div>
                  Occurrence: {occCode || wo.pm_occurrence_id || '—'}
                </div>
                {schedCode && <div>Schedule: {schedCode}</div>}
                {batchCode && <div>Batch: {batchCode}</div>}
                <Link
                  to="/pm/assignments"
                  className="mt-1 inline-flex items-center gap-1 text-primary hover:underline"
                >
                  <CalendarDays className="h-3 w-3" />
                  View in PM Assignments
                </Link>
              </div>
            )}
          </div>
        </div>

        {wo.cancellation_reason && (
          <Alert type="warning" className="mt-4">
            Cancellation Reason: {wo.cancellation_reason}
          </Alert>
        )}
      </section>

      {/* Uploaded Execution Evidence Gallery (In-App View + Download) */}
      {uploadedEvidence.length > 0 && (
        <section className="rounded-lg border border-border bg-card shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <Paperclip className="h-4 w-4 text-primary" />
              <h2 className="font-display text-sm font-semibold text-foreground">
                Uploaded Execution Evidence
              </h2>
              <span className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground tabular-nums">
                {uploadedEvidence.length} file{uploadedEvidence.length === 1 ? '' : 's'}
              </span>
            </div>
            <span className="text-xs text-muted-foreground">
              Click any item to view inside the app or download the original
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

      {/* Checklist & Checkpoint Snapshot (Read-Only) */}
      <WorkOrderChecklistSnapshotPanel checklist={wo.checklist} />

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

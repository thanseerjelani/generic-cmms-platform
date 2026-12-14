/**
 * Drill-down modal: checkpoints & responses for a machine on a given day.
 * Files column opens an Attachments viewer for checkpoint evidence.
 */

import { useQuery } from '@tanstack/react-query';
import { Eye, FileIcon, FileText, Paperclip, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

import { workOrdersApi } from '../api/workOrders.api';
import { workOrdersKeys } from '../api/workOrders.keys';
import { useWorkOrderExecutionQuery } from '../hooks/useWorkOrderQueries';
import type {
  WorkOrderCheckpointEvidence,
  WorkOrderCheckpointResponse,
  WorkOrderExecutionDetail,
  WorkOrderSubmissionSummary,
} from '../types/execution.types';
import type { WorkOrderCheckpointSnapshot } from '../types/workOrder.types';
import {
  formatDaySubmitted,
  isCheckpointResponseMismatch,
  type SubmissionCellStatus,
  type SubmissionMachineRow,
} from '../utils/submissionHistory.utils';

export interface SubmissionDayDetailModalProps {
  open: boolean;
  onClose: () => void;
  machine: SubmissionMachineRow | null;
  dateKey: string | null;
  status: SubmissionCellStatus | null;
  submissions: WorkOrderSubmissionSummary[];
  /** When true, attachments can be viewed but not downloaded. */
  technicianMode?: boolean;
}

function formatType(type: string): string {
  if (type === 'BOOLEAN') return 'Yes/No';
  if (type === 'NUMERIC') return 'Numeric';
  if (type === 'TEXT') return 'Text';
  return type;
}

function formatResponseDisplay(
  rule: WorkOrderCheckpointSnapshot,
  resp: WorkOrderCheckpointResponse | undefined
): { text: string; tone: 'yes' | 'no' | 'neutral' } {
  if (!resp) return { text: '—', tone: 'neutral' };
  const mismatch = isCheckpointResponseMismatch(rule, resp);
  if (rule.response_type === 'BOOLEAN') {
    if (resp.boolean_value === true) return { text: 'yes', tone: mismatch ? 'no' : 'yes' };
    if (resp.boolean_value === false) return { text: 'no', tone: mismatch ? 'no' : 'yes' };
    return { text: '—', tone: 'neutral' };
  }
  if (rule.response_type === 'NUMERIC') {
    return {
      text:
        resp.numeric_value !== null && resp.numeric_value !== undefined
          ? String(resp.numeric_value)
          : '—',
      tone: mismatch ? 'no' : 'neutral',
    };
  }
  return {
    text: resp.text_value?.trim() ? resp.text_value : '—',
    tone: mismatch ? 'no' : 'neutral',
  };
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function evidenceKey(versionId: string, checkpointId: string): string {
  return `${versionId}:${checkpointId}`;
}

interface FlatRow {
  workOrderId: string;
  workOrderNumber: string;
  checklistName: string;
  code: string;
  prompt: string;
  type: string;
  expectedText: string;
  responseText: string;
  responseTone: 'yes' | 'no' | 'neutral';
  operator: string;
  submitted: string;
  evidence: WorkOrderCheckpointEvidence[];
  rowspan?: number;
  showChecklist?: boolean;
}

function inferMimeFromFilename(fileName?: string): string {
  const lower = (fileName ?? '').toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.txt') || lower.endsWith('.csv') || lower.endsWith('.log')) {
    return 'text/plain';
  }
  return '';
}

function resolveEvidenceMime(file: WorkOrderCheckpointEvidence, blob?: Blob): string {
  return (
    file.content_type ||
    (blob?.type && blob.type !== 'application/octet-stream' ? blob.type : '') ||
    inferMimeFromFilename(file.file_name) ||
    'application/octet-stream'
  ).toLowerCase();
}

function EvidenceFilePreviewModal({
  open,
  onClose,
  workOrderId,
  file,
  allowDownload,
}: {
  open: boolean;
  onClose: () => void;
  workOrderId: string;
  file: WorkOrderCheckpointEvidence | null;
  allowDownload: boolean;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [resolvedMime, setResolvedMime] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!open || !file || !workOrderId) {
      setPreviewUrl(null);
      setResolvedMime('');
      setError(null);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    let objectUrl: string | null = null;
    setIsLoading(true);
    setError(null);
    setPreviewUrl(null);
    setResolvedMime('');

    void workOrdersApi
      .downloadExecutionEvidence(workOrderId, file.id)
      .then((blob) => {
        if (controller.signal.aborted) return;
        const mime = resolveEvidenceMime(file, blob);
        const typedBlob = blob.type === mime ? blob : new Blob([blob], { type: mime });
        objectUrl = URL.createObjectURL(typedBlob);
        setResolvedMime(mime);
        setPreviewUrl(objectUrl);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setError('Unable to load file preview.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [open, file, workOrderId]);

  const mime = (resolvedMime || (file ? resolveEvidenceMime(file) : '')).toLowerCase();
  const isImage = mime.startsWith('image/');
  const isVideo = mime.startsWith('video/');
  const isInlineFrame = mime.includes('pdf') || mime.startsWith('text/');

  const handleDownload = async () => {
    if (!file || !workOrderId) return;
    setDownloading(true);
    setError(null);
    try {
      const blob = await workOrdersApi.downloadExecutionEvidence(workOrderId, file.id);
      const mimeType = resolveEvidenceMime(file, blob);
      const typedBlob = new Blob([blob], { type: mimeType });
      const url = URL.createObjectURL(typedBlob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = file.file_name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError('Unable to download file.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Modal
      isOpen={open && Boolean(file)}
      onClose={onClose}
      className="max-w-4xl flex flex-col max-h-[90vh] p-0 overflow-hidden"
      data-testid="evidence-file-preview-modal"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-4">
        <div className="min-w-0 pr-4">
          <h3 className="truncate text-sm font-semibold text-foreground">{file?.file_name}</h3>
          {file && (
            <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
              {file.evidence_type} · {formatFileSize(file.file_size_bytes)}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close file preview"
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex min-h-[380px] flex-1 items-center justify-center overflow-auto px-5 py-4">
        {isLoading ? (
          <p className="animate-pulse font-mono text-xs text-muted-foreground">
            Loading file preview...
          </p>
        ) : error && !previewUrl ? (
          <Alert type="error" title="Preview Error">
            {error}
          </Alert>
        ) : previewUrl ? (
          isImage ? (
            <img
              src={previewUrl}
              alt={file?.file_name}
              className="max-h-[68vh] max-w-full rounded border border-border object-contain"
            />
          ) : isVideo ? (
            <video
              src={previewUrl}
              controls
              className="max-h-[68vh] max-w-full rounded border border-border"
            >
              <track kind="captions" />
            </video>
          ) : isInlineFrame ? (
            <iframe
              src={previewUrl}
              title={file?.file_name}
              className="h-[68vh] w-full rounded border border-border bg-white"
            />
          ) : (
            <div className="space-y-3 py-8 text-center">
              <FileText className="mx-auto h-10 w-10 text-muted-foreground/60" />
              <p className="text-sm font-medium text-foreground">
                Inline preview is not available for this file type.
              </p>
              {allowDownload && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  isLoading={downloading}
                  onClick={() => void handleDownload()}
                >
                  Download {file?.file_name}
                </Button>
              )}
            </div>
          )
        ) : null}
      </div>

      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-5 py-3">
        {error && previewUrl && (
          <span className="mr-auto text-[11px] text-destructive">{error}</span>
        )}
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Close
        </Button>
        {allowDownload && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={downloading}
            onClick={() => void handleDownload()}
          >
            Download
          </Button>
        )}
      </div>
    </Modal>
  );
}

function CheckpointAttachmentsModal({
  open,
  onClose,
  workOrderId,
  files,
  allowDownload,
}: {
  open: boolean;
  onClose: () => void;
  workOrderId: string;
  files: WorkOrderCheckpointEvidence[];
  allowDownload: boolean;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<WorkOrderCheckpointEvidence | null>(null);

  const handleDownload = async (item: WorkOrderCheckpointEvidence) => {
    setErrorMsg(null);
    try {
      setBusyId(item.id);
      const blob = await workOrdersApi.downloadExecutionEvidence(workOrderId, item.id);
      const mime = resolveEvidenceMime(item, blob);
      const typedBlob = new Blob([blob], { type: mime });
      const url = URL.createObjectURL(typedBlob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = item.file_name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      setErrorMsg('Unable to download file.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <Modal
        isOpen={open}
        onClose={onClose}
        className="max-w-lg w-full p-0 overflow-hidden"
        data-testid="checkpoint-attachments-modal"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <h2 className="text-base font-semibold text-foreground">Attachments</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close attachments"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] space-y-2 overflow-auto px-5 py-4">
          {errorMsg && (
            <div className="rounded border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
              {errorMsg}
            </div>
          )}

          {files.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              No files attached to this checkpoint.
            </p>
          ) : (
            files.map((file) => (
              <div
                key={file.id}
                className="flex items-center gap-3 rounded-lg border border-border bg-muted/20 px-3 py-2.5"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground">
                  <FileIcon className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{file.file_name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {file.evidence_type} · {formatFileSize(file.file_size_bytes)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewFile(file)}
                    aria-label={`View ${file.file_name}`}
                    className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                  {allowDownload && (
                    <button
                      type="button"
                      disabled={busyId === file.id}
                      onClick={() => void handleDownload(file)}
                      className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                    >
                      {busyId === file.id ? '…' : 'Download'}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex justify-end border-t border-border px-5 py-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </Modal>

      <EvidenceFilePreviewModal
        open={Boolean(previewFile)}
        onClose={() => setPreviewFile(null)}
        workOrderId={workOrderId}
        file={previewFile}
        allowDownload={allowDownload}
      />
    </>
  );
}

export function SubmissionDayDetailModal({
  open,
  onClose,
  machine,
  dateKey,
  status,
  submissions,
  technicianMode = false,
}: SubmissionDayDetailModalProps) {
  const primary = submissions[0] ?? null;
  const detailQuery = useWorkOrderExecutionQuery(
    primary?.work_order_id,
    open && Boolean(primary)
  );
  const extraSubmissions = useMemo(() => submissions.slice(1), [submissions]);
  const extraDetailsQuery = useQuery({
    queryKey: [
      ...workOrdersKeys.all,
      'submission-day-extras',
      extraSubmissions.map((s) => s.work_order_id).join(','),
    ],
    queryFn: async ({ signal }) => {
      const results = await Promise.all(
        extraSubmissions.map((s) => workOrdersApi.getExecution(s.work_order_id, signal))
      );
      return results;
    },
    enabled: open && extraSubmissions.length > 0,
    staleTime: 60_000,
  });

  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [activeFiles, setActiveFiles] = useState<WorkOrderCheckpointEvidence[]>([]);
  const [activeWorkOrderId, setActiveWorkOrderId] = useState<string>('');

  const rows = useMemo<FlatRow[]>(() => {
    const details: Array<{ sub: WorkOrderSubmissionSummary; detail: WorkOrderExecutionDetail }> =
      [];
    if (primary && detailQuery.data) {
      details.push({ sub: primary, detail: detailQuery.data });
    }
    if (extraDetailsQuery.data) {
      extraSubmissions.forEach((sub, idx) => {
        const d = extraDetailsQuery.data?.[idx];
        if (d) details.push({ sub, detail: d });
      });
    }

    const out: FlatRow[] = [];
    for (const { sub, detail } of details) {
      if (!detail.work_order.checklist) continue;

      const checklist = detail.work_order.checklist;
      const sources = checklist.checklist_sources_snapshot ?? [];
      const rules = checklist.checkpoint_rules_snapshot ?? [];
      const responsesByKey = new Map<string, WorkOrderCheckpointResponse>();
      for (const r of detail.responses) {
        responsesByKey.set(`${r.checklist_template_version_id}:${r.template_checkpoint_id}`, r);
      }

      const evidenceByKey = new Map<string, WorkOrderCheckpointEvidence[]>();
      for (const ev of detail.evidence ?? []) {
        if (ev.deleted_at) continue;
        const key = evidenceKey(ev.checklist_template_version_id, ev.template_checkpoint_id);
        const list = evidenceByKey.get(key) ?? [];
        list.push(ev);
        evidenceByKey.set(key, list);
      }

      const operator = sub.submitted_by_name ?? sub.assignee_name ?? '—';
      const submittedAt = formatDaySubmitted(
        sub.submitted_at ?? detail.work_order.completed_at
      );

      const groups =
        sources.length > 0
          ? sources.map((src) => ({
              name: src.checklist_template_name,
              rules: rules.filter(
                (r) => r.checklist_template_version_id === src.checklist_template_version_id
              ),
            }))
          : [
              {
                name: checklist.template_name_snapshot,
                rules,
              },
            ];

      for (const group of groups) {
        group.rules.forEach((rule, idx) => {
          const versionId =
            rule.checklist_template_version_id ?? checklist.checklist_template_version_id;
          const k = evidenceKey(versionId, rule.template_checkpoint_id);
          const resp = responsesByKey.get(k);
          const display = formatResponseDisplay(rule, resp);
          out.push({
            workOrderId: sub.work_order_id,
            workOrderNumber: sub.work_order_number,
            checklistName: group.name,
            code: rule.checkpoint_code,
            prompt: rule.prompt,
            type: formatType(rule.response_type),
            expectedText: rule.expected_value?.trim() ? rule.expected_value : '—',
            responseText: display.text,
            responseTone: display.tone,
            operator,
            submitted:
              formatDaySubmitted(resp?.submitted_at) !== '—'
                ? formatDaySubmitted(resp?.submitted_at)
                : submittedAt,
            evidence: evidenceByKey.get(k) ?? [],
            rowspan: idx === 0 ? group.rules.length : undefined,
            showChecklist: idx === 0,
          });
        });
      }
    }
    return out;
  }, [detailQuery.data, extraDetailsQuery.data, extraSubmissions, primary]);

  const titleName = machine
    ? `${machine.assetName}${machine.assetCode ? ` (${machine.assetCode})` : ''}`
    : 'Asset';

  const openAttachments = (workOrderId: string, files: WorkOrderCheckpointEvidence[]) => {
    setActiveWorkOrderId(workOrderId);
    setActiveFiles(files);
    setAttachmentsOpen(true);
  };

  return (
    <>
      <Modal isOpen={open} onClose={onClose} className="max-w-5xl w-full p-0 overflow-hidden">
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-foreground">
              {titleName} — Checkpoints &amp; Responses
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Date: {dateKey ?? '—'}
              {status === 'complete' ||
              status === 'partial' ||
              status === 'conforming' ||
              status === 'non_conforming'
                ? ` · ${rows.length || '…'} items`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkpoints dialog"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[70vh] overflow-auto p-4">
          {status === 'breakdown' && (
            <Alert type="warning" title="Asset breakdown">
              This asset was marked under maintenance / breakdown for this day and is not counted
              in submission compliance.
            </Alert>
          )}

          {(status === 'missing' ||
            (status === 'non_conforming' && submissions.length === 0)) && (
            <Alert type="error" title="Not submitted">
              No checklist submission was recorded for this asset on {dateKey}.
            </Alert>
          )}

          {(status === 'complete' ||
            status === 'partial' ||
            (status === 'conforming' && submissions.length > 0) ||
            (status === 'non_conforming' && submissions.length > 0)) && (
            <>
              {(detailQuery.isLoading || extraDetailsQuery.isLoading) && (
                <div className="py-10 text-center text-xs text-muted-foreground">
                  Loading checkpoints &amp; responses...
                </div>
              )}
              {(detailQuery.isError || extraDetailsQuery.isError) && (
                <Alert type="error" title="Unable to load details">
                  Could not load checkpoint responses for this submission.
                </Alert>
              )}
              {detailQuery.data && !extraDetailsQuery.isLoading && rows.length === 0 && (
                <div className="py-10 text-center text-xs text-muted-foreground">
                  No checkpoints found on this submission.
                </div>
              )}
              {rows.length > 0 && (
                <div className="overflow-hidden rounded-md border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-muted/60 font-mono text-[11px] font-semibold uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2.5">Checklist</th>
                        <th className="px-3 py-2.5">Code</th>
                        <th className="px-3 py-2.5">Checkpoint</th>
                        <th className="px-3 py-2.5">Type</th>
                        <th className="px-3 py-2.5 text-center">Expected</th>
                        <th className="px-3 py-2.5 text-center">Response</th>
                        <th className="px-3 py-2.5 text-center">Files</th>
                        <th className="px-3 py-2.5">Technician</th>
                        <th className="px-3 py-2.5">Submitted</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {rows.map((row, idx) => (
                        <tr key={`${row.workOrderId}-${row.code}-${idx}`} className="align-top">
                          {row.showChecklist && (
                            <td
                              rowSpan={row.rowspan}
                              className="border-r border-border px-3 py-2.5 font-medium text-foreground align-middle"
                            >
                              <div>{row.checklistName}</div>
                              {submissions.length > 1 && (
                                <div className="mt-0.5 font-mono text-[10px] font-normal text-muted-foreground">
                                  {row.workOrderNumber}
                                </div>
                              )}
                            </td>
                          )}
                          <td className="px-3 py-2.5 font-mono text-muted-foreground whitespace-nowrap">
                            {row.code}
                          </td>
                          <td className="px-3 py-2.5 text-foreground max-w-[280px]">
                            {row.prompt}
                          </td>
                          <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">
                            {row.type}
                          </td>
                          <td className="px-3 py-2.5 text-center text-foreground whitespace-nowrap">
                            {row.expectedText}
                          </td>
                          <td className="px-3 py-2.5 text-center font-semibold">
                            <span
                              className={
                                row.responseTone === 'yes'
                                  ? 'text-emerald-600'
                                  : row.responseTone === 'no'
                                    ? 'text-red-500'
                                    : 'text-foreground'
                              }
                            >
                              {row.responseText}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            {row.evidence.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => openAttachments(row.workOrderId, row.evidence)}
                                aria-label={`View ${row.evidence.length} file${row.evidence.length === 1 ? '' : 's'} for ${row.code}`}
                                className="inline-flex items-center justify-center gap-1 text-primary hover:underline"
                              >
                                <Paperclip className="h-3.5 w-3.5" />
                                <span className="font-semibold tabular-nums">
                                  {row.evidence.length}
                                </span>
                              </button>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-foreground whitespace-nowrap">
                            {row.operator}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-muted-foreground whitespace-nowrap">
                            {row.submitted}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {submissions.length > 1 && (
                <p className="mt-3 text-[11px] text-muted-foreground">
                  Showing combined checkpoints from {submissions.length} submitted work orders:{' '}
                  {submissions.map((s) => s.work_order_number).join(', ')}.
                </p>
              )}
            </>
          )}
        </div>
      </Modal>

      <CheckpointAttachmentsModal
        open={attachmentsOpen}
        onClose={() => setAttachmentsOpen(false)}
        workOrderId={activeWorkOrderId || primary?.work_order_id || ''}
        files={activeFiles}
        allowDownload={!technicianMode}
      />
    </>
  );
}

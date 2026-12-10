import { useState, type ChangeEvent } from 'react';
import { Camera, Download, FileText, Trash2, Upload, Video } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { workOrdersApi } from '../api/workOrders.api';
import {
  useDeleteExecutionEvidenceMutation,
  useUploadExecutionEvidenceMutation,
} from '../hooks/useWorkOrderMutations';
import type { WorkOrderCheckpointEvidence, WorkOrderEvidenceType } from '../types/execution.types';

const MAX_EVIDENCE_BYTES = 20 * 1024 * 1024; // 20 MB backend FileManagementService limit

const POLICY_ACCEPT: Record<WorkOrderEvidenceType, string> = {
  PHOTO: '.png,.jpg,.jpeg,image/png,image/jpeg',
  VIDEO: '.mp4,.mov,.webm,video/mp4,video/quicktime,video/webm',
  DOCUMENT: '.pdf,.docx,.xlsx,application/pdf',
};

const ALLOWED_EXTS: Record<WorkOrderEvidenceType, string[]> = {
  PHOTO: ['.png', '.jpg', '.jpeg'],
  VIDEO: ['.mp4', '.mov', '.webm'],
  DOCUMENT: ['.pdf', '.docx', '.xlsx'],
};

interface CheckpointEvidenceUploaderProps {
  workOrderId: string;
  checklistTemplateVersionId: string;
  templateCheckpointId: string;
  photoPolicy: 'DISABLED' | 'OPTIONAL' | 'REQUIRED';
  videoPolicy: 'DISABLED' | 'OPTIONAL' | 'REQUIRED';
  documentPolicy: 'DISABLED' | 'OPTIONAL' | 'REQUIRED';
  evidence: WorkOrderCheckpointEvidence[];
  isEditable: boolean;
}

export function CheckpointEvidenceUploader({
  workOrderId,
  checklistTemplateVersionId,
  templateCheckpointId,
  photoPolicy,
  videoPolicy,
  documentPolicy,
  evidence,
  isEditable,
}: CheckpointEvidenceUploaderProps) {
  const uploadMutation = useUploadExecutionEvidenceMutation(workOrderId);
  const deleteMutation = useDeleteExecutionEvidenceMutation(workOrderId);

  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const policyEntries: {
    type: WorkOrderEvidenceType;
    label: string;
    policy: 'DISABLED' | 'OPTIONAL' | 'REQUIRED';
    icon: typeof Camera;
  }[] = (
    [
      { type: 'PHOTO' as const, label: 'Photo', policy: photoPolicy, icon: Camera },
      { type: 'VIDEO' as const, label: 'Video', policy: videoPolicy, icon: Video },
      { type: 'DOCUMENT' as const, label: 'Document', policy: documentPolicy, icon: FileText },
    ] as const
  ).filter((entry) => entry.policy !== 'DISABLED');

  if (policyEntries.length === 0 && evidence.length === 0) {
    return null;
  }

  const handleFileChange = async (
    evidenceType: WorkOrderEvidenceType,
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);

    const lower = file.name.toLowerCase();
    const validExt = ALLOWED_EXTS[evidenceType].some((ext) => lower.endsWith(ext));
    if (!validExt) {
      setErrorMsg(
        `Unsupported ${evidenceType.toLowerCase()} format. Allowed: ${ALLOWED_EXTS[evidenceType].join(', ')}.`
      );
      return;
    }

    if (file.size > MAX_EVIDENCE_BYTES) {
      setErrorMsg('File exceeds the 20 MB maximum size limit.');
      return;
    }

    try {
      setUploadProgress(0);
      await uploadMutation.mutateAsync({
        checklistTemplateVersionId,
        templateCheckpointId,
        evidenceType,
        file,
        onProgress: (pct) => setUploadProgress(pct),
      });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Evidence upload failed. Check file format and permissions.';
      setErrorMsg(msg);
    } finally {
      setUploadProgress(null);
    }
  };

  const handleDownload = async (item: WorkOrderCheckpointEvidence) => {
    setErrorMsg(null);
    try {
      setDownloadingId(item.id);
      const blob = await workOrdersApi.downloadExecutionEvidence(workOrderId, item.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = item.file_name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      setErrorMsg('Unable to download evidence file.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="mt-3 rounded-md border border-border/80 bg-muted/20 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {policyEntries.map((entry) => {
          const Icon = entry.icon;
          const count = evidence.filter((ev) => ev.evidence_type === entry.type).length;
          const missingReq = entry.policy === 'REQUIRED' && count === 0;
          const inputId = `ev-${checklistTemplateVersionId}-${templateCheckpointId}-${entry.type}`;

          return (
            <div key={entry.type} className="flex items-center gap-1.5">
              <span
                className={
                  missingReq
                    ? 'inline-flex items-center gap-1 rounded border border-warning/40 bg-warning/10 px-2 py-0.5 font-mono text-[10px] font-medium text-warning'
                    : 'inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 font-mono text-[10px] text-muted-foreground'
                }
              >
                <Icon className="h-3 w-3" />
                {entry.label}: {entry.policy} ({count})
              </span>

              {isEditable && (
                <label
                  htmlFor={inputId}
                  className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary hover:text-primary transition-colors"
                >
                  <Upload className="h-3 w-3" />
                  Upload {entry.label}
                  <input
                    id={inputId}
                    type="file"
                    accept={POLICY_ACCEPT[entry.type]}
                    className="sr-only"
                    disabled={uploadMutation.isPending}
                    onChange={(e) => void handleFileChange(entry.type, e)}
                  />
                </label>
              )}
            </div>
          );
        })}
      </div>

      {uploadProgress !== null && (
        <div className="font-mono text-[11px] text-primary">
          Uploading evidence... {uploadProgress}%
        </div>
      )}

      {errorMsg && (
        <div className="rounded border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
          {errorMsg}
        </div>
      )}

      {evidence.length > 0 && (
        <div className="space-y-1.5">
          {evidence.map((ev) => (
            <div
              key={ev.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-border bg-card px-2.5 py-1.5 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                  {ev.evidence_type}
                </span>
                <span className="truncate font-medium text-foreground">{ev.file_name}</span>
                <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                  {(ev.file_size_bytes / 1024).toFixed(1)} KB
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  isLoading={downloadingId === ev.id}
                  onClick={() => void handleDownload(ev)}
                  className="h-7 px-2 text-[11px]"
                >
                  <Download className="mr-1 h-3 w-3" />
                  Download
                </Button>
                {isEditable && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={deleteMutation.isPending}
                    onClick={() => void deleteMutation.mutateAsync(ev.id)}
                    aria-label={`Remove ${ev.file_name}`}
                    className="h-7 px-2 text-[11px] text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

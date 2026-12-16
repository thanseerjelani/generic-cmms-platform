import { useState, type ChangeEvent } from 'react';
import { Camera, FileText, Upload, Video } from 'lucide-react';

import { workOrdersApi } from '../api/workOrders.api';
import {
  useDeleteExecutionEvidenceMutation,
  useUploadExecutionEvidenceMutation,
} from '../hooks/useWorkOrderMutations';
import type { WorkOrderCheckpointEvidence, WorkOrderEvidenceType } from '../types/execution.types';
import { triggerEvidenceDownload } from '../utils/evidenceMedia';
import { EvidenceAttachmentList } from './EvidenceAttachmentList';
import { EvidencePreviewModal } from './EvidencePreviewModal';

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
  const [previewEvidenceId, setPreviewEvidenceId] = useState<string | null>(null);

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
      triggerEvidenceDownload(blob, item.file_name);
    } catch {
      setErrorMsg('Unable to download evidence file.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="rounded-lg border border-border/80 bg-muted/25 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {policyEntries.map((entry) => {
          const Icon = entry.icon;
          const count = evidence.filter((ev) => ev.evidence_type === entry.type).length;
          const missingReq = entry.policy === 'REQUIRED' && count === 0;
          const satisfiedReq = entry.policy === 'REQUIRED' && count > 0;
          const inputId = `ev-${checklistTemplateVersionId}-${templateCheckpointId}-${entry.type}`;

          return (
            <div key={entry.type} className="flex flex-wrap items-center gap-2">
              <span
                className={
                  missingReq
                    ? 'inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-warning'
                    : satisfiedReq
                      ? 'inline-flex items-center gap-1.5 rounded-md border border-success/40 bg-success/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-success'
                      : 'inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 font-mono text-[11px] text-muted-foreground'
                }
              >
                <Icon className="h-3.5 w-3.5" />
                {entry.label}: {entry.policy} ({count})
              </span>

              {isEditable && (
                <label
                  htmlFor={inputId}
                  className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-primary/35 bg-card px-3 py-1.5 text-xs font-semibold text-primary shadow-sm hover:bg-primary hover:text-primary-foreground transition-colors"
                >
                  <Upload className="h-3.5 w-3.5" />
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
        <EvidenceAttachmentList
          evidence={evidence}
          onView={(ev) => setPreviewEvidenceId(ev.id)}
          onDownload={(ev) => void handleDownload(ev)}
          downloadingId={downloadingId}
          isEditable={isEditable}
          isDeleting={deleteMutation.isPending}
          onDelete={(evidenceId) => void deleteMutation.mutateAsync(evidenceId)}
          layout="compact"
        />
      )}

      <EvidencePreviewModal
        workOrderId={workOrderId}
        items={evidence}
        activeEvidenceId={previewEvidenceId}
        onSelectEvidence={setPreviewEvidenceId}
        onClose={() => setPreviewEvidenceId(null)}
      />
    </div>
  );
}

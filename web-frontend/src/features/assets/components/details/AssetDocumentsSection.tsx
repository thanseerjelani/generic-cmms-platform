/**
 * AssetDocumentsSection — Interactive Asset Document Management (AM-4C.1).
 * Supports viewing attachments, downloading/previewing, uploading new documents from device (<=20MB),
 * choosing existing documents from organization without duplicating bytes, and detaching with safe reference counting.
 */

import React, { useRef, useState } from 'react';
import {
  Download,
  Eye,
  FileCode,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { assetsApi } from '@/features/assets/api/assets.api';
import { AssetDocumentPreviewModal } from '@/features/assets/components/dialogs/AssetDocumentPreviewModal';
import { ChooseExistingDocModal } from '@/features/assets/components/dialogs/ChooseExistingDocModal';
import {
  useAssetDocumentsQuery,
  useAttachExistingDocumentMutation,
  useDetachAssetDocumentMutation,
  useUploadAssetDocumentMutation,
} from '@/features/assets/hooks/useAssetDocuments';
import { formatBytes, formatDate } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import type { AssetAttachment, AssetDetail } from '@/features/assets/types/asset.types';

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20MB

function getDocumentIcon(mimeType?: string | null) {
  const safeMime = (mimeType ?? '').toLowerCase();
  if (safeMime.startsWith('image/')) {
    return <ImageIcon className="h-5 w-5 text-sky-500 shrink-0" />;
  }
  if (safeMime.includes('pdf')) {
    return <FileText className="h-5 w-5 text-red-500 shrink-0" />;
  }
  if (safeMime.includes('sheet') || safeMime.includes('csv') || safeMime.includes('excel')) {
    return <FileSpreadsheet className="h-5 w-5 text-emerald-500 shrink-0" />;
  }
  if (safeMime.includes('json') || safeMime.includes('xml')) {
    return <FileCode className="h-5 w-5 text-amber-500 shrink-0" />;
  }
  return <Paperclip className="h-5 w-5 text-muted-foreground shrink-0" />;
}

export interface AssetDocumentsSectionProps {
  asset: AssetDetail;
}

export const AssetDocumentsSection: React.FC<AssetDocumentsSectionProps> = ({ asset }) => {
  const { hasPermission } = useAuthStore();
  const canManageDocs =
    hasPermission('assets.documents.manage') || hasPermission('assets.update');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [chooseExistingOpen, setChooseExistingOpen] = useState(false);
  const [docToPreview, setDocToPreview] = useState<AssetAttachment | null>(null);
  const [docToDetach, setDocToDetach] = useState<AssetAttachment | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleDownloadDocument = async (doc: AssetAttachment) => {
    try {
      const blob = await assetsApi.getAssetDocumentContentBlob(asset.id, doc.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.file_name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(`Failed to download ${doc.file_name}.`);
    }
  };

  const { data: documents = [], isLoading, isError } = useAssetDocumentsQuery(asset.id);
  const uploadMutation = useUploadAssetDocumentMutation(asset.id);
  const attachExistingMutation = useAttachExistingDocumentMutation(asset.id);
  const detachMutation = useDetachAssetDocumentMutation(asset.id);

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_FILE_SIZE_BYTES) {
      toast.error('File size exceeds the 20MB limit.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setActionError(null);
    try {
      await uploadMutation.mutateAsync({ file, category: 'OTHER' });
      toast.success(`Uploaded and attached ${file.name} successfully.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to upload document.';
      setActionError(msg);
      toast.error(msg);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAttachExisting = async (
    fileObjectId: string,
    category: string,
    caption?: string
  ) => {
    setActionError(null);
    await attachExistingMutation.mutateAsync({
      file_object_id: fileObjectId,
      category,
      caption,
    });
    toast.success('Document attached successfully.');
  };

  const handleConfirmDetach = async () => {
    if (!docToDetach) return;
    setActionError(null);
    try {
      await detachMutation.mutateAsync(docToDetach.id);
      toast.success(`Detached ${docToDetach.file_name} from asset.`);
      setDocToDetach(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to detach document.';
      setActionError(msg);
      toast.error(msg);
    }
  };

  return (
    <section
      className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card"
      data-testid="card-asset-documents"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-primary">
            <Paperclip className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="font-display text-base font-bold text-foreground">
            Asset Documents{' '}
            <span className="font-mono text-xs font-semibold tabular-nums text-muted-foreground">
              ({documents.length})
            </span>
          </h2>
        </div>

        {canManageDocs && (
          <div className="flex items-center gap-2">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileInputChange}
              className="hidden"
              data-testid="doc-file-input"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => setChooseExistingOpen(true)}
              data-testid="choose-existing-btn"
            >
              Choose Existing
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={
                uploadMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )
              }
              disabled={uploadMutation.isPending}
              onClick={() => fileInputRef.current?.click()}
              data-testid="upload-doc-btn"
            >
              Upload Document
            </Button>
          </div>
        )}
      </div>

      {actionError && (
        <Alert type="error" title="Document Action Error">
          {actionError}
        </Alert>
      )}

      {/* Content */}
      {isLoading && (
        <div className="flex items-center justify-center p-8 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin mr-2 text-primary" />
          <span className="text-xs">Loading asset documents...</span>
        </div>
      )}

      {isError && (
        <Alert type="error" title="Unable to load documents">
          Could not retrieve document attachments for this asset.
        </Alert>
      )}

      {!isLoading && !isError && documents.length === 0 && (
        <div
          className="rounded-lg border border-dashed border-border/80 p-8 text-center"
          data-testid="no-documents-placeholder"
        >
          <FileText className="mx-auto h-8 w-8 text-muted-foreground/60 mb-2" />
          <h3 className="text-sm font-semibold text-foreground">No documents attached</h3>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
            Attach manuals, schematics, warranty certificates, or specifications to this asset.
          </p>
        </div>
      )}

      {!isLoading && !isError && documents.length > 0 && (
        <div className="divide-y divide-border rounded-lg border border-border bg-card">
          {documents.map((doc) => {
            return (
              <div
                key={doc.id}
                data-testid={`doc-item-${doc.id}`}
                className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between hover:bg-muted/30 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="mt-0.5">{getDocumentIcon(doc.mime_type)}</div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-foreground truncate">
                        {doc.file_name}
                      </span>
                      <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground border border-border/60">
                        {doc.category}
                      </span>
                    </div>
                    {doc.caption && (
                      <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">
                        {doc.caption}
                      </p>
                    )}
                    <div className="text-[11px] text-muted-foreground font-mono mt-1">
                      {formatBytes(doc.file_size_bytes)} · Attached {formatDate(doc.created_at)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => setDocToPreview(doc)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-border bg-background hover:bg-muted text-foreground transition-colors"
                    data-testid={`preview-doc-btn-${doc.id}`}
                    title="Preview document"
                  >
                    <Eye className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>View</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDownloadDocument(doc)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-border bg-background hover:bg-muted text-foreground transition-colors"
                    data-testid={`download-doc-btn-${doc.id}`}
                    title="Download file"
                  >
                    <Download className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>Download</span>
                  </button>

                  {canManageDocs && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setDocToDetach(doc)}
                      className="text-destructive hover:bg-destructive/10 h-7 px-2"
                      data-testid={`detach-doc-btn-${doc.id}`}
                      title="Detach document"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* In-App Document Preview Modal */}
      <AssetDocumentPreviewModal
        assetId={asset.id}
        attachment={docToPreview}
        onClose={() => setDocToPreview(null)}
        onDownload={(doc) => void handleDownloadDocument(doc)}
      />

      {/* Choose Existing Document Modal */}
      <ChooseExistingDocModal
        isOpen={chooseExistingOpen}
        onClose={() => setChooseExistingOpen(false)}
        onAttach={handleAttachExisting}
        isAttaching={attachExistingMutation.isPending}
      />

      {/* Detach Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(docToDetach)}
        title="Detach Document"
        description={
          docToDetach
            ? `Are you sure you want to detach "${docToDetach.file_name}" from ${asset.name}? The attachment association will be removed.`
            : ''
        }
        confirmText="Detach Document"
        cancelText="Cancel"
        variant="warning"
        isLoading={detachMutation.isPending}
        onConfirm={handleConfirmDetach}
        onClose={() => setDocToDetach(null)}
        data-testid="detach-confirm-dialog"
      />
    </section>
  );
};

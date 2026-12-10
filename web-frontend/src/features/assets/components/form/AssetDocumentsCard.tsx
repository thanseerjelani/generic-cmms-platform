/**
 * Section 6 Card: Asset Documents (AM-4C.2).
 * Supports both:
 * 1. Create Mode: Staging local files and existing documents before asset creation.
 * 2. Edit Mode: Live document management (upload, attach existing, view, download, detach).
 */

import React, { useRef, useState } from 'react';
import {
  Download,
  Eye,
  FileCode,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Info,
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
import {
  ChooseExistingDocModal,
  DOCUMENT_CATEGORIES,
} from '@/features/assets/components/dialogs/ChooseExistingDocModal';
import {
  useAssetDocumentsQuery,
  useAttachExistingDocumentMutation,
  useDetachAssetDocumentMutation,
  useUploadAssetDocumentMutation,
} from '@/features/assets/hooks/useAssetDocuments';
import { formatBytes, formatDate } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import type {
  AssetAttachment,
  AvailableFileItem,
  StagedDocument,
} from '@/features/assets/types/asset.types';

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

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

export interface AssetDocumentsCardProps {
  mode?: 'create' | 'edit';
  assetId?: string;
  assetName?: string;
  stagedDocs?: StagedDocument[];
  onAddStagedDoc?: (doc: StagedDocument) => void;
  onRemoveStagedDoc?: (id: string) => void;
  onUpdateStagedDoc?: (id: string, updates: { category?: string; caption?: string }) => void;
}

export const AssetDocumentsCard: React.FC<AssetDocumentsCardProps> = ({
  mode = 'create',
  assetId,
  assetName,
  stagedDocs = [],
  onAddStagedDoc,
  onRemoveStagedDoc,
  onUpdateStagedDoc,
}) => {
  const { hasPermission } = useAuthStore();
  const canManageDocs =
    hasPermission('assets.documents.manage') || hasPermission('assets.update');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [chooseExistingOpen, setChooseExistingOpen] = useState(false);
  const [docToPreview, setDocToPreview] = useState<AssetAttachment | null>(null);
  const [docToDetach, setDocToDetach] = useState<AssetAttachment | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleDownloadDocument = async (doc: AssetAttachment) => {
    if (!assetId) return;
    try {
      const blob = await assetsApi.getAssetDocumentContentBlob(assetId, doc.id);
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

  const isEditMode = mode === 'edit' && Boolean(assetId);

  // Queries and mutations for Edit Mode
  const { data: documents = [], isLoading, isError } = useAssetDocumentsQuery(
    assetId,
    Boolean(isEditMode)
  );

  const uploadMutation = useUploadAssetDocumentMutation(assetId || '');
  const attachExistingMutation = useAttachExistingDocumentMutation(assetId || '');
  const detachMutation = useDetachAssetDocumentMutation(assetId || '');

  // Handle file selection from device
  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setActionError(null);

    if (isEditMode && assetId) {
      // In Edit mode: upload immediately
      for (const file of Array.from(files)) {
        if (file.size > MAX_FILE_SIZE_BYTES) {
          toast.error(`File "${file.name}" exceeds the 20MB limit.`);
          continue;
        }
        try {
          await uploadMutation.mutateAsync({ file, category: 'OTHER' });
          toast.success(`Uploaded and attached ${file.name} successfully.`);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : `Failed to upload ${file.name}.`;
          setActionError(msg);
          toast.error(msg);
        }
      }
    } else {
      // In Create mode: stage files locally
      for (const file of Array.from(files)) {
        if (file.size > MAX_FILE_SIZE_BYTES) {
          toast.error(`File "${file.name}" exceeds the 20MB limit.`);
          continue;
        }
        const stagedItem: StagedDocument = {
          id: `staged-dev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          kind: 'device',
          file,
          fileName: file.name,
          fileSizeBytes: file.size,
          mimeType: file.type || 'application/octet-stream',
          category: 'OTHER',
          status: 'pending',
        };
        onAddStagedDoc?.(stagedItem);
      }
    }

    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Handle attaching an existing document from modal
  const handleAttachExisting = async (
    fileObjectId: string,
    category: string,
    caption?: string,
    fileItem?: AvailableFileItem
  ) => {
    setActionError(null);

    if (isEditMode && assetId) {
      // In Edit mode: attach immediately
      await attachExistingMutation.mutateAsync({
        file_object_id: fileObjectId,
        category,
        caption,
      });
      toast.success('Document attached successfully.');
    } else {
      // In Create mode: stage existing doc locally
      const stagedItem: StagedDocument = {
        id: `staged-exist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: 'existing',
        fileObjectId,
        fileName: fileItem?.file_name || 'Existing Document',
        fileSizeBytes: fileItem?.file_size_bytes || 0,
        mimeType: fileItem?.mime_type || 'application/octet-stream',
        category,
        caption,
        status: 'pending',
      };
      onAddStagedDoc?.(stagedItem);
      toast.success(`Added ${stagedItem.fileName} to pending attachments.`);
    }
  };

  // Handle confirming detachment in Edit mode
  const handleConfirmDetach = async () => {
    if (!docToDetach || !assetId) return;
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

  const documentCount = isEditMode ? documents.length : stagedDocs.length;

  return (
    <section
      className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card"
      data-testid="card-asset-documents"
    >
      {/* Header & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-primary">
            <Paperclip className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="font-display text-base font-bold tracking-tight text-foreground">
            Asset Documents{' '}
            <span className="font-mono text-xs font-semibold tabular-nums text-muted-foreground">
              ({documentCount})
            </span>
          </h2>
        </div>

        {canManageDocs && (
          <div className="flex items-center gap-2">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileInputChange}
              multiple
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
                isEditMode && uploadMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )
              }
              disabled={isEditMode && uploadMutation.isPending}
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

      {/* ── CREATE MODE: Staged Documents List & Empty Area ────────────────── */}
      {!isEditMode && (
        <div className="space-y-3">
          {stagedDocs.length === 0 ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div
                  onClick={() => canManageDocs && fileInputRef.current?.click()}
                  className={`flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border bg-muted/20 p-6 text-center ${
                    canManageDocs ? 'cursor-pointer hover:bg-muted/30 transition-colors' : 'opacity-70'
                  }`}
                  data-testid="staged-upload-dropzone"
                >
                  <Upload className="h-5 w-5 text-primary" aria-hidden="true" />
                  <p className="text-sm font-medium text-foreground">Upload from Device</p>
                  <p className="text-xs text-muted-foreground">
                    PDF, DOCX, XLSX, CSV, TXT, JSON, JPEG, PNG · Max 20 MB
                  </p>
                </div>

                <div
                  onClick={() => canManageDocs && setChooseExistingOpen(true)}
                  className={`flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border bg-muted/20 p-6 text-center ${
                    canManageDocs ? 'cursor-pointer hover:bg-muted/30 transition-colors' : 'opacity-70'
                  }`}
                  data-testid="staged-choose-dropzone"
                >
                  <FolderOpen className="h-5 w-5 text-primary" aria-hidden="true" />
                  <p className="text-sm font-medium text-foreground">Choose from MaintOps Docs</p>
                  <p className="text-xs text-muted-foreground">Select from existing organization files</p>
                </div>
              </div>

              <div
                className="flex items-start gap-2.5 rounded-md border border-border/80 bg-muted/25 px-3.5 py-2.5 text-xs text-muted-foreground"
                data-testid="asset-documents-create-notice"
              >
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden="true" />
                <span>
                  Document attachments can be uploaded or linked immediately once the Asset record is created.
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Staged Documents ({stagedDocs.length}) — will be attached upon saving</span>
                {canManageDocs && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-primary hover:underline font-medium inline-flex items-center gap-1"
                  >
                    <Plus className="h-3 w-3" /> Add more
                  </button>
                )}
              </div>

              <div className="divide-y divide-border rounded-lg border border-border bg-card">
                {stagedDocs.map((doc) => (
                  <div
                    key={doc.id}
                    data-testid={`staged-doc-item-${doc.id}`}
                    className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between hover:bg-muted/20 transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="mt-0.5">{getDocumentIcon(doc.mimeType)}</div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-foreground truncate max-w-xs sm:max-w-md">
                            {doc.fileName}
                          </span>
                          <span className="inline-flex items-center rounded bg-info/10 px-1.5 py-0.5 font-mono text-[10px] text-info border border-info/20">
                            {doc.kind === 'device' ? 'New Upload' : 'Existing Doc'}
                          </span>
                        </div>
                        <div className="text-[11px] text-muted-foreground font-mono">
                          {formatBytes(doc.fileSizeBytes)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="min-w-[140px]">
                        <select
                          value={doc.category}
                          onChange={(e) =>
                            onUpdateStagedDoc?.(doc.id, { category: e.target.value })
                          }
                          aria-label={`Category for ${doc.fileName}`}
                          className="w-full rounded-md border border-border bg-background px-2.5 py-1 text-xs text-foreground focus:border-primary focus:outline-none"
                          data-testid={`staged-category-select-${doc.id}`}
                        >
                          {DOCUMENT_CATEGORIES.map((cat) => (
                            <option key={cat.value} value={cat.value}>
                              {cat.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="min-w-[150px]">
                        <input
                          type="text"
                          value={doc.caption || ''}
                          onChange={(e) =>
                            onUpdateStagedDoc?.(doc.id, { caption: e.target.value })
                          }
                          placeholder="Caption / Notes (optional)"
                          aria-label={`Caption for ${doc.fileName}`}
                          className="w-full rounded-md border border-border bg-background px-2.5 py-1 text-xs text-foreground focus:border-primary focus:outline-none"
                          data-testid={`staged-caption-input-${doc.id}`}
                        />
                      </div>

                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onRemoveStagedDoc?.(doc.id)}
                        className="text-destructive hover:bg-destructive/10 h-7 px-2"
                        data-testid={`remove-staged-btn-${doc.id}`}
                        title="Remove from pending list"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── EDIT MODE: Active Attached Documents List & Actions ─────────────── */}
      {isEditMode && (
        <div className="space-y-3">
          {isLoading && (
            <div className="flex items-center justify-center p-6 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin mr-2 text-primary" />
              <span className="text-xs">Loading documents...</span>
            </div>
          )}

          {isError && (
            <Alert type="error" title="Unable to load documents">
              Could not retrieve document attachments.
            </Alert>
          )}

          {!isLoading && !isError && documents.length === 0 && (
            <div
              className="rounded-lg border border-dashed border-border/80 p-6 text-center"
              data-testid="no-documents-placeholder"
            >
              <FileText className="mx-auto h-7 w-7 text-muted-foreground/60 mb-2" />
              <h3 className="text-sm font-semibold text-foreground">No documents attached</h3>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                Attach manuals, schematics, or specifications to this asset using the buttons above.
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
                    className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between hover:bg-muted/30 transition-colors"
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
                        <div className="text-[11px] text-muted-foreground font-mono mt-0.5">
                          {formatBytes(doc.file_size_bytes)} · Attached {formatDate(doc.created_at)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => setDocToPreview(doc)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-border bg-background hover:bg-muted text-foreground transition-colors"
                        data-testid={`preview-doc-btn-${doc.id}`}
                        title="Preview document"
                      >
                        <Eye className="h-3.5 w-3.5 text-muted-foreground" />
                        <span>View</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDownloadDocument(doc)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-border bg-background hover:bg-muted text-foreground transition-colors"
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

          {assetId && (
            <AssetDocumentPreviewModal
              assetId={assetId}
              attachment={docToPreview}
              onClose={() => setDocToPreview(null)}
              onDownload={(doc) => void handleDownloadDocument(doc)}
            />
          )}

          {/* Detach Confirmation Dialog */}
          <ConfirmDialog
            isOpen={Boolean(docToDetach)}
            title="Detach Document"
            description={
              docToDetach
                ? `Are you sure you want to detach "${docToDetach.file_name}" from ${assetName || 'this asset'}?`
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
        </div>
      )}

      {/* Shared Choose Existing Document Modal */}
      <ChooseExistingDocModal
        isOpen={chooseExistingOpen}
        onClose={() => setChooseExistingOpen(false)}
        onAttach={handleAttachExisting}
        isAttaching={isEditMode && attachExistingMutation.isPending}
      />
    </section>
  );
};

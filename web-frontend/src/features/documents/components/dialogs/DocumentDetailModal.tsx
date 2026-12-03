/**
 * DocumentDetailModal — Displays inline document preview (for PDF, images, text/JSON/CSV),
 * complete metadata, tags, related assets, assigned team member, and download/edit actions.
 */

import React, { useEffect, useState } from 'react';
import {
  Building2,
  Calendar,
  Download,
  Edit3,
  FileText,
  HardDrive,
  Tag,
  User,
  Users,
  X,
} from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { DocumentItem } from '@/features/documents/types/document.types';
import {
  extractApiErrorMessage,
  formatDocumentDate,
  formatFileSize,
  getDocumentTypeBadgeClasses,
} from '@/features/documents/utils/document.utils';
import { documentsApi } from '@/lib/api/documents.api';

export interface DocumentDetailModalProps {
  document: DocumentItem | null;
  canUpdate: boolean;
  onClose: () => void;
  onDownload: (doc: DocumentItem) => void;
  onEdit: (doc: DocumentItem) => void;
}

const IMAGE_TYPES = new Set(['PNG', 'JPG', 'JPEG']);
const FRAME_PREVIEW_TYPES = new Set(['PDF', 'TXT', 'JSON', 'CSV']);

export const DocumentDetailModal: React.FC<DocumentDetailModalProps> = ({
  document,
  canUpdate,
  onClose,
  onDownload,
  onEdit,
}) => {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const docTypeUpper = (document?.document_type ?? '').toUpperCase();
  const isImagePreview = IMAGE_TYPES.has(docTypeUpper);
  const isFramePreview = FRAME_PREVIEW_TYPES.has(docTypeUpper);
  const canInlinePreview = Boolean(document) && (isImagePreview || isFramePreview);

  useEffect(() => {
    if (!document || !canInlinePreview) {
      setPreviewUrl(null);
      setPreviewLoading(false);
      setPreviewError(null);
      return;
    }

    const controller = new AbortController();
    let objectUrl: string | null = null;
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewUrl(null);

    documentsApi
      .downloadDocument(document.id, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        const typedBlob = new Blob([blob], {
          type: document.content_type || blob.type || 'application/octet-stream',
        });
        objectUrl = URL.createObjectURL(typedBlob);
        setPreviewUrl(objectUrl);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setPreviewError(extractApiErrorMessage(err, 'Unable to load document preview.'));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setPreviewLoading(false);
        }
      });

    return () => {
      controller.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [document, canInlinePreview]);

  return (
    <Modal
      isOpen={document !== null}
      onClose={onClose}
      className="max-w-3xl"
      data-testid="document-detail-modal"
    >
      {document && (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-info/20 bg-info/10 text-info">
                <FileText className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-foreground break-words">
                    {document.title}
                  </h2>
                  <span
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${getDocumentTypeBadgeClasses(
                      document.document_type
                    )}`}
                  >
                    {document.document_type}
                  </span>
                </div>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {document.file_name}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document details"
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Inline Preview Area */}
          <div
            data-testid="document-preview-area"
            className="overflow-hidden rounded-lg border border-border bg-muted/30"
          >
            {!canInlinePreview ? (
              <div className="flex flex-col items-center justify-center px-6 py-8 text-center">
                <FileText className="mb-2 h-8 w-8 text-muted-foreground" aria-hidden="true" />
                <p className="text-xs font-medium text-foreground">
                  Inline preview is not available for {document.document_type} files
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Click Download below to open this file on your device.
                </p>
              </div>
            ) : previewLoading ? (
              <div className="flex h-64 items-center justify-center gap-2 text-xs text-muted-foreground">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                Loading preview...
              </div>
            ) : previewError ? (
              <div className="flex h-40 flex-col items-center justify-center px-6 text-center text-xs text-destructive">
                <p>{previewError}</p>
              </div>
            ) : previewUrl && isImagePreview ? (
              <div className="flex max-h-96 items-center justify-center bg-background/50 p-3">
                <img
                  src={previewUrl}
                  alt={document.title}
                  className="max-h-88 max-w-full rounded object-contain"
                />
              </div>
            ) : previewUrl && isFramePreview ? (
              <iframe
                src={previewUrl}
                title={`Preview of ${document.title}`}
                className="h-96 w-full border-0 bg-white"
              />
            ) : null}
          </div>

          {document.description && (
            <div className="rounded-md border border-border bg-muted/30 p-3 text-xs text-foreground">
              {document.description}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div className="space-y-1 rounded-md border border-border p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <HardDrive className="h-3.5 w-3.5" />
                File Size
              </div>
              <div className="font-mono font-medium tabular-nums text-foreground">
                {formatFileSize(document.file_size_bytes)}
              </div>
            </div>

            <div className="space-y-1 rounded-md border border-border p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Calendar className="h-3.5 w-3.5" />
                Uploaded
              </div>
              <div className="font-mono font-medium tabular-nums text-foreground">
                {formatDocumentDate(document.created_at)}
              </div>
            </div>

            <div className="space-y-1 rounded-md border border-border p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <User className="h-3.5 w-3.5" />
                Uploaded By
              </div>
              <div className="font-medium text-foreground">
                {document.uploaded_by_name || 'System'}
              </div>
            </div>

            <div className="space-y-1 rounded-md border border-border p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Users className="h-3.5 w-3.5" />
                Assigned To
              </div>
              <div className="font-medium text-foreground">
                {document.assigned_user_name || 'Unassigned'}
              </div>
            </div>
          </div>

          {document.related_assets.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                Related Assets
              </div>
              <div className="flex flex-wrap gap-1.5">
                {document.related_assets.map((asset) => (
                  <span
                    key={asset.id}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs text-foreground"
                  >
                    <span className="font-medium">{asset.name}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {asset.asset_code}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {document.tags.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Tag className="h-3.5 w-3.5 text-muted-foreground" />
                Tags/Metadata
              </div>
              <div className="flex flex-wrap gap-1.5">
                {document.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
            {canUpdate && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                onClick={() => {
                  onClose();
                  onEdit(document);
                }}
              >
                Edit
              </Button>
            )}
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Download className="h-3.5 w-3.5" />}
              onClick={() => onDownload(document)}
            >
              Download
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};

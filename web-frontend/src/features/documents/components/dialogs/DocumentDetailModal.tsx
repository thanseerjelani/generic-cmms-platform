/**
 * DocumentDetailModal — Inline document preview with download / close actions.
 */

import React, { useEffect, useState } from 'react';
import { Download, FileText, X } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { DocumentItem } from '@/features/documents/types/document.types';
import {
  extractApiErrorMessage,
  getDocumentTypeBadgeClasses,
} from '@/features/documents/utils/document.utils';
import { documentsApi } from '@/lib/api/documents.api';

export interface DocumentDetailModalProps {
  document: DocumentItem | null;
  canUpdate: boolean;
  canDownload?: boolean;
  onClose: () => void;
  onDownload: (doc: DocumentItem) => void;
  onEdit: (doc: DocumentItem) => void;
}

const IMAGE_TYPES = new Set(['PNG', 'JPG', 'JPEG']);
const FRAME_PREVIEW_TYPES = new Set(['PDF', 'TXT', 'JSON', 'CSV']);

export const DocumentDetailModal: React.FC<DocumentDetailModalProps> = ({
  document,
  canDownload = true,
  onClose,
  onDownload,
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
      className="max-w-4xl flex flex-col max-h-[90vh]"
      data-testid="document-detail-modal"
    >
      {document && (
        <div className="flex min-h-0 flex-1 flex-col gap-4">
          <div className="flex shrink-0 items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-info/20 bg-info/10 text-info">
                <FileText className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="break-words text-base font-semibold text-foreground">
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

          <div
            data-testid="document-preview-area"
            className="min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-muted/30"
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
              <div className="flex max-h-[68vh] items-center justify-center bg-background/50 p-3">
                <img
                  src={previewUrl}
                  alt={document.title}
                  className="max-h-[64vh] max-w-full rounded object-contain"
                />
              </div>
            ) : previewUrl && isFramePreview ? (
              <iframe
                src={previewUrl}
                title={`Preview of ${document.title}`}
                className="h-[68vh] w-full border-0 bg-white"
              />
            ) : null}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
            {canDownload && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Download className="h-3.5 w-3.5" />}
                onClick={() => onDownload(document)}
                data-testid="document-detail-download-btn"
              >
                Download
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
};

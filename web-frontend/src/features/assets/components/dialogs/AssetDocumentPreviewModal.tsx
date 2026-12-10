import React, { useEffect, useState } from 'react';
import { Download, FileText, X } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { AssetAttachment } from '@/features/assets/types/asset.types';
import { assetsApi } from '@/lib/api/assets.api';

interface AssetDocumentPreviewModalProps {
  assetId: string;
  attachment: AssetAttachment | null;
  onClose: () => void;
  onDownload: (attachment: AssetAttachment) => void;
}

function inferMimeFromFilename(fileName?: string): string {
  const lower = (fileName ?? '').toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.txt') || lower.endsWith('.csv') || lower.endsWith('.log')) return 'text/plain';
  return '';
}

export const AssetDocumentPreviewModal: React.FC<AssetDocumentPreviewModalProps> = ({
  assetId,
  attachment,
  onClose,
  onDownload,
}) => {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [resolvedMime, setResolvedMime] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!attachment) {
      setPreviewUrl(null);
      setResolvedMime('');
      setError(null);
      return;
    }

    const controller = new AbortController();
    let objectUrl: string | null = null;

    setIsLoading(true);
    setError(null);
    setPreviewUrl(null);
    setResolvedMime('');

    void assetsApi
      .getAssetDocumentContentBlob(assetId, attachment.id, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        const mime = (
          attachment.mime_type ||
          (blob.type && blob.type !== 'application/octet-stream' ? blob.type : '') ||
          inferMimeFromFilename(attachment.file_name) ||
          'application/octet-stream'
        ).toLowerCase();
        const typedBlob = blob.type === mime ? blob : new Blob([blob], { type: mime });
        objectUrl = URL.createObjectURL(typedBlob);
        setResolvedMime(mime);
        setPreviewUrl(objectUrl);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : 'Unable to load document preview.';
        setError(msg);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => {
      controller.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [assetId, attachment]);

  const mime = (
    resolvedMime ||
    attachment?.mime_type ||
    inferMimeFromFilename(attachment?.file_name)
  ).toLowerCase();
  const isImage = mime.startsWith('image/');
  const isInlineFrame = mime.includes('pdf') || mime.startsWith('text/');

  return (
    <Modal
      isOpen={Boolean(attachment)}
      onClose={onClose}
      className="max-w-4xl flex flex-col max-h-[90vh]"
      data-testid="asset-document-preview-modal"
    >
      <div className="flex items-center justify-between border-b border-border pb-3 shrink-0">
        <div className="min-w-0 pr-4">
          <h3 className="text-sm font-semibold text-foreground truncate">
            {attachment?.file_name}
          </h3>
          {attachment?.category && (
            <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
              {attachment.category}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close preview"
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-auto py-4 flex items-center justify-center min-h-[380px]">
        {isLoading ? (
          <p className="text-xs font-mono text-muted-foreground animate-pulse">
            Loading document preview...
          </p>
        ) : error ? (
          <Alert type="error" title="Preview Error">
            {error}
          </Alert>
        ) : previewUrl ? (
          isImage ? (
            <img
              src={previewUrl}
              alt={attachment?.file_name}
              className="max-h-[68vh] max-w-full rounded object-contain border border-border"
            />
          ) : isInlineFrame ? (
            <iframe
              src={previewUrl}
              title={attachment?.file_name}
              className="w-full h-[68vh] rounded border border-border bg-background"
            />
          ) : (
            <div className="text-center space-y-3 py-8">
              <FileText className="mx-auto h-10 w-10 text-muted-foreground/60" />
              <p className="text-sm font-medium text-foreground">
                Inline preview is not available for this file type.
              </p>
              {attachment && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  leftIcon={<Download className="h-3.5 w-3.5" />}
                  onClick={() => onDownload(attachment)}
                >
                  Download {attachment.file_name}
                </Button>
              )}
            </div>
          )
        ) : null}
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-border pt-3 shrink-0">
        {attachment && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<Download className="h-3.5 w-3.5" />}
            onClick={() => onDownload(attachment)}
          >
            Download
          </Button>
        )}
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </Modal>
  );
};

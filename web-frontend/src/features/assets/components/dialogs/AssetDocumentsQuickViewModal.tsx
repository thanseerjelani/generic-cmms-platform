/**
 * Quick document viewer opened from Assets Master list Actions.
 * Lists attached docs and opens the existing in-app preview modal.
 */

import React, { useState } from 'react';
import { Download, Eye, FileText, X } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { AssetDocumentPreviewModal } from '@/features/assets/components/dialogs/AssetDocumentPreviewModal';
import { useAssetDocumentsQuery } from '@/features/assets/hooks/useAssetDocuments';
import type { AssetAttachment, AssetListItem } from '@/features/assets/types/asset.types';
import { assetsApi } from '@/lib/api/assets.api';

export interface AssetDocumentsQuickViewModalProps {
  asset: AssetListItem | null;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export const AssetDocumentsQuickViewModal: React.FC<AssetDocumentsQuickViewModalProps> = ({
  asset,
  onClose,
}) => {
  const [docToPreview, setDocToPreview] = useState<AssetAttachment | null>(null);
  const { data: documents = [], isLoading, isError, error, refetch } = useAssetDocumentsQuery(
    asset?.id,
    Boolean(asset)
  );

  const handleDownload = async (doc: AssetAttachment) => {
    if (!asset) return;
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
      // Keep list modal quiet on download failure.
    }
  };

  return (
    <>
      <Modal
        isOpen={Boolean(asset)}
        onClose={onClose}
        className="max-w-lg"
        data-testid="asset-documents-quick-view-modal"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-foreground">
              Asset Documents
            </h2>
            {asset && (
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                <span className="font-mono text-primary">{asset.asset_code}</span>
                {' · '}
                {asset.name}
              </p>
            )}
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="mt-4">
          {isLoading && (
            <div className="space-y-2 py-4">
              <div className="h-10 animate-pulse rounded-md bg-muted/60" />
              <div className="h-10 animate-pulse rounded-md bg-muted/60" />
            </div>
          )}

          {isError && (
            <Alert type="error" title="Unable to load documents">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{error?.message || 'Could not retrieve document attachments.'}</span>
                <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
                  Retry
                </Button>
              </div>
            </Alert>
          )}

          {!isLoading && !isError && documents.length === 0 && (
            <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center">
              <FileText className="mx-auto h-8 w-8 text-muted-foreground/50" />
              <p className="mt-2 text-sm font-medium text-foreground">No documents attached</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Upload documents from the asset detail or edit page.
              </p>
            </div>
          )}

          {!isLoading && !isError && documents.length > 0 && (
            <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border">
              {documents.map((doc) => (
                <li
                  key={doc.id}
                  className="flex items-center justify-between gap-3 bg-card px-3 py-2.5"
                  data-testid={`quick-view-doc-${doc.id}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-foreground">
                      {doc.file_name}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                      {formatBytes(doc.file_size_bytes)}
                      {doc.category ? ` · ${doc.category}` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDocToPreview(doc)}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
                      title="View document"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      View
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownload(doc)}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
                      title="Download file"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Modal>

      {asset && (
        <AssetDocumentPreviewModal
          assetId={asset.id}
          attachment={docToPreview}
          onClose={() => setDocToPreview(null)}
          onDownload={(doc) => void handleDownload(doc)}
        />
      )}
    </>
  );
};

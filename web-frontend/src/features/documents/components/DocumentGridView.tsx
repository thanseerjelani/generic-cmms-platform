/**
 * Responsive Grid View for Documents when the Grid toggle is selected.
 */

import React from 'react';
import {
  Building2,
  Calendar,
  Download,
  Edit3,
  Eye,
  FileText,
  Trash2,
  Truck,
  User,
  Users,
} from 'lucide-react';

import { Tooltip } from '@/components/ui/Tooltip';
import type { DocumentItem } from '@/features/documents/types/document.types';
import {
  formatDocumentDate,
  formatFileSize,
  getDocumentTypeBadgeClasses,
} from '@/features/documents/utils/document.utils';

export interface DocumentGridViewProps {
  documents: DocumentItem[];
  canUpdate: boolean;
  canDelete: boolean;
  canDownload?: boolean;
  downloadingId: string | null;
  onDownload: (doc: DocumentItem) => void;
  onView: (doc: DocumentItem) => void;
  onEdit: (doc: DocumentItem) => void;
  onDelete: (doc: DocumentItem) => void;
}

export const DocumentGridView: React.FC<DocumentGridViewProps> = ({
  documents,
  canUpdate,
  canDelete,
  canDownload = true,
  downloadingId,
  onDownload,
  onView,
  onEdit,
  onDelete,
}) => {
  return (
    <div
      className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3"
      data-testid="documents-grid-view"
    >
      {documents.map((doc) => {
        const isDownloading = downloadingId === doc.id;
        const assetNames = doc.related_assets.map((a) => a.name).join(', ');

        return (
          <div
            key={doc.id}
            data-testid={`document-card-${doc.id}`}
            className="flex flex-col justify-between rounded-lg border border-border bg-card p-4 shadow-card transition-all hover:shadow-card-hover"
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-info/20 bg-info/10 text-info">
                  <FileText className="h-4 w-4" aria-hidden="true" />
                </div>
                <span
                  className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${getDocumentTypeBadgeClasses(
                    doc.document_type
                  )}`}
                >
                  {doc.document_type}
                </span>
              </div>

              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => onView(doc)}
                  className="line-clamp-2 text-left text-sm font-semibold text-foreground hover:text-primary focus-visible:outline-none focus-visible:underline"
                >
                  {doc.title}
                </button>
                {doc.description && (
                  <p className="line-clamp-2 text-xs text-muted-foreground">{doc.description}</p>
                )}
              </div>

              <div className="space-y-1 text-xs text-muted-foreground">
                {assetNames && (
                  <div className="flex items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{assetNames}</span>
                  </div>
                )}
                {doc.assigned_user_name && (
                  <div className="flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{doc.assigned_user_name}</span>
                  </div>
                )}
                {doc.vendor_name && (
                  <div className="flex items-center gap-1.5">
                    <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{doc.vendor_name}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
              <div className="space-y-0.5 text-[11px] text-muted-foreground">
                <div className="flex items-center gap-1.5 font-mono tabular-nums">
                  <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{formatDocumentDate(doc.created_at)}</span>
                  <span className="text-border">•</span>
                  <span>{formatFileSize(doc.file_size_bytes)}</span>
                </div>
                {doc.uploaded_by_name && (
                  <div className="flex items-center gap-1.5">
                    <User className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{doc.uploaded_by_name}</span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1">
                <Tooltip title="Preview">
                  <button
                    type="button"
                    onClick={() => onView(doc)}
                    aria-label={`Preview ${doc.title}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Eye className="h-3.5 w-3.5" />
                  </button>
                </Tooltip>
                {canDownload && (
                  <Tooltip title="Download">
                    <button
                      type="button"
                      onClick={() => onDownload(doc)}
                      disabled={isDownloading}
                      aria-label={`Download ${doc.title}`}
                      data-testid={`document-download-btn-${doc.id}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                )}
                {canUpdate && (
                  <Tooltip title="Edit">
                    <button
                      type="button"
                      onClick={() => onEdit(doc)}
                      aria-label={`Edit ${doc.title}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                )}
                {canDelete && (
                  <Tooltip title="Delete">
                    <button
                      type="button"
                      onClick={() => onDelete(doc)}
                      aria-label={`Delete ${doc.title}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

/**
 * Card-row List View for Documents matching the Adaptive Telemetry reference layout.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Calendar,
  Download,
  Edit3,
  Eye,
  FileText,
  MoreVertical,
  Trash2,
  User,
  Users,
} from 'lucide-react';

import type { DocumentItem } from '@/features/documents/types/document.types';
import {
  formatDocumentDate,
  getDocumentTypeBadgeClasses,
} from '@/features/documents/utils/document.utils';

export interface DocumentListViewProps {
  documents: DocumentItem[];
  canUpdate: boolean;
  canDelete: boolean;
  downloadingId: string | null;
  onDownload: (doc: DocumentItem) => void;
  onView: (doc: DocumentItem) => void;
  onEdit: (doc: DocumentItem) => void;
  onDelete: (doc: DocumentItem) => void;
}

export const DocumentListView: React.FC<DocumentListViewProps> = ({
  documents,
  canUpdate,
  canDelete,
  downloadingId,
  onDownload,
  onView,
  onEdit,
  onDelete,
}) => {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenuId) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    const handleMouseDown = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [openMenuId]);

  return (
    <div className="space-y-2.5" data-testid="documents-list-view">
      {documents.map((doc) => {
        const isMenuOpen = openMenuId === doc.id;
        const isDownloading = downloadingId === doc.id;
        const assetNames = doc.related_assets.map((a) => a.name).join(', ');

        return (
          <div
            key={doc.id}
            data-testid={`document-row-${doc.id}`}
            className="flex flex-col gap-3 rounded-lg border border-border bg-card px-4 py-3.5 shadow-card transition-all hover:shadow-card-hover sm:flex-row sm:items-center sm:justify-between"
          >
            {/* Left: Icon + Title + Type Badge + Relation Metadata */}
            <div className="flex min-w-0 flex-1 items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-info/20 bg-info/10 text-info">
                <FileText className="h-4 w-4" aria-hidden="true" />
              </div>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onView(doc)}
                    className="truncate text-left text-sm font-semibold text-foreground hover:text-primary focus-visible:outline-none focus-visible:underline"
                  >
                    {doc.title}
                  </button>
                  <span
                    className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide ${getDocumentTypeBadgeClasses(
                      doc.document_type
                    )}`}
                  >
                    {doc.document_type}
                  </span>
                </div>

                {assetNames && (
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{assetNames}</span>
                  </div>
                )}

                {doc.assigned_user_name && (
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{doc.assigned_user_name}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Date + Uploader + Download + Overflow Menu */}
            <div className="flex items-center justify-between gap-3 sm:justify-end shrink-0">
              <div className="flex flex-col items-start sm:items-end text-xs text-muted-foreground space-y-0.5">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                  <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {formatDocumentDate(doc.created_at)}
                </span>
                {doc.uploaded_by_name && (
                  <span className="inline-flex items-center gap-1.5 text-[11px]">
                    <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {doc.uploaded_by_name}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onView(doc)}
                  title="Preview document"
                  aria-label={`Preview ${doc.title}`}
                  data-testid={`document-view-btn-${doc.id}`}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Eye className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() => onDownload(doc)}
                  disabled={isDownloading}
                  title="Download document"
                  aria-label={`Download ${doc.title}`}
                  data-testid={`document-download-btn-${doc.id}`}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {isDownloading ? (
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                </button>

                <div
                  className="relative"
                  ref={isMenuOpen ? menuContainerRef : undefined}
                >
                  <button
                    type="button"
                    onClick={() => setOpenMenuId(isMenuOpen ? null : doc.id)}
                    aria-label={`More actions for ${doc.title}`}
                    aria-expanded={isMenuOpen}
                    aria-haspopup="menu"
                    data-testid={`document-menu-btn-${doc.id}`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </button>

                  {isMenuOpen && (
                    <div
                      role="menu"
                      data-testid={`document-menu-${doc.id}`}
                      className="absolute right-0 top-full z-30 mt-1 w-44 animate-fade-in-fast rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-card-elevated"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuId(null);
                          onView(doc);
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-foreground transition-colors hover:bg-muted"
                      >
                        <Eye className="h-3.5 w-3.5 text-muted-foreground" />
                        View Details
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuId(null);
                          onDownload(doc);
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-foreground transition-colors hover:bg-muted"
                      >
                        <Download className="h-3.5 w-3.5 text-muted-foreground" />
                        Download
                      </button>
                      {canUpdate && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null);
                            onEdit(doc);
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-foreground transition-colors hover:bg-muted"
                        >
                          <Edit3 className="h-3.5 w-3.5 text-muted-foreground" />
                          Edit Document
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null);
                            onDelete(doc);
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-destructive transition-colors hover:bg-destructive/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

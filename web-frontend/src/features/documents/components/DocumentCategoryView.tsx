/**
 * Category View for Documents: Groups loaded documents by document_type
 * (e.g. PDF, XLSX, DOCX, CSV, etc.) matching Asset Master's Category View pattern.
 */

import React, { useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  Edit3,
  Eye,
  Tag,
  Trash2,
  Truck,
  Users,
} from 'lucide-react';

import { Tooltip } from '@/components/ui/Tooltip';

import { Button } from '@/components/ui/Button';
import type { DocumentItem } from '@/features/documents/types/document.types';
import {
  formatDocumentDate,
  formatFileSize,
  getDocumentTypeBadgeClasses,
} from '@/features/documents/utils/document.utils';

export interface DocumentCategoryViewProps {
  documents: DocumentItem[];
  totalMatching: number;
  canUpdate: boolean;
  canDelete: boolean;
  canDownload?: boolean;
  downloadingId: string | null;
  onDownload: (doc: DocumentItem) => void;
  onView: (doc: DocumentItem) => void;
  onEdit: (doc: DocumentItem) => void;
  onDelete: (doc: DocumentItem) => void;
}

interface DocumentTypeGroup {
  type: string;
  items: DocumentItem[];
}

export const DocumentCategoryView: React.FC<DocumentCategoryViewProps> = ({
  documents,
  totalMatching,
  canUpdate,
  canDelete,
  canDownload = true,
  downloadingId,
  onDownload,
  onView,
  onEdit,
  onDelete,
}) => {
  const groups = useMemo<DocumentTypeGroup[]>(() => {
    const map = new Map<string, DocumentItem[]>();
    for (const doc of documents) {
      const key = (doc.document_type || 'OTHER').toUpperCase();
      const existing = map.get(key);
      if (existing) {
        existing.push(doc);
      } else {
        map.set(key, [doc]);
      }
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([type, items]) => ({ type, items }));
  }, [documents]);

  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(() => new Set());
  const isPaginated = totalMatching > documents.length;

  const toggleGroup = (key: string) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const expandAll = () => setCollapsedKeys(new Set());
  const collapseAll = () => setCollapsedKeys(new Set(groups.map((g) => g.type)));

  return (
    <div className="space-y-3" data-testid="documents-category-view">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-sm font-semibold text-foreground">Document Types</h2>
          <p className="text-xs text-muted-foreground">
            {isPaginated
              ? `Grouped view of ${documents.length} loaded documents on this page (${totalMatching.toLocaleString()} total matching).`
              : 'Documents organized by document type.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={expandAll}
            leftIcon={<ChevronsUpDown className="h-3.5 w-3.5" />}
            data-testid="doc-category-expand-all-btn"
          >
            Expand All
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={collapseAll}
            leftIcon={<ChevronsDownUp className="h-3.5 w-3.5" />}
            data-testid="doc-category-collapse-all-btn"
          >
            Collapse All
          </Button>
        </div>
      </div>

      <div className="space-y-2.5">
        {groups.map((group) => {
          const isExpanded = !collapsedKeys.has(group.type);

          return (
            <div
              key={group.type}
              data-testid={`doc-category-group-${group.type}`}
              className="overflow-hidden rounded-lg border border-border bg-card shadow-card"
            >
              <button
                type="button"
                onClick={() => toggleGroup(group.type)}
                aria-expanded={isExpanded}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {isExpanded ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}

                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
                    <Tag className="h-4 w-4" aria-hidden="true" />
                  </div>

                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide ${getDocumentTypeBadgeClasses(
                        group.type
                      )}`}
                    >
                      {group.type}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2 text-xs">
                  <span className="rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-foreground">
                    {group.items.length}{' '}
                    {isPaginated
                      ? 'on page'
                      : group.items.length === 1
                        ? 'document'
                        : 'documents'}
                  </span>
                </div>
              </button>

              {isExpanded && (
                <div className="divide-y divide-border/70 border-t border-border bg-background/40">
                  {group.items.map((doc) => {
                    const isDownloading = downloadingId === doc.id;
                    const assetNames = doc.related_assets.map((a) => a.name).join(', ');

                    return (
                      <div
                        key={doc.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-muted/30"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <button
                            type="button"
                            onClick={() => onView(doc)}
                            className="truncate text-left font-semibold text-foreground hover:text-primary focus-visible:outline-none focus-visible:underline"
                          >
                            {doc.title}
                          </button>

                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                            {assetNames && (
                              <span className="inline-flex items-center gap-1">
                                <Building2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span className="truncate max-w-[200px]">{assetNames}</span>
                              </span>
                            )}
                            {doc.assigned_user_name && (
                              <span className="inline-flex items-center gap-1">
                                <Users className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>{doc.assigned_user_name}</span>
                              </span>
                            )}
                            {doc.vendor_name && (
                              <span className="inline-flex items-center gap-1">
                                <Truck className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>{doc.vendor_name}</span>
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                              <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                              {formatDocumentDate(doc.created_at)}
                            </span>
                            <span className="font-mono tabular-nums">
                              {formatFileSize(doc.file_size_bytes)}
                            </span>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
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
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-destructive hover:bg-destructive/10"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </Tooltip>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

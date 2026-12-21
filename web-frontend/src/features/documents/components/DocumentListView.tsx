/**
 * Table View for Documents with sticky header, internal scrolling, and docked pagination.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Building2,
  Calendar,
  Download,
  Edit3,
  Eye,
  MoreVertical,
  Trash2,
  Truck,
  User,
  Users,
} from 'lucide-react';

import {
  SortableTableHeader,
  sortTableItems,
  type SortDirection,
} from '@/components/ui/TablePagination';
import { Tooltip } from '@/components/ui/Tooltip';

import type { DocumentItem } from '@/features/documents/types/document.types';
import {
  formatDocumentDate,
  getDocumentTypeBadgeClasses,
} from '@/features/documents/utils/document.utils';

export interface DocumentListViewProps {
  documents: DocumentItem[];
  page?: number;
  pageSize?: number;
  canUpdate: boolean;
  canDelete: boolean;
  canDownload?: boolean;
  downloadingId: string | null;
  onDownload: (doc: DocumentItem) => void;
  onView: (doc: DocumentItem) => void;
  onEdit: (doc: DocumentItem) => void;
  onDelete: (doc: DocumentItem) => void;
  paginationFooter?: React.ReactNode;
}

export const DocumentListView: React.FC<DocumentListViewProps> = ({
  documents,
  page = 1,
  pageSize = 10,
  canUpdate,
  canDelete,
  canDownload = true,
  downloadingId,
  onDownload,
  onView,
  onEdit,
  onDelete,
  paginationFooter,
}) => {
  const [openMenu, setOpenMenu] = useState<{
    doc: DocumentItem;
    top: number;
    right: number;
    openUpward: boolean;
  } | null>(null);
  const [sortField, setSortField] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const sortedDocuments = useMemo(
    () =>
      sortTableItems(documents, sortField, sortDir, {
        title: (d) => d.title,
        document_type: (d) => d.document_type,
        related_assets: (d) => d.related_assets.map((a) => a.name).join(', '),
        assigned_user_name: (d) => d.assigned_user_name ?? '',
        vendor_name: (d) => d.vendor_name ?? '',
        created_at: (d) => d.created_at,
      }),
    [documents, sortField, sortDir],
  );

  useEffect(() => {
    if (!openMenu) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        (!menuButtonRef.current || !menuButtonRef.current.contains(target))
      ) {
        setOpenMenu(null);
      }
    };
    const handleScrollOrResize = () => {
      setOpenMenu(null);
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [openMenu]);

  return (
    <div
      className="rounded-md border border-border bg-card overflow-hidden"
      data-testid="documents-list-view"
    >
      <div className="overflow-x-auto">
        <div className="max-h-[500px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-border bg-card font-mono text-[11px] font-semibold text-muted-foreground uppercase">
              <tr>
                <th className="w-14 whitespace-nowrap px-4 py-3 bg-card">Sl No</th>
                <th className="min-w-[12rem] px-4 py-3 bg-card">
                  <SortableTableHeader
                    label="Document"
                    active={sortField === 'title'}
                    direction={sortDir}
                    onSort={() => handleSort('title')}
                  />
                </th>
                <th className="whitespace-nowrap px-4 py-3 bg-card">
                  <SortableTableHeader
                    label="Doc Type"
                    active={sortField === 'document_type'}
                    direction={sortDir}
                    onSort={() => handleSort('document_type')}
                  />
                </th>
                <th className="min-w-[10rem] px-4 py-3 bg-card">
                  <SortableTableHeader
                    label="Related Assets"
                    active={sortField === 'related_assets'}
                    direction={sortDir}
                    onSort={() => handleSort('related_assets')}
                  />
                </th>
                <th className="whitespace-nowrap px-4 py-3 bg-card">
                  <SortableTableHeader
                    label="Assigned To"
                    active={sortField === 'assigned_user_name'}
                    direction={sortDir}
                    onSort={() => handleSort('assigned_user_name')}
                  />
                </th>
                <th className="whitespace-nowrap px-4 py-3 bg-card">
                  <SortableTableHeader
                    label="Vendor"
                    active={sortField === 'vendor_name'}
                    direction={sortDir}
                    onSort={() => handleSort('vendor_name')}
                  />
                </th>
                <th className="whitespace-nowrap px-4 py-3 bg-card">
                  <SortableTableHeader
                    label="Uploaded"
                    active={sortField === 'created_at'}
                    direction={sortDir}
                    onSort={() => handleSort('created_at')}
                  />
                </th>
                <th className="w-px whitespace-nowrap px-4 py-3 bg-card text-left">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sortedDocuments.map((doc, index) => {
                const isMenuOpen = openMenu?.doc.id === doc.id;
                const isDownloading = downloadingId === doc.id;
                const assetNames = doc.related_assets.map((a) => a.name).join(', ');
                const hasMoreActions = canUpdate || canDelete;

                return (
                  <tr
                    key={doc.id}
                    data-testid={`document-row-${doc.id}`}
                    className="hover:bg-muted/30 transition-colors"
                  >
                    <td className="px-4 py-3 font-mono text-muted-foreground">
                      {(page - 1) * pageSize + index + 1}
                    </td>

                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onView(doc)}
                        className="truncate text-left font-semibold text-foreground hover:text-primary focus-visible:outline-none focus-visible:underline"
                      >
                        {doc.title}
                      </button>
                    </td>

                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide ${getDocumentTypeBadgeClasses(
                          doc.document_type
                        )}`}
                      >
                        {doc.document_type}
                      </span>
                    </td>

                    <td className="px-4 py-3 text-muted-foreground">
                      {assetNames ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate max-w-[200px]">{assetNames}</span>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>

                    <td className="px-4 py-3 text-muted-foreground">
                      {doc.assigned_user_name ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{doc.assigned_user_name}</span>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>

                    <td className="px-4 py-3 text-muted-foreground">
                      {doc.vendor_name ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{doc.vendor_name}</span>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>

                    <td className="px-4 py-3 text-muted-foreground">
                      <div className="flex flex-col space-y-0.5">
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
                    </td>

                    <td className="w-px whitespace-nowrap px-4 py-3 text-left">
                      <div className="inline-flex items-center justify-start gap-1.5">
                        <Tooltip title="View document">
                          <button
                            type="button"
                            onClick={() => onView(doc)}
                            aria-label={`View ${doc.title}`}
                            data-testid={`document-view-btn-${doc.id}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                        </Tooltip>

                        {canDownload && (
                          <Tooltip title="Download document">
                            <button
                              type="button"
                              onClick={() => onDownload(doc)}
                              disabled={isDownloading}
                              aria-label={`Download ${doc.title}`}
                              data-testid={`document-download-btn-${doc.id}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {isDownloading ? (
                                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                              ) : (
                                <Download className="h-4 w-4" />
                              )}
                            </button>
                          </Tooltip>
                        )}

                        {hasMoreActions && (
                          <Tooltip title="More actions">
                            <button
                              type="button"
                              ref={isMenuOpen ? menuButtonRef : undefined}
                              onClick={(e) => {
                                if (isMenuOpen) {
                                  setOpenMenu(null);
                                  return;
                                }
                                const rect = e.currentTarget.getBoundingClientRect();
                                const openUpward = rect.bottom + 96 > window.innerHeight;
                                setOpenMenu({
                                  doc,
                                  top: openUpward ? rect.top - 4 : rect.bottom + 4,
                                  right: Math.max(8, window.innerWidth - rect.right),
                                  openUpward,
                                });
                              }}
                              aria-label={`More actions for ${doc.title}`}
                              aria-expanded={isMenuOpen}
                              aria-haspopup="menu"
                              data-testid={`document-menu-btn-${doc.id}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </button>
                          </Tooltip>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {openMenu &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-testid={`document-menu-${openMenu.doc.id}`}
            style={{
              position: 'fixed',
              top: openMenu.top,
              right: openMenu.right,
              transform: openMenu.openUpward ? 'translateY(-100%)' : undefined,
            }}
            className="z-50 w-44 origin-top animate-dropdown-in rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-card-elevated"
          >
            {canUpdate && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = openMenu.doc;
                  setOpenMenu(null);
                  onEdit(target);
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
                  const target = openMenu.doc;
                  setOpenMenu(null);
                  onDelete(target);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-destructive transition-colors hover:bg-destructive/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            )}
          </div>,
          document.body,
        )}

      {paginationFooter}
    </div>
  );
};

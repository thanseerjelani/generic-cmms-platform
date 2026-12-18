/**
 * DocumentsPage — Orchestrator for the Document Management module.
 * Coordinates:
 * - Page action bar (Refresh, Upload Document)
 * - Backend-aggregated 5-card KPI Summary strip & card visibility selector
 * - Search bar, collapsible Filter panel, and List/Grid view toggle
 * - Document cards (List & Grid views) and pagination
 * - Upload (single & multi-file), Edit, Detail, and ConfirmDialog delete workflows
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Plus,
  RefreshCw,
} from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { TablePagination } from '@/components/ui/TablePagination';
import { DocumentCategoryView } from '@/features/documents/components/DocumentCategoryView';
import { DocumentGridView } from '@/features/documents/components/DocumentGridView';
import { DocumentListView } from '@/features/documents/components/DocumentListView';
import { DocumentSummaryCards } from '@/features/documents/components/DocumentSummaryCards';
import { DocumentToolbar } from '@/features/documents/components/DocumentToolbar';
import {
  DocumentViewSelector,
  type DocumentViewMode,
} from '@/features/documents/components/DocumentViewSelector';
import { DocumentDetailModal } from '@/features/documents/components/dialogs/DocumentDetailModal';
import { EditDocumentModal } from '@/features/documents/components/dialogs/EditDocumentModal';
import { UploadDocumentModal } from '@/features/documents/components/dialogs/UploadDocumentModal';
import { useDeleteDocumentMutation } from '@/features/documents/hooks/useDocumentMutations';
import { useDocumentVendorOptionsQuery } from '@/features/documents/hooks/useDocumentPickerOptions';
import {
  useDocumentsQuery,
  useDocumentSummaryQuery,
} from '@/features/documents/hooks/useDocumentsQuery';
import type {
  DocumentItem,
  DocumentScope,
  DocumentSummaryCardId,
} from '@/features/documents/types/document.types';
import {
  DEFAULT_VISIBLE_SUMMARY_CARDS,
  extractApiErrorMessage,
} from '@/features/documents/utils/document.utils';
import { documentsApi } from '@/lib/api/documents.api';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';

export function DocumentsPage() {
  const { user, hasPermission, hasAnyRole } = useAuthStore();
  const canCreate = hasPermission('documents.create');
  const canUpdate = hasPermission('documents.update');
  const canDelete = hasPermission('documents.delete');
  /** Technicians only see documents assigned to them and cannot download. */
  const isTechnicianScoped =
    hasAnyRole(['TECHNICIAN']) && !hasAnyRole(['ADMIN', 'MANAGER', 'SUPERVISOR']);
  const canDownload = !isTechnicianScoped;

  // Local UI state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [scope, setScope] = useState<DocumentScope | undefined>(undefined);
  const [visibleSummaryCards, setVisibleSummaryCards] = useState<DocumentSummaryCardId[]>(() => [
    ...DEFAULT_VISIBLE_SUMMARY_CARDS,
  ]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [viewMode, setViewMode] = useState<DocumentViewMode>('table');

  // Dialog & action state
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [viewingDocument, setViewingDocument] = useState<DocumentItem | null>(null);
  const [editingDocument, setEditingDocument] = useState<DocumentItem | null>(null);
  const [deletingDocument, setDeletingDocument] = useState<DocumentItem | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Debounce search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const queryParams = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      document_type: documentType || undefined,
      scope,
      page,
      page_size: pageSize,
      ...(isTechnicianScoped && user?.id ? { assigned_user_id: user.id } : {}),
    }),
    [debouncedSearch, documentType, scope, page, pageSize, isTechnicianScoped, user?.id]
  );

  const documentsQuery = useDocumentsQuery(queryParams);
  const summaryQuery = useDocumentSummaryQuery();
  const vendorsQuery = useDocumentVendorOptionsQuery(true);
  const deleteMutation = useDeleteDocumentMutation();

  const vendorNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const vendor of vendorsQuery.data ?? []) {
      map.set(vendor.id, vendor.name);
    }
    return map;
  }, [vendorsQuery.data]);

  const documents = useMemo(
    () =>
      (documentsQuery.data?.items ?? []).map((doc) => ({
        ...doc,
        vendor_name:
          doc.vendor_name ||
          (doc.vendor_id ? vendorNameById.get(doc.vendor_id) ?? null : null),
      })),
    [documentsQuery.data?.items, vendorNameById]
  );
  const total = documentsQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const hasActiveFilters = Boolean(documentType || scope);

  const handleToggleSummaryCard = useCallback((cardId: DocumentSummaryCardId) => {
    setVisibleSummaryCards((prev) => {
      if (prev.includes(cardId)) {
        if (prev.length <= 1) return prev;
        return prev.filter((id) => id !== cardId);
      }
      return [...prev, cardId];
    });
  }, []);

  const handleScopeSelect = useCallback((nextScope: DocumentScope | undefined) => {
    setScope(nextScope);
    setPage(1);
  }, []);

  const handleClearFilters = useCallback(() => {
    setDocumentType('');
    setScope(undefined);
    setPage(1);
  }, []);

  const handleRefresh = useCallback(() => {
    void documentsQuery.refetch();
    void summaryQuery.refetch();
  }, [documentsQuery, summaryQuery]);

  const handleDownload = useCallback(async (doc: DocumentItem) => {
    setDownloadingId(doc.id);
    try {
      const blob = await documentsApi.downloadDocument(doc.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = doc.file_name;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(extractApiErrorMessage(err, 'Failed to download document.'));
    } finally {
      setDownloadingId(null);
    }
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    if (!deletingDocument) return;
    try {
      await deleteMutation.mutateAsync(deletingDocument.id);
      toast.success('Document deleted successfully.');
      setDeletingDocument(null);
    } catch (err) {
      toast.error(extractApiErrorMessage(err, 'Failed to delete document.'));
    }
  }, [deleteMutation, deletingDocument]);

  return (
    <div className="space-y-5">
      {/* 5-Card KPI Summary Strip + Card Visibility Selector & Actions */}
      <DocumentSummaryCards
        summary={summaryQuery.data}
        isLoading={summaryQuery.isLoading}
        isError={summaryQuery.isError}
        error={summaryQuery.error}
        onRetry={() => void summaryQuery.refetch()}
        visibleCards={visibleSummaryCards}
        onToggleCard={handleToggleSummaryCard}
        activeScope={scope}
        onScopeSelect={handleScopeSelect}
        headerActions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Refresh
            </Button>
            {canCreate && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setUploadModalOpen(true)}
                leftIcon={<Plus className="h-4 w-4" />}
                data-testid="open-upload-document-btn"
              >
                Upload Document
              </Button>
            )}
          </div>
        }
      />

      {/* Search & Filters */}
      <DocumentToolbar
        search={searchInput}
        onSearchChange={setSearchInput}
        documentType={documentType}
        onDocumentTypeChange={(val) => {
          setDocumentType(val);
          setPage(1);
        }}
      />

      {/* List Query Error */}
      {documentsQuery.isError && (
        <Alert type="error" title="Unable to load documents" data-testid="documents-list-error">
          {extractApiErrorMessage(documentsQuery.error, 'An error occurred while loading documents.')}
        </Alert>
      )}

      {/* Documents Count & View Mode Selector */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-base font-bold text-foreground">
            Documents{' '}
            <span
              className="font-mono text-sm font-semibold tabular-nums text-muted-foreground"
              data-testid="documents-count-header"
            >
              ({documents.length} of {total.toLocaleString()})
            </span>
          </h2>
          {documentsQuery.isFetching && !documentsQuery.isLoading && (
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-primary">
              <RefreshCw className="h-3 w-3 animate-spin" />
              Updating
            </span>
          )}
        </div>

        <DocumentViewSelector value={viewMode} onChange={setViewMode} />
      </div>

      {/* Content Area */}
      {documentsQuery.isLoading && documents.length === 0 ? (
        <div className="space-y-2.5" data-testid="documents-loading-skeleton">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="flex h-[72px] items-center justify-between rounded-lg border border-border bg-card px-4 shadow-card"
            >
              <div className="flex items-center gap-3.5">
                <div className="h-10 w-10 animate-pulse rounded-lg bg-muted" />
                <div className="space-y-2">
                  <div className="h-4 w-48 animate-pulse rounded bg-muted" />
                  <div className="h-3 w-28 animate-pulse rounded bg-muted" />
                </div>
              </div>
              <div className="h-8 w-24 animate-pulse rounded bg-muted" />
            </div>
          ))}
        </div>
      ) : documents.length === 0 ? (
        <div
          data-testid="documents-empty-state"
          className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card px-6 py-12 text-center shadow-card"
        >
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <FileText className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="text-sm font-semibold text-foreground">No documents found</h3>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            {debouncedSearch || hasActiveFilters
              ? 'Try adjusting your search query or clearing active filters.'
              : isTechnicianScoped
                ? 'No documents have been assigned to you yet.'
                : 'Upload your first document or select multiple files to get started.'}
          </p>
          <div className="mt-4 flex items-center gap-2">
            {(debouncedSearch || hasActiveFilters) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchInput('');
                  handleClearFilters();
                }}
              >
                Reset Filters
              </Button>
            )}
            {canCreate && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setUploadModalOpen(true)}
              >
                Upload Document
              </Button>
            )}
          </div>
        </div>
      ) : viewMode === 'table' ? (
        <DocumentListView
          documents={documents}
          page={page}
          pageSize={pageSize}
          canUpdate={canUpdate}
          canDelete={canDelete}
          canDownload={canDownload}
          downloadingId={downloadingId}
          onDownload={handleDownload}
          onView={setViewingDocument}
          onEdit={setEditingDocument}
          onDelete={setDeletingDocument}
          paginationFooter={
            total > 0 ? (
              <TablePagination
                page={page}
                pageSize={pageSize}
                total={total}
                totalPages={totalPages}
                onPageChange={setPage}
                onPageSizeChange={(nextSize) => {
                  setPageSize(nextSize);
                  setPage(1);
                }}
                selectAriaLabel="Documents per page"
              />
            ) : undefined
          }
        />
      ) : viewMode === 'grid' ? (
        <div className="space-y-4">
          <DocumentGridView
            documents={documents}
            canUpdate={canUpdate}
            canDelete={canDelete}
            canDownload={canDownload}
            downloadingId={downloadingId}
            onDownload={handleDownload}
            onView={setViewingDocument}
            onEdit={setEditingDocument}
            onDelete={setDeletingDocument}
          />
          {total > 0 && (
            <div className="rounded-md border border-border bg-card overflow-hidden">
              <TablePagination
                page={page}
                pageSize={pageSize}
                total={total}
                totalPages={totalPages}
                onPageChange={setPage}
                onPageSizeChange={(nextSize) => {
                  setPageSize(nextSize);
                  setPage(1);
                }}
                selectAriaLabel="Documents per page"
              />
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <DocumentCategoryView
            documents={documents}
            totalMatching={total}
            canUpdate={canUpdate}
            canDelete={canDelete}
            canDownload={canDownload}
            downloadingId={downloadingId}
            onDownload={handleDownload}
            onView={setViewingDocument}
            onEdit={setEditingDocument}
            onDelete={setDeletingDocument}
          />
          {total > 0 && (
            <div className="rounded-md border border-border bg-card overflow-hidden">
              <TablePagination
                page={page}
                pageSize={pageSize}
                total={total}
                totalPages={totalPages}
                onPageChange={setPage}
                onPageSizeChange={(nextSize) => {
                  setPageSize(nextSize);
                  setPage(1);
                }}
                selectAriaLabel="Documents per page"
              />
            </div>
          )}
        </div>
      )}

      {/* Dialogs */}
      <UploadDocumentModal isOpen={uploadModalOpen} onClose={() => setUploadModalOpen(false)} />

      <DocumentDetailModal
        document={viewingDocument}
        canUpdate={canUpdate}
        canDownload={canDownload}
        onClose={() => setViewingDocument(null)}
        onDownload={handleDownload}
        onEdit={setEditingDocument}
      />

      <EditDocumentModal
        document={editingDocument}
        onClose={() => setEditingDocument(null)}
      />

      <ConfirmDialog
        isOpen={deletingDocument !== null}
        onClose={() => setDeletingDocument(null)}
        onConfirm={handleConfirmDelete}
        variant="destructive"
        title="Delete Document"
        description={
          deletingDocument
            ? `Are you sure you want to permanently delete "${deletingDocument.title}"? This action cannot be undone.`
            : undefined
        }
        confirmText="Delete Document"
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}

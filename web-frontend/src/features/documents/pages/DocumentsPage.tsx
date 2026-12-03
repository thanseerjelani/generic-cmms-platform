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
  ChevronLeft,
  ChevronRight,
  FileText,
  Plus,
  RefreshCw,
} from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DocumentGridView } from '@/features/documents/components/DocumentGridView';
import { DocumentListView } from '@/features/documents/components/DocumentListView';
import { DocumentSummaryCards } from '@/features/documents/components/DocumentSummaryCards';
import { DocumentToolbar } from '@/features/documents/components/DocumentToolbar';
import { DocumentDetailModal } from '@/features/documents/components/dialogs/DocumentDetailModal';
import { EditDocumentModal } from '@/features/documents/components/dialogs/EditDocumentModal';
import { UploadDocumentModal } from '@/features/documents/components/dialogs/UploadDocumentModal';
import { useDeleteDocumentMutation } from '@/features/documents/hooks/useDocumentMutations';
import {
  useDocumentAssetOptionsQuery,
  useDocumentUserOptionsQuery,
} from '@/features/documents/hooks/useDocumentPickerOptions';
import {
  useDocumentsQuery,
  useDocumentSummaryQuery,
} from '@/features/documents/hooks/useDocumentsQuery';
import type {
  DocumentItem,
  DocumentScope,
  DocumentSummaryCardId,
  DocumentViewMode,
} from '@/features/documents/types/document.types';
import {
  DEFAULT_VISIBLE_SUMMARY_CARDS,
  extractApiErrorMessage,
} from '@/features/documents/utils/document.utils';
import { documentsApi } from '@/lib/api/documents.api';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';

export function DocumentsPage() {
  const { hasPermission } = useAuthStore();
  const canCreate = hasPermission('documents.create');
  const canUpdate = hasPermission('documents.update');
  const canDelete = hasPermission('documents.delete');

  // Local UI state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [documentType, setDocumentType] = useState('');
  const [assetId, setAssetId] = useState('');
  const [assignedUserId, setAssignedUserId] = useState('');
  const [scope, setScope] = useState<DocumentScope | undefined>(undefined);
  const [viewMode, setViewMode] = useState<DocumentViewMode>('list');
  const [visibleSummaryCards, setVisibleSummaryCards] = useState<DocumentSummaryCardId[]>(() => [
    ...DEFAULT_VISIBLE_SUMMARY_CARDS,
  ]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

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
      asset_id: assetId || undefined,
      assigned_user_id: assignedUserId || undefined,
      scope,
      page,
      page_size: pageSize,
    }),
    [debouncedSearch, documentType, assetId, assignedUserId, scope, page, pageSize]
  );

  const documentsQuery = useDocumentsQuery(queryParams);
  const summaryQuery = useDocumentSummaryQuery();
  const assetsPickerQuery = useDocumentAssetOptionsQuery(filtersOpen);
  const usersPickerQuery = useDocumentUserOptionsQuery(filtersOpen);
  const deleteMutation = useDeleteDocumentMutation();

  const documents = documentsQuery.data?.items ?? [];
  const total = documentsQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (documentType) count += 1;
    if (assetId) count += 1;
    if (assignedUserId) count += 1;
    if (scope) count += 1;
    return count;
  }, [documentType, assetId, assignedUserId, scope]);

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
    setAssetId('');
    setAssignedUserId('');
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
      {/* Page Header & Primary Actions */}
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          Manage organization documents, technical manuals, and linked asset records.
        </p>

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
      </div>

      {/* 5-Card KPI Summary Strip + Card Visibility Selector */}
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
      />

      {/* Search, Filters & View Mode Switcher */}
      <DocumentToolbar
        search={searchInput}
        onSearchChange={setSearchInput}
        filtersOpen={filtersOpen}
        onToggleFilters={() => setFiltersOpen((prev) => !prev)}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        documentType={documentType}
        onDocumentTypeChange={(val) => {
          setDocumentType(val);
          setPage(1);
        }}
        assetId={assetId}
        onAssetIdChange={(val) => {
          setAssetId(val);
          setPage(1);
        }}
        assignedUserId={assignedUserId}
        onAssignedUserIdChange={(val) => {
          setAssignedUserId(val);
          setPage(1);
        }}
        scope={scope}
        onScopeChange={handleScopeSelect}
        onClearFilters={handleClearFilters}
        activeFilterCount={activeFilterCount}
        assets={assetsPickerQuery.data ?? []}
        users={usersPickerQuery.data ?? []}
      />

      {/* List Query Error */}
      {documentsQuery.isError && (
        <Alert type="error" title="Unable to load documents" data-testid="documents-list-error">
          {extractApiErrorMessage(documentsQuery.error, 'An error occurred while loading documents.')}
        </Alert>
      )}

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
            {debouncedSearch || activeFilterCount > 0
              ? 'Try adjusting your search query or clearing active filters.'
              : 'Upload your first document or select multiple files to get started.'}
          </p>
          <div className="mt-4 flex items-center gap-2">
            {(debouncedSearch || activeFilterCount > 0) && (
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
      ) : (
        <>
          {viewMode === 'list' ? (
            <DocumentListView
              documents={documents}
              canUpdate={canUpdate}
              canDelete={canDelete}
              downloadingId={downloadingId}
              onDownload={handleDownload}
              onView={setViewingDocument}
              onEdit={setEditingDocument}
              onDelete={setDeletingDocument}
            />
          ) : (
            <DocumentGridView
              documents={documents}
              canUpdate={canUpdate}
              canDelete={canDelete}
              downloadingId={downloadingId}
              onDownload={handleDownload}
              onView={setViewingDocument}
              onEdit={setEditingDocument}
              onDelete={setDeletingDocument}
            />
          )}

          {/* Pagination */}
          {total > pageSize && (
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>Rows per page:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  aria-label="Documents per page"
                  className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                </select>
                <span className="font-mono tabular-nums">
                  ({total.toLocaleString()} total)
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  Page {page} of {totalPages}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1}
                    aria-label="Previous page"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page >= totalPages}
                    aria-label="Next page"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Dialogs */}
      <UploadDocumentModal isOpen={uploadModalOpen} onClose={() => setUploadModalOpen(false)} />

      <DocumentDetailModal
        document={viewingDocument}
        canUpdate={canUpdate}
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

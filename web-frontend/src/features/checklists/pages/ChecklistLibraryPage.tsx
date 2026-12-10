import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowUpDown,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Eye,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { checklistsApi } from '@/features/checklists/api/checklists.api';
import { AddCheckpointModal } from '@/features/checklists/components/dialogs/AddCheckpointModal';
import { CreateChecklistModal } from '@/features/checklists/components/dialogs/CreateChecklistModal';
import { EditChecklistModal } from '@/features/checklists/components/dialogs/EditChecklistModal';
import { PreviewChecklistModal } from '@/features/checklists/components/dialogs/PreviewChecklistModal';
import { ChecklistStatusBadge } from '@/features/checklists/components/TemplateStatusBadge';
import {
  useDeleteDraftChecklistMutation,
  usePublishVersionMutation,
  useRetireChecklistMutation,
} from '@/features/checklists/hooks/useChecklistMutations';
import { useChecklistsListQuery } from '@/features/checklists/hooks/useChecklistsQueries';
import type {
  ChecklistListParams,
  ChecklistSortBy,
  ChecklistSortDir,
  ChecklistSummary,
} from '@/features/checklists/types/checklist.types';
import {
  CHECKLIST_PERMISSIONS,
  extractChecklistApiError,
  formatChecklistTimestamp,
  triggerCsvDownload,
} from '@/features/checklists/utils/checklist.utils';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';

type ActiveFilter = 'active' | 'retired' | 'all';

function isSafeDraftDeletable(item: ChecklistSummary): boolean {
  return (
    item.is_active &&
    !item.is_system_seeded &&
    item.current_published_version_id === null &&
    item.status === 'DRAFT'
  );
}

export function ChecklistLibraryPage() {
  const user = useAuthStore((s) => s.user);

  const permissions = useMemo(
    () => new Set(user?.effective_permissions ?? []),
    [user?.effective_permissions]
  );

  const canCreate = permissions.has(CHECKLIST_PERMISSIONS.CREATE);
  const canUpdateDraft = permissions.has(CHECKLIST_PERMISSIONS.UPDATE_DRAFT);
  const canPublish = permissions.has(CHECKLIST_PERMISSIONS.PUBLISH);
  const canRetire = permissions.has(CHECKLIST_PERMISSIONS.RETIRE);

  // Filter, sort & pagination state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('active');
  const [sortBy, setSortBy] = useState<ChecklistSortBy>('created_at');
  const [sortDir, setSortDir] = useState<ChecklistSortDir>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Modal & dialog state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [previewTarget, setPreviewTarget] = useState<ChecklistSummary | null>(null);
  const [editTarget, setEditTarget] = useState<ChecklistSummary | null>(null);
  const [addCheckpointTarget, setAddCheckpointTarget] = useState<ChecklistSummary | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ChecklistSummary | null>(null);
  const [publishTarget, setPublishTarget] = useState<ChecklistSummary | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const queryParams = useMemo<ChecklistListParams>(() => {
    const params: ChecklistListParams = {
      page,
      page_size: pageSize,
      sort_by: sortBy,
      sort_dir: sortDir,
    };
    if (debouncedSearch) params.search = debouncedSearch;
    if (createdFrom) params.created_from = createdFrom;
    if (createdTo) params.created_to = createdTo;
    if (activeFilter === 'active') params.is_active = true;
    if (activeFilter === 'retired') params.is_active = false;
    return params;
  }, [page, pageSize, sortBy, sortDir, debouncedSearch, createdFrom, createdTo, activeFilter]);

  const listQuery = useChecklistsListQuery(queryParams);
  const deleteDraftMutation = useDeleteDraftChecklistMutation();
  const retireMutation = useRetireChecklistMutation();
  const publishMutation = usePublishVersionMutation();

  const items = listQuery.data?.items ?? [];
  const total = listQuery.data?.total ?? 0;
  const totalPages = Math.max(1, listQuery.data?.total_pages ?? 1);
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, total);

  const hasActiveFilters = Boolean(
    debouncedSearch || createdFrom || createdTo || activeFilter !== 'active'
  );

  const handleSort = (column: ChecklistSortBy) => {
    if (sortBy === column) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir(column === 'name' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const handleClearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setCreatedFrom('');
    setCreatedTo('');
    setActiveFilter('active');
    setPage(1);
  };

  const handleDownloadCsv = async () => {
    setIsExporting(true);
    try {
      const blob = await checklistsApi.exportChecklistsCsv({
        search: debouncedSearch || undefined,
        is_active:
          activeFilter === 'active' ? true : activeFilter === 'retired' ? false : undefined,
        created_from: createdFrom || undefined,
        created_to: createdTo || undefined,
        sort_by: sortBy,
        sort_dir: sortDir,
      });
      triggerCsvDownload(blob, 'checklists-export.csv');
      toast.success(
        'Matching checklists and checkpoints were exported to CSV.',
        'Export Downloaded'
      );
    } catch (err) {
      toast.error(
        extractChecklistApiError(err, 'Could not export checklists.'),
        'Export Failed'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    if (isSafeDraftDeletable(removeTarget)) {
      await deleteDraftMutation.mutateAsync(removeTarget.id);
    } else {
      await retireMutation.mutateAsync({ checklistId: removeTarget.id });
    }
    setRemoveTarget(null);
  };

  const handleConfirmPublish = async () => {
    if (!publishTarget?.active_draft_version_id) return;
    await publishMutation.mutateAsync({
      versionId: publishTarget.active_draft_version_id,
      checklistId: publishTarget.id,
    });
    setPublishTarget(null);
  };

  const canModifyItem = (item: ChecklistSummary): boolean => {
    if (!item.is_active) return false;
    if (item.active_draft_version_id) return canUpdateDraft;
    // Branching a draft from a published checklist requires create + update_draft
    return canUpdateDraft && canCreate;
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
            Checklist Library
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage standardized activity-based and organization-created preventive maintenance
            checklists.
          </p>
        </div>

        {canCreate && (
          <Button
            type="button"
            variant="primary"
            onClick={() => setIsCreateOpen(true)}
            data-testid="new-checklist-button"
          >
            <Plus className="h-4 w-4 mr-1.5" aria-hidden="true" />
            New Checklist
          </Button>
        )}
      </div>

      {/* Filter & Actions Toolbar */}
      <div className="rounded-lg border border-border bg-card p-4 shadow-card space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            {/* Search Input */}
            <div className="relative min-w-[240px] flex-1 max-w-md">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search name, code, or checkpoint..."
                aria-label="Search checklists by name, checkpoint code, or checkpoint description"
                className="w-full rounded-md border border-input bg-background pl-9 pr-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>

            {/* Created Date Range */}
            <div className="flex items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1.5">
              <label htmlFor="filter-created-from" className="sr-only">
                Created from
              </label>
              <input
                id="filter-created-from"
                type="date"
                value={createdFrom}
                onChange={(e) => {
                  setCreatedFrom(e.target.value);
                  setPage(1);
                }}
                aria-label="Created from date"
                className="bg-transparent font-mono text-xs text-foreground focus:outline-none"
              />
              <span className="text-xs text-muted-foreground">→</span>
              <label htmlFor="filter-created-to" className="sr-only">
                Created to
              </label>
              <input
                id="filter-created-to"
                type="date"
                value={createdTo}
                onChange={(e) => {
                  setCreatedTo(e.target.value);
                  setPage(1);
                }}
                aria-label="Created to date"
                className="bg-transparent font-mono text-xs text-foreground focus:outline-none"
              />
            </div>

            {/* Active / Retired Filter */}
            <select
              aria-label="Filter by lifecycle status"
              value={activeFilter}
              onChange={(e) => {
                setActiveFilter(e.target.value as ActiveFilter);
                setPage(1);
              }}
              className="rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            >
              <option value="active">Active</option>
              <option value="retired">Retired</option>
              <option value="all">All</option>
            </select>

            {hasActiveFilters && (
              <Button type="button" variant="ghost" size="sm" onClick={handleClearFilters}>
                <X className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                Clear
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDownloadCsv}
              isLoading={isExporting}
              disabled={listQuery.isLoading}
            >
              <Download className="h-4 w-4 mr-1.5" aria-hidden="true" />
              Download
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void listQuery.refetch()}
              disabled={listQuery.isFetching}
            >
              <RefreshCw
                className={`h-4 w-4 mr-1.5 ${listQuery.isFetching ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
        </div>
      </div>

      {/* Error State */}
      {listQuery.isError && (
        <Alert type="error" title="Could not load checklists">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {extractChecklistApiError(listQuery.error, 'Failed to load checklist library.')}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void listQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        </Alert>
      )}

      {/* Main Data Table Card */}
      <div className="rounded-lg border border-border bg-card shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="border-b border-border bg-muted/50 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="w-16 px-4 py-3 text-center">SL NO</th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => handleSort('name')}
                    className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
                  >
                    <span>Checklist Name</span>
                    <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </th>
                <th className="px-4 py-3">Description</th>
                <th className="w-36 px-4 py-3 text-center">
                  <button
                    type="button"
                    onClick={() => handleSort('checkpoint_count')}
                    className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
                  >
                    <span>Checkpoints</span>
                    <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </th>
                <th className="w-48 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => handleSort('created_at')}
                    className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
                  >
                    <span>Created At</span>
                    <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </th>
                <th className="w-44 px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {listQuery.isLoading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="px-4 py-4">
                      <div className="mx-auto h-4 w-6 rounded bg-muted" />
                    </td>
                    <td className="px-4 py-4">
                      <div className="h-4 w-48 rounded bg-muted" />
                    </td>
                    <td className="px-4 py-4">
                      <div className="h-4 w-64 rounded bg-muted" />
                    </td>
                    <td className="px-4 py-4">
                      <div className="mx-auto h-6 w-10 rounded bg-muted" />
                    </td>
                    <td className="px-4 py-4">
                      <div className="h-4 w-32 rounded bg-muted" />
                    </td>
                    <td className="px-4 py-4">
                      <div className="ml-auto h-6 w-28 rounded bg-muted" />
                    </td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center">
                    <div className="mx-auto flex max-w-md flex-col items-center gap-2">
                      <ClipboardList
                        className="h-8 w-8 text-muted-foreground/60"
                        aria-hidden="true"
                      />
                      <p className="text-sm font-medium text-foreground">
                        {hasActiveFilters
                          ? 'No checklists match your current filters.'
                          : 'No checklists available yet.'}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {hasActiveFilters
                          ? 'Try adjusting your search keywords or date range.'
                          : 'Create your first preventive maintenance checklist to get started.'}
                      </p>
                      {hasActiveFilters ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="mt-2"
                          onClick={handleClearFilters}
                        >
                          Clear Filters
                        </Button>
                      ) : (
                        canCreate && (
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            className="mt-2"
                            onClick={() => setIsCreateOpen(true)}
                          >
                            <Plus className="h-4 w-4 mr-1" aria-hidden="true" />
                            New Checklist
                          </Button>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                items.map((item, idx) => {
                  const serialNo = (page - 1) * pageSize + idx + 1;
                  const deletableDraft = isSafeDraftDeletable(item);
                  const editable = canModifyItem(item);
                  const hasPublishableDraft =
                    item.is_active && Boolean(item.active_draft_version_id) && canPublish;

                  return (
                    <tr
                      key={item.id}
                      className="bg-card hover:bg-muted/30 transition-colors"
                      data-testid={`checklist-row-${item.id}`}
                    >
                      <td className="px-4 py-3.5 text-center font-mono text-xs text-muted-foreground tabular-nums">
                        {serialNo}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-foreground">{item.name}</span>
                          {item.status !== 'PUBLISHED' && (
                            <ChecklistStatusBadge status={item.status} />
                          )}
                          {hasPublishableDraft && (
                            <button
                              type="button"
                              onClick={() => setPublishTarget(item)}
                              title={`Publish Draft v${item.active_draft_version_number}`}
                              className="inline-flex items-center gap-1 rounded-md border border-success/40 bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success hover:bg-success/20 transition-colors"
                            >
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              Publish
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-muted-foreground max-w-md">
                        <span className="line-clamp-2">{item.description || '—'}</span>
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <span
                          title={
                            item.status === 'PUBLISHED_WITH_DRAFT' &&
                            item.published_checkpoint_count !== null
                              ? `Draft: ${item.checkpoint_count} · Published: ${item.published_checkpoint_count}`
                              : `${item.checkpoint_count} checkpoints`
                          }
                          className="inline-flex min-w-[2.25rem] items-center justify-center rounded-md border border-info/30 bg-info/10 px-2.5 py-0.5 font-mono text-xs font-semibold text-info tabular-nums"
                        >
                          {item.checkpoint_count}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                        {formatChecklistTimestamp(item.created_at)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewTarget(item)}
                            aria-label={`Preview ${item.name}`}
                            title="Preview Checklist"
                            className="rounded-md p-1.5 text-info hover:bg-info/10 transition-colors"
                          >
                            <Eye className="h-4 w-4" />
                          </button>

                          {editable && (
                            <button
                              type="button"
                              onClick={() => setEditTarget(item)}
                              aria-label={`Edit ${item.name}`}
                              title="Edit Checklist"
                              className="rounded-md p-1.5 text-warning hover:bg-warning/10 transition-colors"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                          )}

                          {editable && (
                            <button
                              type="button"
                              onClick={() => setAddCheckpointTarget(item)}
                              aria-label={`Add checkpoint to ${item.name}`}
                              title="Add Checkpoint"
                              className="rounded-md p-1.5 text-success hover:bg-success/10 transition-colors"
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                          )}

                          {canRetire && item.is_active && (
                            <button
                              type="button"
                              onClick={() => setRemoveTarget(item)}
                              aria-label={
                                deletableDraft ? `Delete ${item.name}` : `Retire ${item.name}`
                              }
                              title={deletableDraft ? 'Delete Draft Checklist' : 'Retire Checklist'}
                              className="rounded-md p-1.5 text-destructive hover:bg-destructive/10 transition-colors"
                            >
                              {deletableDraft ? (
                                <Trash2 className="h-4 w-4" />
                              ) : (
                                <Archive className="h-4 w-4" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Server-Driven Pagination Footer */}
        <div className="flex flex-col gap-3 border-t border-border bg-muted/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="font-mono text-xs text-muted-foreground tabular-nums">
            {total === 0 ? '0 items' : `${rangeStart}–${rangeEnd} of ${total} items`}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || listQuery.isFetching}
                aria-label="Previous page"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="px-2 font-mono text-xs text-foreground tabular-nums">
                Page {page} of {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages || listQuery.isFetching}
                aria-label="Next page"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>

            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded-md border border-input bg-background px-2.5 py-1.5 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            >
              <option value={10}>10 / page</option>
              <option value={20}>20 / page</option>
              <option value={50}>50 / page</option>
            </select>
          </div>
        </div>
      </div>

      {/* 4 Reworked Modals */}
      <CreateChecklistModal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} />

      <PreviewChecklistModal
        checklist={previewTarget}
        onClose={() => setPreviewTarget(null)}
      />

      <EditChecklistModal
        checklist={editTarget}
        canPublish={canPublish}
        onClose={() => setEditTarget(null)}
      />

      <AddCheckpointModal
        checklist={addCheckpointTarget}
        onClose={() => setAddCheckpointTarget(null)}
      />

      {/* Safe Delete / Retire Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={handleConfirmRemove}
        title={
          removeTarget && isSafeDraftDeletable(removeTarget)
            ? 'Delete Draft Checklist?'
            : 'Retire Checklist?'
        }
        description={
          removeTarget && isSafeDraftDeletable(removeTarget)
            ? `Permanently delete the unpublished draft checklist "${removeTarget.name}"? This action cannot be undone.`
            : `Retire "${
                removeTarget?.name ?? ''
              }"? Historical published versions and downstream references will remain preserved and readable.`
        }
        confirmText={
          removeTarget && isSafeDraftDeletable(removeTarget)
            ? 'Delete Draft'
            : 'Retire Checklist'
        }
        variant={removeTarget && isSafeDraftDeletable(removeTarget) ? 'destructive' : 'warning'}
      />

      {/* Explicit Publish Draft Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(publishTarget)}
        onClose={() => setPublishTarget(null)}
        onConfirm={handleConfirmPublish}
        title="Publish Checklist Draft?"
        description={`Publish Draft v${
          publishTarget?.active_draft_version_number ?? ''
        } of "${
          publishTarget?.name ?? ''
        }"? Published versions are immutable and immediately available for PM assignments.`}
        confirmText="Publish"
        variant="primary"
      />
    </div>
  );
}

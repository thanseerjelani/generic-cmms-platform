/**
 * AssetListPage — Page orchestrator for MaintOps Asset Master (AM-4A).
 * Coordinates:
 * - Page header & top action toolbar (Refresh, Global Location, Selected, Export/Bulk placeholders, Add Asset)
 * - Backend-aggregated Summary Cards & card visibility selector
 * - Search bar & expandable V1 Filter Panel
 * - Five display modes (List, Grid, Category, Level, Location)
 * - Current Assets vs Archived tabs
 * - Selection reconciliation & server-side pagination
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { assetKeys } from '@/features/assets/api/assets.keys';
import { assetsApi } from '@/features/assets/api/assets.api';
import { AssetCategoryView } from '@/features/assets/components/AssetCategoryView';
import { AssetEmptyState } from '@/features/assets/components/AssetEmptyState';
import { AssetFilters } from '@/features/assets/components/AssetFilters';
import { AssetGridView } from '@/features/assets/components/AssetGridView';
import { AssetLevelView } from '@/features/assets/components/AssetLevelView';
import { AssetListView } from '@/features/assets/components/AssetListView';
import { AssetLocationView } from '@/features/assets/components/AssetLocationView';
import { AssetMasterToolbar } from '@/features/assets/components/AssetMasterToolbar';
import { AssetPaginationBar } from '@/features/assets/components/AssetPaginationBar';
import { AssetSearchBar } from '@/features/assets/components/AssetSearchBar';
import { AssetSelectionBar } from '@/features/assets/components/AssetSelectionBar';
import { AssetSummaryCards } from '@/features/assets/components/AssetSummaryCards';
import { AssetViewSelector } from '@/features/assets/components/AssetViewSelector';
import { AssetDocumentsQuickViewModal } from '@/features/assets/components/dialogs/AssetDocumentsQuickViewModal';
import { AssetExportModal } from '@/features/assets/components/dialogs/AssetExportModal';
import { useAssetCategoriesQuery } from '@/features/assets/hooks/useAssetCategories';
import { useAssetFilters } from '@/features/assets/hooks/useAssetFilters';
import { useAssetsQuery } from '@/features/assets/hooks/useAssets';
import { useAssetSummaryQuery } from '@/features/assets/hooks/useAssetSummary';
import {
  DEFAULT_VISIBLE_SUMMARY_CARDS,
  buildLocationIndex,
  extractApiErrorMessage,
} from '@/features/assets/utils/asset-view.utils';
import { useLocationTreeQuery } from '@/features/locations/hooks/useLocationTreeQuery';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import type {
  AssetListItem,
  CriticalityRating,
  SummaryCardId,
} from '@/features/assets/types/asset.types';

export function AssetListPage() {
  const navigate = useNavigate();
  const { hasPermission } = useAuthStore();
  const canReadAssets = hasPermission('assets.read');
  const canCreateAsset = hasPermission('assets.create');
  const canUpdateAsset = hasPermission('assets.update');
  const canArchiveAsset = hasPermission('assets.update');
  const canReadLocations = hasPermission('locations.read');

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [visibleSummaryCards, setVisibleSummaryCards] = useState<SummaryCardId[]>(() => [
    ...DEFAULT_VISIBLE_SUMMARY_CARDS,
  ]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [docsViewAsset, setDocsViewAsset] = useState<AssetListItem | null>(null);
  const [archiveSelectedDialogOpen, setArchiveSelectedDialogOpen] = useState(false);
  const [isArchivingSelected, setIsArchivingSelected] = useState(false);
  const [archiveSelectedResults, setArchiveSelectedResults] = useState<{
    successCount: number;
    failedAssets: { id: string; name?: string; code?: string; error: string }[];
  } | null>(null);

  const queryClient = useQueryClient();
  const filters = useAssetFilters({ initialPageSize: 10 });

  // Server-state queries (TanStack Query + AbortSignal)
  const assetsQuery = useAssetsQuery({ params: filters.listParams });
  const summaryQuery = useAssetSummaryQuery({ params: filters.summaryParams });
  const categoriesQuery = useAssetCategoriesQuery();
  const locationTreeQuery = useLocationTreeQuery({ enabled: canReadLocations });

  // Reconcile / clear selection whenever backend query context changes
  useEffect(() => {
    setSelectedIds(new Set());
  }, [filters.queryContextKey]);

  const items = useMemo(() => assetsQuery.data?.items ?? [], [assetsQuery.data?.items]);
  const total = assetsQuery.data?.total ?? 0;
  const totalPages = assetsQuery.data?.total_pages ?? 0;

  const locationIndex = useMemo(
    () => buildLocationIndex(locationTreeQuery.data),
    [locationTreeQuery.data]
  );

  const selectedLocationName = useMemo(() => {
    if (filters.locationSelection.mode !== 'location') return null;
    return locationIndex.get(filters.locationSelection.locationId)?.node.name ?? null;
  }, [filters.locationSelection, locationIndex]);

  const handleRefreshAll = useCallback(() => {
    void assetsQuery.refetch();
    void summaryQuery.refetch();
    void categoriesQuery.refetch();
    if (canReadLocations) {
      void locationTreeQuery.refetch();
    }
  }, [assetsQuery, summaryQuery, categoriesQuery, locationTreeQuery, canReadLocations]);

  const handleToggleSummaryCard = useCallback((cardId: SummaryCardId) => {
    setVisibleSummaryCards((prev) => {
      if (prev.includes(cardId)) {
        if (prev.length <= 1) return prev; // Keep at least 1 card visible
        return prev.filter((id) => id !== cardId);
      }
      return [...prev, cardId];
    });
  }, []);

  const handleCriticalityShortcut = useCallback(
    (rating: CriticalityRating) => {
      filters.setCriticality(filters.criticality === rating ? '' : rating);
    },
    [filters]
  );

  const handleToggleSelectAsset = useCallback((assetId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) {
        next.delete(assetId);
      } else {
        next.add(assetId);
      }
      return next;
    });
  }, []);

  const selectedOnPageCount = useMemo(() => {
    let count = 0;
    for (const item of items) {
      if (selectedIds.has(item.id)) count += 1;
    }
    return count;
  }, [items, selectedIds]);

  const handleToggleSelectAllPage = useCallback(() => {
    setSelectedIds((prev) => {
      const allSelected = items.length > 0 && items.every((item) => prev.has(item.id));
      const next = new Set(prev);
      if (allSelected) {
        for (const item of items) next.delete(item.id);
      } else {
        for (const item of items) next.add(item.id);
      }
      return next;
    });
  }, [items]);

  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setArchiveSelectedResults(null);
  }, []);

  const handleConfirmArchiveSelected = async () => {
    setIsArchivingSelected(true);
    let successCount = 0;
    const failed: { id: string; name?: string; code?: string; error: string }[] = [];
    const successfulIds: string[] = [];

    for (const id of Array.from(selectedIds)) {
      const item = items.find((i) => i.id === id);
      try {
        await assetsApi.archiveAsset(id);
        successCount += 1;
        successfulIds.push(id);
      } catch (err) {
        failed.push({
          id,
          name: item?.name,
          code: item?.asset_code,
          error: extractApiErrorMessage(err),
        });
      }
    }

    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const sid of successfulIds) next.delete(sid);
      return next;
    });

    await queryClient.invalidateQueries({ queryKey: assetKeys.all });

    setIsArchivingSelected(false);
    setArchiveSelectedDialogOpen(false);

    if (failed.length === 0) {
      toast.success(`Successfully archived ${successCount} asset(s).`);
      setArchiveSelectedResults(null);
    } else if (successCount > 0) {
      toast.warning(
        `Archived ${successCount} asset(s). ${failed.length} asset(s) could not be archived due to dependencies.`
      );
      setArchiveSelectedResults({ successCount, failedAssets: failed });
    } else {
      toast.error(
        `Could not archive selected assets. ${failed.map((f) => f.error).join(' ')}`
      );
      setArchiveSelectedResults({ successCount: 0, failedAssets: failed });
    }
  };

  const isRefreshing =
    (assetsQuery.isFetching && !assetsQuery.isLoading) ||
    (summaryQuery.isFetching && !summaryQuery.isLoading);

  return (
    <div className="space-y-5" data-testid="asset-master-page">
      {/* 1. Backend-Aggregated Summary Cards & Action Toolbar */}
      <AssetSummaryCards
        summary={summaryQuery.data}
        isLoading={summaryQuery.isLoading}
        isError={summaryQuery.isError}
        error={summaryQuery.error}
        onRetry={() => void summaryQuery.refetch()}
        visibleCards={visibleSummaryCards}
        onToggleCard={handleToggleSummaryCard}
        activeStatus={filters.status}
        activeCategoryFilter={filters.categoryFilter}
        activeCriticality={filters.criticality}
        archiveTab={filters.archiveTab}
        onCardClick={filters.applySummaryCardShortcut}
        onCriticalityClick={handleCriticalityShortcut}
        headerActions={
          <AssetMasterToolbar
            isRefreshing={isRefreshing}
            onRefresh={handleRefreshAll}
            locationTree={locationTreeQuery.data}
            isTreeLoading={locationTreeQuery.isLoading}
            isTreeError={locationTreeQuery.isError}
            canReadLocations={canReadLocations}
            locationSelection={filters.locationSelection}
            includeDescendantLocations={filters.includeDescendantLocations}
            onSelectLocation={filters.setLocationSelection}
            onToggleDescendantLocations={filters.setIncludeDescendantLocations}
            onClearLocation={filters.clearLocationSelection}
            selectedCount={selectedIds.size}
            onClearSelection={handleClearSelection}
            canExportAssets={canReadAssets}
            canCreateAsset={canCreateAsset}
            onAddAssetClick={() => navigate('/assets/new')}
            onExportClick={() => {
              if (canReadAssets) setExportModalOpen(true);
            }}
            onBulkUploadClick={() => {
              if (canCreateAsset) navigate('/assets/import');
            }}
          />
        }
      />

      {/* 3. Assets Toolbar: Count, Search, View Mode Selector, Archive Toggle & Expandable Filters */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-center gap-2 shrink-0">
            <h2 className="font-display text-base font-bold text-foreground">
              Assets{' '}
              <span
                className="font-mono text-sm font-semibold tabular-nums text-muted-foreground"
                data-testid="assets-count-header"
              >
                ({items.length} of {total.toLocaleString()})
              </span>
            </h2>
            {assetsQuery.isFetching && !assetsQuery.isLoading && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-primary">
                <RefreshCw className="h-3 w-3 animate-spin" />
                Updating
              </span>
            )}
          </div>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <AssetSearchBar
              searchInput={filters.searchInput}
              onSearchInputChange={filters.setSearchInput}
              onSearchSubmit={filters.submitSearchImmediately}
              onClearSearch={filters.clearSearch}
              isSearching={assetsQuery.isFetching}
              filtersOpen={filtersOpen}
              onToggleFilters={() => setFiltersOpen((prev) => !prev)}
              activeFilterCount={filters.activeOrdinaryFilterCount}
              className="w-full sm:w-auto sm:flex-1 sm:min-w-[240px] sm:max-w-md"
            />

            <AssetViewSelector value={filters.viewMode} onChange={filters.setViewMode} />

            {/* Current Assets vs Archived Toggle (matching Users & Invitations) */}
            <div
              role="tablist"
              aria-label="Asset archive status tabs"
              className="inline-flex rounded-md border border-border bg-muted/40 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={filters.archiveTab === 'current'}
                onClick={() => filters.setArchiveTab('current')}
                data-testid="tab-current-assets"
                className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filters.archiveTab === 'current'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Current Assets{summaryQuery.data ? ` (${summaryQuery.data.total_assets})` : ''}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filters.archiveTab === 'archived'}
                onClick={() => filters.setArchiveTab('archived')}
                data-testid="tab-archived-assets"
                className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filters.archiveTab === 'archived'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Archived{summaryQuery.data ? ` (${summaryQuery.data.archived_assets})` : ''}
              </button>
            </div>
          </div>
        </div>

        {filtersOpen && (
          <div className="rounded-lg border border-border bg-card p-3.5 shadow-card sm:p-4">
            <AssetFilters
              isOpen={filtersOpen}
              categories={categoriesQuery.data ?? []}
              isCategoriesLoading={categoriesQuery.isLoading}
              categoryFilter={filters.categoryFilter}
              onCategoryChange={filters.setCategoryFilter}
              assetLevel={filters.assetLevel}
              onAssetLevelChange={filters.setAssetLevel}
              status={filters.status}
              onStatusChange={filters.setStatus}
              criticality={filters.criticality}
              onCriticalityChange={filters.setCriticality}
              manufacturerInput={filters.manufacturerInput}
              onManufacturerChange={filters.setManufacturerInput}
              parentAssetIdInput={filters.parentAssetIdInput}
              onParentAssetIdChange={filters.setParentAssetIdInput}
              hasInvalidParentAssetId={filters.hasInvalidParentAssetId}
              activeOrdinaryFilterCount={filters.activeOrdinaryFilterCount}
              onClearOrdinaryFilters={filters.clearOrdinaryFilters}
              locationSelection={filters.locationSelection}
              selectedLocationName={selectedLocationName}
              includeDescendantLocations={filters.includeDescendantLocations}
              onClearLocation={filters.clearLocationSelection}
            />
          </div>
        )}

        <AssetSelectionBar
          pageItemCount={items.length}
          selectedOnPageCount={selectedOnPageCount}
          selectedTotalCount={selectedIds.size}
          onToggleSelectAllPage={handleToggleSelectAllPage}
          onClearSelection={handleClearSelection}
          canArchive={canArchiveAsset}
          onArchiveSelected={() => setArchiveSelectedDialogOpen(true)}
          isArchiving={isArchivingSelected}
          disabled={assetsQuery.isLoading}
        />

        {archiveSelectedResults && archiveSelectedResults.failedAssets.length > 0 && (
          <Alert
            type="warning"
            title="Some Assets Could Not Be Archived"
            data-testid="archive-selected-failure-alert"
          >
            <div className="space-y-1.5 text-xs">
              <p>
                {archiveSelectedResults.successCount > 0
                  ? `Archived ${archiveSelectedResults.successCount} asset(s). The following ${archiveSelectedResults.failedAssets.length} asset(s) could not be archived due to active dependencies:`
                  : `The following ${archiveSelectedResults.failedAssets.length} asset(s) could not be archived:`}
              </p>
              <ul className="list-disc pl-5 space-y-0.5">
                {archiveSelectedResults.failedAssets.map((f) => (
                  <li key={f.id}>
                    <strong>{f.code || f.name || f.id}</strong>: {f.error}
                  </li>
                ))}
              </ul>
              <div className="pt-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setArchiveSelectedResults(null)}
                  className="h-6 px-2 text-xs"
                >
                  Dismiss
                </Button>
              </div>
            </div>
          </Alert>
        )}
      </div>

      {/* 5. Content Area (Error / Skeleton / Empty / Active Display Mode) */}
      {assetsQuery.isError && (
        <Alert type="error" title="Failed to load assets" data-testid="assets-error-alert">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span>{extractApiErrorMessage(assetsQuery.error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void assetsQuery.refetch()}
              leftIcon={<RefreshCw className="h-3 w-3" />}
              data-testid="assets-retry-btn"
            >
              Retry
            </Button>
          </div>
        </Alert>
      )}

      {assetsQuery.isLoading && !assetsQuery.isError ? (
        <div
          className="space-y-2.5 rounded-lg border border-border bg-card p-4 shadow-card"
          data-testid="assets-loading-skeleton"
        >
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="h-12 w-full animate-pulse rounded-md bg-muted/70" />
          ))}
        </div>
      ) : !assetsQuery.isError && items.length === 0 ? (
        <AssetEmptyState
          archiveTab={filters.archiveTab}
          hasOrdinaryFilters={filters.activeOrdinaryFilterCount > 0}
          locationSelection={filters.locationSelection}
          canCreateAsset={canCreateAsset}
          onClearOrdinaryFilters={filters.clearOrdinaryFilters}
          onClearLocation={filters.clearLocationSelection}
          onSwitchToCurrent={() => filters.setArchiveTab('current')}
          onAddAssetClick={() => navigate('/assets/new')}
        />
      ) : !assetsQuery.isError ? (
        <>
          {filters.viewMode === 'list' && (
            <AssetListView
              items={items}
              selectedIds={selectedIds}
              selectedOnPageCount={selectedOnPageCount}
              onToggleSelect={handleToggleSelectAsset}
              onToggleSelectAllPage={handleToggleSelectAllPage}
              selectionDisabled={assetsQuery.isLoading}
              sortBy={filters.sortBy}
              sortDesc={filters.sortDesc}
              onSort={filters.setSort}
              onInspectAsset={(asset) => navigate(`/assets/${encodeURIComponent(asset.asset_code)}`)}
              canUpdateAsset={canUpdateAsset}
              onEditAsset={(asset) => navigate(`/assets/${encodeURIComponent(asset.asset_code)}/edit`)}
              onViewDocuments={(asset) => setDocsViewAsset(asset)}
              paginationFooter={
                <AssetPaginationBar
                  embedded
                  page={filters.page}
                  pageSize={filters.pageSize}
                  total={total}
                  totalPages={totalPages}
                  onPageChange={filters.setPage}
                  onPageSizeChange={filters.setPageSize}
                />
              }
            />
          )}

          {filters.viewMode === 'grid' && (
            <AssetGridView
              items={items}
              selectedIds={selectedIds}
              onToggleSelect={handleToggleSelectAsset}
              onInspectAsset={(asset) => navigate(`/assets/${encodeURIComponent(asset.asset_code)}`)}
              canUpdateAsset={canUpdateAsset}
              onEditAsset={(asset) => navigate(`/assets/${encodeURIComponent(asset.asset_code)}/edit`)}
            />
          )}

          {filters.viewMode === 'category' && (
            <AssetCategoryView
              items={items}
              totalMatching={total}
              categories={categoriesQuery.data ?? []}
              selectedIds={selectedIds}
              onToggleSelect={handleToggleSelectAsset}
              onInspectAsset={(asset) => navigate(`/assets/${encodeURIComponent(asset.asset_code)}`)}
            />
          )}

          {filters.viewMode === 'level' && (
            <AssetLevelView
              items={items}
              totalMatching={total}
              selectedIds={selectedIds}
              onToggleSelect={handleToggleSelectAsset}
              onInspectAsset={(asset) => navigate(`/assets/${encodeURIComponent(asset.asset_code)}`)}
            />
          )}

          {filters.viewMode === 'location' && (
            <AssetLocationView
              items={items}
              totalMatching={total}
              locationTree={locationTreeQuery.data}
              selectedIds={selectedIds}
              onToggleSelect={handleToggleSelectAsset}
              onInspectAsset={(asset) => navigate(`/assets/${encodeURIComponent(asset.asset_code)}`)}
            />
          )}
        </>
      ) : null}

      {/* 6. Backend Pagination Bar (shown standalone when not embedded in List View) */}
      {(filters.viewMode !== 'list' || assetsQuery.isError || items.length === 0) && (
        <AssetPaginationBar
          page={filters.page}
          pageSize={filters.pageSize}
          total={total}
          totalPages={totalPages}
          onPageChange={filters.setPage}
          onPageSizeChange={filters.setPageSize}
        />
      )}

      {/* Confirmation Dialog for Archiving Selected Assets */}
      <ConfirmDialog
        isOpen={archiveSelectedDialogOpen}
        onClose={() => setArchiveSelectedDialogOpen(false)}
        onConfirm={handleConfirmArchiveSelected}
        title="Archive Selected Assets"
        variant="destructive"
        confirmText={`Archive (${selectedIds.size})`}
        cancelText="Cancel"
        isLoading={isArchivingSelected}
        data-testid="archive-selected-confirm-dialog"
      >
        <p className="text-xs text-muted-foreground">
          Are you sure you want to archive {selectedIds.size} selected asset(s)?
          Assets with active child assets cannot be archived until their children are archived or reassigned.
        </p>
      </ConfirmDialog>

      {/* Asset Export Modal (AM-4D.2) */}
      {canReadAssets && (
        <AssetExportModal
          isOpen={exportModalOpen}
          onClose={() => setExportModalOpen(false)}
          selectedIds={selectedIds}
          listParams={filters.listParams}
          currentPageCount={items.length}
          totalMatchingCount={total}
          activeFilterCount={
            filters.activeOrdinaryFilterCount + (filters.locationSelection.mode !== 'all' ? 1 : 0)
          }
        />
      )}

      <AssetDocumentsQuickViewModal
        asset={docsViewAsset}
        onClose={() => setDocsViewAsset(null)}
      />
    </div>
  );
}

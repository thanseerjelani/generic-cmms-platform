/**
 * LocationListPage - Responsive Dual-Pane Location Explorer orchestrator.
 * Coordinates:
 * - Left pane: Location hierarchy tree (WAI-ARIA accessible, multi-root)
 * - Right pane: Location filter bar, hierarchy breadcrumbs, and paginated table
 * - Server-side data fetching via TanStack Query (locations, tree, types)
 * - Scope preservation and permissions verification
 */

import { useCallback } from 'react';
import { MapPin, Plus, RefreshCw, Upload } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { useAuthStore } from '@/store/auth.store';
import { useLocationsQuery } from '@/features/locations/hooks/useLocationsQuery';
import { useLocationTreeQuery } from '@/features/locations/hooks/useLocationTreeQuery';
import { useLocationTypesQuery } from '@/features/locations/hooks/useLocationTypesQuery';
import { useLocationFilters } from '@/features/locations/hooks/useLocationFilters';
import { LocationTree } from '@/features/locations/components/LocationTree';
import { LocationBreadcrumbs } from '@/features/locations/components/LocationBreadcrumbs';
import { LocationFilterBar } from '@/features/locations/components/LocationFilterBar';
import { LocationTable } from '@/features/locations/components/LocationTable';

export function LocationListPage() {
  const { hasPermission } = useAuthStore();
  const canCreate = hasPermission('locations.create');
  const canImport = hasPermission('locations.import');

  // Filter and pagination state management hook
  const {
    searchInput,
    setSearchInput,
    status,
    setStatus,
    typeCode,
    setTypeCode,
    selectedParentId,
    setSelectedParentId,
    page,
    pageSize,
    setPage,
    resetFilters,
    clearParentFilter,
    queryParams,
    hasActiveFilters,
  } = useLocationFilters({ initialPageSize: 50 });

  // TanStack Query for filtered/paginated locations list
  const {
    data: locationsData,
    isLoading: isLocationsLoading,
    isError: isLocationsError,
    error: locationsError,
    refetch: refetchLocations,
    isFetching: isLocationsFetching,
  } = useLocationsQuery({ params: queryParams });

  // TanStack Query for hierarchical tree
  const {
    data: treeData,
    isLoading: isTreeLoading,
    isError: isTreeError,
    refetch: refetchTree,
  } = useLocationTreeQuery();

  // TanStack Query for location types catalogue
  const {
    data: locationTypes,
    isLoading: isLoadingTypes,
  } = useLocationTypesQuery();

  const handleRefreshAll = useCallback(() => {
    refetchLocations();
    refetchTree();
  }, [refetchLocations, refetchTree]);

  const handleSelectTreeNode = useCallback(
    (locationId: string | null) => {
      setSelectedParentId(locationId);
    },
    [setSelectedParentId],
  );

  return (
    <div className="space-y-4">
      {/* ── Page Header ──────────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-foreground font-display">
              Locations & Sites
            </h1>
            <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground border border-border">
              <MapPin className="h-3 w-3" />
              Hierarchical
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Manage your physical and functional asset hierarchy across sites, plants, buildings, and production lines.
          </p>
        </div>

        {/* Global Header Actions */}
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefreshAll}
            isLoading={isLocationsFetching && !isLocationsLoading}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            title="Refresh locations and tree data"
          >
            Refresh
          </Button>

          {canImport && (
            <div
              tabIndex={0}
              role="region"
              aria-label="Import locations action. Available in Phase 5F."
              aria-describedby="deferred-import-msg"
              className="relative group inline-block rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Upload className="h-3.5 w-3.5" />}
                disabled
                tabIndex={-1}
                aria-hidden="true"
              >
                Import
              </Button>
              <span
                id="deferred-import-msg"
                role="tooltip"
                className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover:block group-focus:block rounded bg-popover px-2 py-1 text-[11px] font-medium text-popover-foreground shadow-md border border-border whitespace-nowrap z-20"
              >
                Available in Phase 5F.
              </span>
            </div>
          )}

          {canCreate && (
            <div
              tabIndex={0}
              role="region"
              aria-label="New Location action. Available in Phase 5C."
              aria-describedby="deferred-create-msg"
              className="relative group inline-block rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                disabled
                tabIndex={-1}
                aria-hidden="true"
              >
                New Location
              </Button>
              <span
                id="deferred-create-msg"
                role="tooltip"
                className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover:block group-focus:block rounded bg-popover px-2 py-1 text-[11px] font-medium text-popover-foreground shadow-md border border-border whitespace-nowrap z-20"
              >
                Available in Phase 5C.
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Error Banner */}
      {isLocationsError && (
        <Alert
          type="error"
          title="Failed to load locations"
        >
          {locationsError instanceof Error
            ? locationsError.message
            : 'An unexpected error occurred while communicating with the server.'}
        </Alert>
      )}

      {/* ── Dual-Pane Responsive Explorer Layout ─────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Pane: Hierarchy Tree (3 cols on lg, 4 cols on xl) */}
        <div className="lg:col-span-4 xl:col-span-4 h-[600px] lg:h-[720px] sticky top-4">
          <LocationTree
            treeData={treeData}
            isLoading={isTreeLoading}
            isError={isTreeError}
            selectedLocationId={selectedParentId}
            onSelectLocation={handleSelectTreeNode}
            onRefresh={refetchTree}
            className="h-full"
          />
        </div>

        {/* Right Pane: Breadcrumbs, Filter Bar, and Paginated Table (8 cols on lg) */}
        <div className="lg:col-span-8 xl:col-span-8 space-y-3">
          {/* Hierarchy Breadcrumbs */}
          <div className="rounded-md border border-border bg-card p-2.5">
            <LocationBreadcrumbs
              selectedLocationId={selectedParentId}
              treeData={treeData}
              onSelectLocation={handleSelectTreeNode}
            />
          </div>

          {/* Search & Filter Bar */}
          <LocationFilterBar
            searchInput={searchInput}
            onSearchChange={setSearchInput}
            status={status}
            onStatusChange={setStatus}
            typeCode={typeCode}
            onTypeCodeChange={setTypeCode}
            locationTypes={locationTypes}
            isLoadingTypes={isLoadingTypes}
            onReset={resetFilters}
            hasActiveFilters={hasActiveFilters}
          />

          {/* Paginated Table */}
          <LocationTable
            data={locationsData}
            isLoading={isLocationsLoading}
            isFetching={isLocationsFetching}
            isError={isLocationsError}
            error={locationsError}
            onRefresh={refetchLocations}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onSelectLocation={handleSelectTreeNode}
            selectedLocationId={selectedParentId}
            hasActiveFilters={hasActiveFilters}
            isFilteringByParent={Boolean(selectedParentId)}
          />

          {/* If filtering by parent, show direct button to clear scope */}
          {selectedParentId && (
            <div className="flex justify-end pt-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={clearParentFilter}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Clear parent filter to view all locations
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

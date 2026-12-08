/**
 * LocationListPage - Responsive Dual-Pane Location Explorer orchestrator.
 * Coordinates:
 * - Left pane: Location hierarchy tree (WAI-ARIA accessible, multi-root)
 * - Right pane: Location filter bar, hierarchy breadcrumbs, and paginated table
 * - Server-side data fetching via TanStack Query (locations, tree, types)
 * - Scope preservation and permissions verification
 */

import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Layers, MapPin, Plus, RefreshCw, Upload } from 'lucide-react';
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
import { CreateLocationModal } from '@/features/locations/components/dialogs/CreateLocationModal';
import { MoveLocationDialog } from '@/features/locations/components/dialogs/MoveLocationDialog';
import type {
  LocationSummary,
  LocationTreeNode,
} from '@/features/locations/types/location.types';

function findTreeNode(
  nodes: LocationTreeNode[] | undefined,
  id: string | null,
): LocationTreeNode | null {
  if (!nodes || !id) return null;
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = findTreeNode(node.children, id);
    if (nested) return nested;
  }
  return null;
}

export function LocationListPage() {
  const navigate = useNavigate();
  const { hasPermission } = useAuthStore();
  const canCreate = hasPermission('locations.create');
  const canImport = hasPermission('locations.import');
  const canMove = hasPermission('locations.move');

  const [locationToMove, setLocationToMove] = useState<LocationSummary | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);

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

  const initialParentForCreate = useMemo(() => {
    const node = findTreeNode(treeData, selectedParentId);
    if (!node) return null;
    return {
      id: node.id,
      name: node.name,
      location_code: node.location_code,
      type_code: node.type_code,
    };
  }, [treeData, selectedParentId]);

  return (
    <div className="space-y-4">
      {/* ── Page Header ──────────────────────────────────────────────────────── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-foreground font-display">
              Locations
            </h1>
            <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground border border-border">
              <MapPin className="h-3 w-3" />
              Hierarchical
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Manage your location hierarchy across plants, areas, buildings, floors, zones, and rooms.
          </p>
        </div>

        {/* Global Header Actions */}
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              navigate(
                selectedParentId
                  ? `/locations/${selectedParentId}/isometric`
                  : '/locations/isometric',
              )
            }
            leftIcon={<Layers className="h-3.5 w-3.5" />}
            title="Open Isometric Shopfloor View"
            data-testid="locations-isometric-btn"
          >
            Isometric View
          </Button>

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
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Upload className="h-3.5 w-3.5" />}
              onClick={() => navigate('/locations/import')}
              data-testid="import-locations-btn"
            >
              Bulk Upload
            </Button>
          )}

          {canCreate && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => setCreateModalOpen(true)}
              title="Create a new root or child location"
            >
              New Location
            </Button>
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
            onViewIsometric={(id) => navigate(`/locations/${id}/isometric`)}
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
            onMoveLocation={(loc) => setLocationToMove(loc)}
            canMove={canMove}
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

      {/* Create Location Modal */}
      <CreateLocationModal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        initialParentLocation={initialParentForCreate}
        onCreated={handleRefreshAll}
      />

      {/* Move Location Dialog */}
      {Boolean(locationToMove) && (
        <MoveLocationDialog
          isOpen={true}
          onClose={() => setLocationToMove(null)}
          location={locationToMove}
          onSuccess={handleRefreshAll}
        />
      )}
    </div>
  );
}

/**
 * LocationListPage - Responsive Dual-Pane Location Explorer orchestrator.
 * Coordinates:
 * - Left pane: Location hierarchy tree (WAI-ARIA accessible, multi-root)
 * - Right pane: Location filter bar, hierarchy breadcrumbs, and paginated table
 * - Server-side data fetching via TanStack Query (locations, tree, types)
 * - Scope preservation and permissions verification
 */

import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Boxes, ExternalLink, Layers, MapPin, Plus, RefreshCw, Upload, Eye } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { useAuthStore } from '@/store/auth.store';
import { useAssetsQuery } from '@/features/assets/hooks/useAssets';
import { AssetStatusBadge } from '@/features/assets/components/AssetStatusBadge';
import { useLocationsQuery } from '@/features/locations/hooks/useLocationsQuery';
import { useLocationDetailQuery } from '@/features/locations/hooks/useLocationDetailQuery';
import { useLocationTreeQuery } from '@/features/locations/hooks/useLocationTreeQuery';
import { useLocationTypesQuery } from '@/features/locations/hooks/useLocationTypesQuery';
import { useLocationFilters } from '@/features/locations/hooks/useLocationFilters';
import { LocationTree } from '@/features/locations/components/LocationTree';
import { LocationBreadcrumbs } from '@/features/locations/components/LocationBreadcrumbs';
import { LocationFilterBar } from '@/features/locations/components/LocationFilterBar';
import { LocationTable } from '@/features/locations/components/LocationTable';
import { CreateLocationModal } from '@/features/locations/components/dialogs/CreateLocationModal';
import { EditLocationModal } from '@/features/locations/components/dialogs/EditLocationModal';
import { LocationLifecycleDialog } from '@/features/locations/components/dialogs/LocationLifecycleDialog';
import { MoveLocationDialog } from '@/features/locations/components/dialogs/MoveLocationDialog';
import type {
  LocationLifecycleAction,
  LocationSummary,
  LocationTreeNode,
  LocationType,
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
  const canUpdate = hasPermission('locations.update');
  const canChangeCode = hasPermission('locations.change_code');
  const canImport = hasPermission('locations.import');
  const canMove = hasPermission('locations.move');
  const canManageLocationTypes = hasPermission('location_types.manage');
  const canReadAssets = hasPermission('assets.read');

  const [locationToMove, setLocationToMove] = useState<LocationSummary | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createOverrideParent, setCreateOverrideParent] = useState<{
    id: string;
    name: string;
    location_code: string;
    type_code: string;
  } | null>(null);
  const [createInitialTypeId, setCreateInitialTypeId] = useState<string | null>(null);
  const [actionNodeId, setActionNodeId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<'edit' | LocationLifecycleAction | null>(null);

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
    setPageSize,
    resetFilters,
    clearParentFilter,
    queryParams,
    hasActiveFilters,
  } = useLocationFilters({ initialPageSize: 10 });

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

  const {
    data: actionLocationDetail,
    refetch: refetchActionDetail,
  } = useLocationDetailQuery(actionNodeId, {
    enabled: Boolean(actionNodeId && pendingAction),
  });

  const {
    data: linkedAssetsData,
    isLoading: isLinkedAssetsLoading,
  } = useAssetsQuery({
    params: {
      location_id: selectedParentId ?? undefined,
      include_descendant_locations: false,
      page: 1,
      page_size: 50,
    },
    enabled: Boolean(selectedParentId && canReadAssets),
  });

  const selectedNode = useMemo(
    () => findTreeNode(treeData, selectedParentId),
    [treeData, selectedParentId],
  );

  const handleRefreshAll = useCallback(() => {
    refetchLocations();
    refetchTree();
  }, [refetchLocations, refetchTree]);

  const handleAddChildFromTree = useCallback(
    (parentNode: LocationTreeNode, childType: LocationType) => {
      setCreateOverrideParent({
        id: parentNode.id,
        name: parentNode.name,
        location_code: parentNode.location_code,
        type_code: parentNode.type_code,
      });
      setCreateInitialTypeId(childType.id);
      setCreateModalOpen(true);
    },
    [],
  );

  const handleMoveFromTree = useCallback((node: LocationTreeNode) => {
    setLocationToMove({
      id: node.id,
      location_code: node.location_code,
      name: node.name,
      location_type_id: node.location_type_id,
      type_code: node.type_code,
      type_name: node.type_name,
      status: node.status,
      sort_order: node.sort_order,
      version: 1,
      has_children: node.has_children,
      created_at: '',
      updated_at: '',
    });
  }, []);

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
                  ? `/locations/${selectedParentId}/3d`
                  : '/locations/3d',
              )
            }
            leftIcon={<Eye className="h-3.5 w-3.5" />}
            title="Open 3D Location Floor View"
            data-testid="locations-3d-view-btn"
          >
            3D Floor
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

          {canManageLocationTypes && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Layers className="h-3.5 w-3.5" />}
              onClick={() => navigate('/settings/location-types')}
              data-testid="set-location-types-btn"
            >
              Set Location Types
            </Button>
          )}

          {canCreate && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => {
                setCreateOverrideParent(null);
                setCreateInitialTypeId(null);
                setCreateModalOpen(true);
              }}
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
            onView3D={(id) => navigate(`/locations/${id}/3d`)}
            onRefresh={refetchTree}
            className="h-full"
            locationTypes={locationTypes}
            canCreate={canCreate}
            canUpdate={canUpdate}
            canMove={canMove}
            onAddChildLocation={handleAddChildFromTree}
            onEditLocation={(node) => {
              setActionNodeId(node.id);
              setPendingAction('edit');
            }}
            onMoveLocation={handleMoveFromTree}
            onLifecycleAction={(node, action) => {
              setActionNodeId(node.id);
              setPendingAction(action);
            }}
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

          {/* Linked Assets Panel when a location is selected */}
          {selectedParentId && canReadAssets && (
            <div
              className="rounded-lg border border-border bg-card p-3 shadow-card"
              data-testid="location-linked-assets-panel"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Boxes className="h-4 w-4 text-primary" aria-hidden="true" />
                  <h3 className="text-xs font-semibold text-foreground">
                    Linked Assets
                    {selectedNode ? ` — ${selectedNode.name}` : ''}
                  </h3>
                  <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                    {linkedAssetsData?.total ?? linkedAssetsData?.items.length ?? 0}
                  </span>
                </div>
              </div>

              {isLinkedAssetsLoading ? (
                <p className="text-xs text-muted-foreground">Loading linked assets...</p>
              ) : !linkedAssetsData?.items || linkedAssetsData.items.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No assets linked directly to this location.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {linkedAssetsData.items.map((asset) => (
                    <Link
                      key={asset.id}
                      to={`/assets/${asset.id}`}
                      className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-3 py-2 text-xs transition-colors hover:border-primary/40 hover:bg-muted/40"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-foreground">{asset.name}</div>
                        <div className="truncate font-mono text-[10px] text-muted-foreground">
                          {asset.asset_code}
                          {asset.category?.name ? ` • ${asset.category.name}` : ''}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <AssetStatusBadge status={asset.status} />
                        <ExternalLink className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}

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
            onPageSizeChange={setPageSize}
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
        onClose={() => {
          setCreateModalOpen(false);
          setCreateOverrideParent(null);
          setCreateInitialTypeId(null);
        }}
        initialParentLocation={createOverrideParent ?? initialParentForCreate}
        initialLocationTypeId={createInitialTypeId}
        onCreated={handleRefreshAll}
      />

      {/* Edit Location Modal (from Tree Kebab) */}
      {pendingAction === 'edit' && actionLocationDetail && (
        <EditLocationModal
          isOpen={true}
          onClose={() => {
            setPendingAction(null);
            setActionNodeId(null);
          }}
          location={actionLocationDetail}
          canChangeCode={canChangeCode}
          onReload={async () => {
            await refetchActionDetail();
            handleRefreshAll();
          }}
        />
      )}

      {/* Lifecycle Dialog (from Tree Kebab) */}
      {pendingAction && pendingAction !== 'edit' && actionLocationDetail && (
        <LocationLifecycleDialog
          isOpen={true}
          onClose={() => {
            setPendingAction(null);
            setActionNodeId(null);
          }}
          location={actionLocationDetail}
          action={pendingAction}
          onSuccess={() => {
            setPendingAction(null);
            setActionNodeId(null);
            handleRefreshAll();
          }}
        />
      )}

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

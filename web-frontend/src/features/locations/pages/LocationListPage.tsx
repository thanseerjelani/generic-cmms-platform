/**
 * LocationListPage - Responsive Dual-Pane Location Explorer orchestrator.
 * Coordinates:
 * - Left pane: Location hierarchy tree (WAI-ARIA accessible, multi-root)
 * - Right pane: Location filter bar, hierarchy breadcrumbs, and paginated table
 * - Server-side data fetching via TanStack Query (locations, tree, types)
 * - Scope preservation and permissions verification
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Layers, LayoutGrid, MapPin, Plus, RefreshCw, Upload, Eye } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useAuthStore } from '@/store/auth.store';
import { useAssetsQuery } from '@/features/assets/hooks/useAssets';
import { useLocationDetailQuery } from '@/features/locations/hooks/useLocationDetailQuery';
import { useLocationTreeQuery } from '@/features/locations/hooks/useLocationTreeQuery';
import { useLocationTypesQuery } from '@/features/locations/hooks/useLocationTypesQuery';
import { LocationTree } from '@/features/locations/components/LocationTree';
import { LocationBreadcrumbs } from '@/features/locations/components/LocationBreadcrumbs';
import { LocationLinkedAssetsTable } from '@/features/locations/components/LocationLinkedAssetsTable';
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
  const canUpdateAssets = hasPermission('assets.update');

  const [selectedParentId, setSelectedParentId] = useState<string | null>(null);
  const [assetSearchInput, setAssetSearchInput] = useState('');
  const [debouncedAssetSearch, setDebouncedAssetSearch] = useState('');
  const [assetPage, setAssetPage] = useState(1);
  const [assetPageSize, setAssetPageSize] = useState(10);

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

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedAssetSearch(assetSearchInput.trim());
      setAssetPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [assetSearchInput]);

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
    isFetching: isLinkedAssetsFetching,
    refetch: refetchLinkedAssets,
  } = useAssetsQuery({
    params: {
      location_id: selectedParentId ?? undefined,
      include_descendant_locations: false,
      search: debouncedAssetSearch || undefined,
      page: assetPage,
      page_size: assetPageSize,
    },
    enabled: canReadAssets,
  });

  const selectedNode = useMemo(
    () => findTreeNode(treeData, selectedParentId),
    [treeData, selectedParentId],
  );

  const handleRefreshAll = useCallback(() => {
    void refetchTree();
    if (canReadAssets) {
      void refetchLinkedAssets();
    }
  }, [refetchTree, refetchLinkedAssets, canReadAssets]);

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
      setAssetPage(1);
    },
    [],
  );

  const clearParentFilter = useCallback(() => {
    setSelectedParentId(null);
    setAssetPage(1);
  }, []);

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
            onClick={() =>
              navigate(
                selectedParentId
                  ? `/locations/${selectedParentId}/isometric`
                  : '/locations/isometric',
              )
            }
            leftIcon={<LayoutGrid className="h-3.5 w-3.5" />}
            title="Open Isometric Shopfloor View"
            data-testid="locations-isometric-btn"
          >
            Isometric View
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleRefreshAll}
            isLoading={isLinkedAssetsFetching && !isLinkedAssetsLoading}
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
            onView3D={(id) => {
              const findCode = (nodes: typeof treeData): string | undefined => {
                if (!nodes) return undefined;
                for (const n of nodes) {
                  if (n.id === id) return n.location_code;
                  if (n.children?.length) {
                    const found = findCode(n.children);
                    if (found) return found;
                  }
                }
                return undefined;
              };
              const code = findCode(treeData);
              navigate(`/locations/${encodeURIComponent(code || id)}/3d`);
            }}
            onRefresh={refetchTree}
            className="h-full"
            locationTypes={locationTypes}
            canCreate={canCreate}
            canUpdate={canUpdate}
            canMove={canMove}
            onAddChildLocation={handleAddChildFromTree}
            onViewDetails={(node) => navigate(`/locations/${node.id}`)}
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

        {/* Right Pane: Breadcrumbs and Linked Assets Table (8 cols on lg) */}
        <div className="lg:col-span-8 xl:col-span-8 space-y-3">
          {/* Hierarchy Breadcrumbs */}
          <div className="rounded-md border border-border bg-card p-2.5">
            <LocationBreadcrumbs
              selectedLocationId={selectedParentId}
              treeData={treeData}
              onSelectLocation={handleSelectTreeNode}
            />
          </div>

          {canReadAssets ? (
            <LocationLinkedAssetsTable
              items={linkedAssetsData?.items ?? []}
              total={linkedAssetsData?.total ?? 0}
              page={assetPage}
              pageSize={assetPageSize}
              totalPages={linkedAssetsData?.total_pages ?? 1}
              isLoading={isLinkedAssetsLoading}
              isFetching={isLinkedAssetsFetching}
              selectedLocationName={selectedNode?.name ?? null}
              searchInput={assetSearchInput}
              onSearchChange={setAssetSearchInput}
              onPageChange={setAssetPage}
              onPageSizeChange={setAssetPageSize}
              onRefresh={() => void refetchLinkedAssets()}
              canUpdateAsset={canUpdateAssets}
            />
          ) : (
            <div className="rounded-md border border-border bg-card p-6 text-center text-xs text-muted-foreground">
              You do not have permission to view linked assets.
            </div>
          )}

          {/* If filtering by location, show direct button to clear scope */}
          {selectedParentId && (
            <div className="flex justify-end pt-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={clearParentFilter}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Clear location filter to view all assets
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

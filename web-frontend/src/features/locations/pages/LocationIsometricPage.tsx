/**
 * LocationIsometricPage — Page orchestrator for the Isometric Shopfloor & Location View.
 * Routes:
 * - /locations/isometric (optional ?locationId=...)
 * - /locations/:locationId/isometric
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Layers, Lock, RefreshCw } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { IsometricHeader } from '@/features/locations/components/IsometricHeader';
import { IsometricFloorSvg } from '@/features/locations/components/IsometricFloorSvg';
import { Floor3DZoneLegend } from '@/features/locations/components/Floor3DZoneLegend';
import { IsometricAssetModal } from '@/features/locations/components/dialogs/IsometricAssetModal';
import { useLocationIsometricData } from '@/features/locations/hooks/useLocationIsometricData';
import { buildGenericFloorLayout } from '@/features/locations/utils/floor-layout.utils';
import {
  buildDescendantSetMap,
  buildIsometricBreadcrumbPath,
  buildIsometricFloorLayout,
} from '@/features/locations/utils/isometric-layout.utils';
import type { AssetStatus } from '@/features/assets/types/asset.types';
import type { Floor3DStatusFilter } from '@/features/locations/types/location-3d.types';
import type { IsometricMachineNode } from '@/features/locations/types/isometric.types';
import { useUIStore } from '@/store/ui.store';

export const LocationIsometricPage: React.FC = () => {
  const navigate = useNavigate();
  const { locationId: routeLocationId } = useParams<{ locationId: string }>();
  const [searchParams] = useSearchParams();
  const initialLocationId = routeLocationId ?? searchParams.get('locationId') ?? null;

  const [focusLocationId, setFocusLocationId] = useState<string | null>(initialLocationId);
  const [activeZoneId, setActiveZoneId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<Floor3DStatusFilter>('ALL');
  const [showAllLabels, setShowAllLabels] = useState(false);
  const [selectedMachine, setSelectedMachine] = useState<IsometricMachineNode | null>(null);
  const [fitSignal, setFitSignal] = useState(0);

  const theme = useUIStore((s) => s.theme);
  const isDark =
    theme === 'dark' ||
    (typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));

  useEffect(() => {
    setFocusLocationId(initialLocationId);
    setActiveZoneId(null);
    setSelectedMachine(null);
  }, [initialLocationId]);

  const {
    treeData,
    assets,
    canReadAssets,
    isLoading,
    isFetching,
    isError,
    error,
    refetchAll,
  } = useLocationIsometricData(focusLocationId);

  const layout = useMemo(
    () => buildIsometricFloorLayout(treeData, assets, focusLocationId),
    [treeData, assets, focusLocationId],
  );

  const zoneHierarchy = useMemo(
    () => buildGenericFloorLayout(treeData, assets, focusLocationId),
    [treeData, assets, focusLocationId],
  );

  const descendantMap = useMemo(
    () => buildDescendantSetMap(treeData ?? []),
    [treeData],
  );

  const activeZoneLocationIds = useMemo(() => {
    if (!activeZoneId) return null;
    if (activeZoneId.endsWith('__direct')) {
      const baseId = activeZoneId.slice(0, -'__direct'.length);
      return new Set([baseId]);
    }
    return descendantMap.get(activeZoneId) ?? new Set([activeZoneId]);
  }, [activeZoneId, descendantMap]);

  const scopedHeaderStats = useMemo(() => {
    if (!activeZoneId || !activeZoneLocationIds) {
      return {
        statusCounts: layout.statusCounts,
        totalAssets: layout.totalMachines,
      };
    }

    const isDirectFilter = activeZoneId.endsWith('__direct');
    const zoneMachines = layout.machines.filter((m) => {
      if (activeZoneId === '__unassigned__') return !m.locationId;
      if (isDirectFilter) {
        const baseId = activeZoneId.slice(0, -'__direct'.length);
        return m.locationId === baseId;
      }
      return (
        Boolean(m.locationId && activeZoneLocationIds.has(m.locationId)) ||
        m.lineLocationId === activeZoneId
      );
    });

    const counts: Record<AssetStatus, number> = {
      ACTIVE: 0,
      UNDER_MAINTENANCE: 0,
      INACTIVE: 0,
      DECOMMISSIONED: 0,
    };
    for (const machine of zoneMachines) {
      if (machine.status in counts) {
        counts[machine.status] += 1;
      }
    }
    return { statusCounts: counts, totalAssets: zoneMachines.length };
  }, [activeZoneId, activeZoneLocationIds, layout.machines, layout.statusCounts, layout.totalMachines]);

  const breadcrumbs = useMemo(
    () => buildIsometricBreadcrumbPath(treeData, focusLocationId),
    [treeData, focusLocationId],
  );

  const handleChangeFocusLocation = useCallback(
    (nextId: string | null) => {
      setFocusLocationId(nextId);
      setActiveZoneId(null);
      setSelectedMachine(null);
      if (nextId) {
        navigate(`/locations/${nextId}/isometric`, { replace: true });
      } else {
        navigate('/locations/isometric', { replace: true });
      }
    },
    [navigate],
  );

  const handleBack = () => {
    navigate('/locations');
  };

  const layoutKey = `${focusLocationId ?? 'all'}:${layout.machines.length}:${layout.lineLabels.length}`;

  return (
    <div className="flex h-[calc(100vh-4rem)] min-h-[540px] flex-col overflow-hidden rounded-lg border border-border bg-background shadow-card">
      <IsometricHeader
        breadcrumbs={breadcrumbs}
        showAllLabels={showAllLabels}
        statusFilter={statusFilter}
        statusCounts={scopedHeaderStats.statusCounts}
        totalAssets={scopedHeaderStats.totalAssets}
        isFetching={isFetching && !isLoading}
        onChangeFocusLocation={handleChangeFocusLocation}
        onToggleLabels={() => setShowAllLabels((prev) => !prev)}
        onChangeStatusFilter={setStatusFilter}
        onFitView={() => setFitSignal((n) => n + 1)}
        onRefresh={() => void refetchAll()}
        onBack={handleBack}
      />

      {!canReadAssets && (
        <div className="px-4 pt-3">
          <Alert type="warning" title="Asset visibility restricted">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Viewing machines on the isometric floor requires the{' '}
              <code className="font-mono">assets.read</code> permission.
            </span>
          </Alert>
        </div>
      )}

      {isError && (
        <div className="px-4 pt-3">
          <Alert type="error" title="Unable to load isometric floor data">
            {error instanceof Error ? error.message : 'An unexpected error occurred.'}
          </Alert>
        </div>
      )}

      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {isLoading ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
            <RefreshCw className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
            <p className="text-sm font-semibold text-foreground">
              Building Isometric Shopfloor Layout...
            </p>
            <p className="text-xs text-muted-foreground">
              Loading locations and positioning equipment onto isometric lanes.
            </p>
          </div>
        ) : layout.machines.length === 0 ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
            <Layers className="h-12 w-12 text-muted-foreground/40" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-foreground">
                No Machines Found in This Scope
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Assign active assets to this location or switch to All Root Locations.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {focusLocationId && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleChangeFocusLocation(null)}
                >
                  Show All Locations
                </Button>
              )}
              <Button variant="primary" size="sm" onClick={() => navigate('/locations')}>
                Return to Locations
              </Button>
            </div>
          </div>
        ) : (
          <>
            <IsometricFloorSvg
              machines={layout.machines}
              lineLabels={layout.lineLabels}
              layoutKey={layoutKey}
              fitSignal={fitSignal}
              isDark={isDark}
              showAllLabels={showAllLabels}
              statusFilter={statusFilter}
              activeZoneId={activeZoneId}
              activeZoneLocationIds={activeZoneLocationIds}
              onSelectMachine={setSelectedMachine}
              onDrillDownLocation={handleChangeFocusLocation}
            />

            <Floor3DZoneLegend
              zones={zoneHierarchy.zones}
              activeZoneId={activeZoneId}
              totalAssets={layout.totalMachines}
              onSelectZone={(id) => {
                setActiveZoneId(id);
                setSelectedMachine(null);
              }}
              onDrillDownZone={handleChangeFocusLocation}
              onStepUp={
                breadcrumbs.length > 1
                  ? () => handleChangeFocusLocation(breadcrumbs[breadcrumbs.length - 2].id)
                  : undefined
              }
            />
          </>
        )}
      </div>

      <IsometricAssetModal
        machine={selectedMachine}
        isOpen={Boolean(selectedMachine)}
        onClose={() => setSelectedMachine(null)}
        onOpenAssetDetails={(assetId) => navigate(`/assets/${assetId}`)}
      />
    </div>
  );
};

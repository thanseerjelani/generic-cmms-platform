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
import { IsometricHeader } from '@/features/location-isometric/components/IsometricHeader';
import { IsometricFloorSvg } from '@/features/location-isometric/components/IsometricFloorSvg';
import { IsometricAssetModal } from '@/features/location-isometric/components/dialogs/IsometricAssetModal';
import { useLocationIsometricData } from '@/features/location-isometric/hooks/useLocationIsometricData';
import {
  buildIsometricBreadcrumbPath,
  buildIsometricFloorLayout,
} from '@/features/location-isometric/utils/isometric-layout.utils';
import type {
  IsometricGroupBy,
  IsometricMachineNode,
} from '@/features/location-isometric/types/isometric.types';
import { useUIStore } from '@/store/ui.store';

export const LocationIsometricPage: React.FC = () => {
  const navigate = useNavigate();
  const { locationId: routeLocationId } = useParams<{ locationId: string }>();
  const [searchParams] = useSearchParams();
  const initialLocationId = routeLocationId ?? searchParams.get('locationId') ?? null;

  const [focusLocationId, setFocusLocationId] = useState<string | null>(initialLocationId);
  const [groupBy, setGroupBy] = useState<IsometricGroupBy>('category');
  const [selectedMachine, setSelectedMachine] = useState<IsometricMachineNode | null>(null);
  const [fitSignal, setFitSignal] = useState(0);

  const theme = useUIStore((s) => s.theme);
  const isDark =
    theme === 'dark' ||
    (typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));

  useEffect(() => {
    setFocusLocationId(initialLocationId);
    setSelectedMachine(null);
  }, [initialLocationId]);

  const {
    treeData,
    assets,
    locationOptions,
    canReadAssets,
    isLoading,
    isFetching,
    isError,
    error,
    refetchAll,
  } = useLocationIsometricData(focusLocationId);

  const layout = useMemo(
    () => buildIsometricFloorLayout(treeData, assets, focusLocationId, groupBy),
    [treeData, assets, focusLocationId, groupBy],
  );

  const breadcrumbs = useMemo(
    () => buildIsometricBreadcrumbPath(treeData, focusLocationId),
    [treeData, focusLocationId],
  );

  const handleChangeFocusLocation = useCallback(
    (nextId: string | null) => {
      setFocusLocationId(nextId);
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
    if (focusLocationId) {
      navigate(`/locations/${focusLocationId}`);
    } else {
      navigate('/locations');
    }
  };

  const layoutKey = `${focusLocationId ?? 'all'}:${groupBy}:${layout.machines.length}:${layout.lineLabels.length}`;

  return (
    <div className="flex h-[calc(100vh-4rem)] min-h-[540px] flex-col overflow-hidden rounded-lg border border-border bg-background shadow-card">
      <IsometricHeader
        locationOptions={locationOptions}
        focusLocationId={focusLocationId}
        breadcrumbs={breadcrumbs}
        groupBy={groupBy}
        isFetching={isFetching && !isLoading}
        onChangeFocusLocation={handleChangeFocusLocation}
        onChangeGroupBy={setGroupBy}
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
          <IsometricFloorSvg
            machines={layout.machines}
            lineLabels={layout.lineLabels}
            statusCounts={layout.statusCounts}
            totalMachines={layout.totalMachines}
            layoutKey={layoutKey}
            fitSignal={fitSignal}
            isDark={isDark}
            onSelectMachine={setSelectedMachine}
            onDrillDownLocation={handleChangeFocusLocation}
          />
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

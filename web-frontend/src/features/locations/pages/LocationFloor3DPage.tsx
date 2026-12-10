/**
 * LocationFloor3DPage — Interactive 3D visualization of CMMS Locations and Assets.
 * Route targets:
 * - /locations/3d (optional ?locationId=...)
 * - /locations/:locationId/3d
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Box, Lock, RefreshCw } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Floor3DCanvas } from '@/features/locations/components/Floor3DCanvas';
import { Floor3DHeader } from '@/features/locations/components/Floor3DHeader';
import { Floor3DZoneLegend } from '@/features/locations/components/Floor3DZoneLegend';
import { AssetQuickInspectModal } from '@/features/locations/components/dialogs/AssetQuickInspectModal';
import { useLocationFloor3DData } from '@/features/locations/hooks/useLocationFloor3DData';
import {
  buildGenericFloorLayout,
  buildLocationBreadcrumbPath,
} from '@/features/locations/utils/floor-layout.utils';
import type { AssetStatus } from '@/features/assets/types/asset.types';
import type { Floor3DStatusFilter } from '@/features/locations/types/location-3d.types';
import { useUIStore } from '@/store/ui.store';
import { isUuid } from '@/lib/utils';

export const LocationFloor3DPage: React.FC = () => {
  const navigate = useNavigate();
  const { locationId: routeLocationId } = useParams<{ locationId: string }>();
  const [searchParams] = useSearchParams();
  const initialLocationId = routeLocationId ?? searchParams.get('locationId') ?? null;

  const [focusLocationId, setFocusLocationId] = useState<string | null>(
    initialLocationId && isUuid(initialLocationId) ? initialLocationId : null,
  );
  const [activeZoneId, setActiveZoneId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<Floor3DStatusFilter>('ALL');
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  const theme = useUIStore((s) => s.theme);
  const isDark =
    theme === 'dark' ||
    (typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));

  useEffect(() => {
    if (initialLocationId && isUuid(initialLocationId)) {
      setFocusLocationId(initialLocationId);
    } else if (!initialLocationId) {
      setFocusLocationId(null);
    }
    setActiveZoneId(null);
    setSelectedAssetId(null);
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
  } = useLocationFloor3DData(focusLocationId);

  const locationOptions = useMemo(() => {
    const out: Array<{ id: string; locationCode: string }> = [];
    const walk = (nodes: typeof treeData) => {
      if (!nodes) return;
      for (const n of nodes) {
        out.push({ id: n.id, locationCode: n.location_code });
        if (n.children?.length) walk(n.children);
      }
    };
    walk(treeData);
    return out;
  }, [treeData]);

  useEffect(() => {
    if (!initialLocationId || isUuid(initialLocationId) || locationOptions.length === 0) return;
    const decoded = decodeURIComponent(initialLocationId).toLowerCase();
    const matched = locationOptions.find((opt) => opt.locationCode.toLowerCase() === decoded);
    if (matched && matched.id !== focusLocationId) {
      setFocusLocationId(matched.id);
    }
  }, [initialLocationId, locationOptions, focusLocationId]);

  const layout = useMemo(
    () => buildGenericFloorLayout(treeData, assets, focusLocationId),
    [treeData, assets, focusLocationId],
  );

  const breadcrumbs = useMemo(
    () => buildLocationBreadcrumbPath(treeData, focusLocationId),
    [treeData, focusLocationId],
  );

  // When a specific zone or nested sub-zone is zoomed/selected, show status counts for its assets
  const scopedHeaderStats = useMemo(() => {
    if (!activeZoneId) {
      return {
        statusCounts: layout.statusCounts,
        totalAssets: layout.totalAssetsInScope,
      };
    }

    const zoneAssets = layout.assets.filter(
      (a) => a.zoneLocationId === activeZoneId || a.subZoneLocationId === activeZoneId,
    );
    const counts: Record<AssetStatus, number> = {
      ACTIVE: 0,
      UNDER_MAINTENANCE: 0,
      INACTIVE: 0,
      DECOMMISSIONED: 0,
    };
    for (const asset of zoneAssets) {
      if (asset.status in counts) {
        counts[asset.status] += 1;
      }
    }
    return { statusCounts: counts, totalAssets: zoneAssets.length };
  }, [activeZoneId, layout.assets, layout.statusCounts, layout.totalAssetsInScope]);

  const selectedAsset = useMemo(
    () => layout.assets.find((a) => a.id === selectedAssetId) ?? null,
    [layout.assets, selectedAssetId],
  );

  const handleResetCamera = useCallback(() => {
    setSelectedAssetId(null);
    setActiveZoneId(null);
    setResetSignal((n) => n + 1);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        handleResetCamera();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleResetCamera]);

  const handleChangeFocusLocation = (nextId: string | null) => {
    setFocusLocationId(nextId);
    setActiveZoneId(null);
    setSelectedAssetId(null);
    if (nextId) {
      const opt = locationOptions.find((o) => o.id === nextId);
      navigate(`/locations/${encodeURIComponent(opt?.locationCode || nextId)}/3d`, {
        replace: true,
      });
    } else {
      navigate('/locations/3d', { replace: true });
    }
  };

  const handleBack = () => {
    if (focusLocationId) {
      const opt = locationOptions.find((o) => o.id === focusLocationId);
      navigate(`/locations/${encodeURIComponent(opt?.locationCode || focusLocationId)}`);
    } else {
      navigate('/locations');
    }
  };

  const handleSelectAsset = useCallback((assetId: string) => {
    setSelectedAssetId((prev) => (prev === assetId ? null : assetId));
  }, []);

  const layoutKey = `${focusLocationId ?? 'all'}:${layout.zones.length}:${layout.assets.length}`;

  return (
    <div className="flex h-[calc(100vh-4rem)] min-h-[540px] flex-col overflow-hidden rounded-lg border border-border bg-background shadow-card">
      <Floor3DHeader
        breadcrumbs={breadcrumbs}
        onChangeFocusLocation={handleChangeFocusLocation}
        statusFilter={statusFilter}
        onChangeStatusFilter={(next) => {
          setStatusFilter(next);
          setSelectedAssetId(null);
        }}
        statusCounts={scopedHeaderStats.statusCounts}
        totalAssets={scopedHeaderStats.totalAssets}
        isFetching={isFetching && !isLoading}
        onResetCamera={handleResetCamera}
        onRefresh={() => void refetchAll()}
        onBack={handleBack}
      />

      {!canReadAssets && (
        <div className="px-4 pt-3">
          <Alert type="warning" title="Asset visibility restricted">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Location zones are visible, but reading equipment requires the{' '}
              <code className="font-mono">assets.read</code> permission.
            </span>
          </Alert>
        </div>
      )}

      {isError && (
        <div className="px-4 pt-3">
          <Alert type="error" title="Unable to load 3D floor data">
            {error instanceof Error ? error.message : 'An unexpected error occurred.'}
          </Alert>
        </div>
      )}

      <div className="relative flex-1 min-h-0 overflow-hidden">
        {isLoading ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center p-6">
            <RefreshCw className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
            <p className="text-sm font-semibold text-foreground">
              Building 3D Location Floor...
            </p>
            <p className="text-xs text-muted-foreground">
              Loading location hierarchy and assigned assets.
            </p>
          </div>
        ) : layout.zones.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <Box className="h-12 w-12 text-muted-foreground/40" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-foreground">
                No Locations Available to Visualize
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Create or select an active location to view its 3D floor layout.
              </p>
            </div>
            <Button variant="primary" size="sm" onClick={() => navigate('/locations')}>
              Return to Locations
            </Button>
          </div>
        ) : (
          <>
            <Floor3DCanvas
              zones={layout.zones}
              assets={layout.assets}
              hallWidth={layout.hallWidth}
              hallDepth={layout.hallDepth}
              statusFilter={statusFilter}
              selectedAssetId={selectedAssetId}
              activeZoneId={activeZoneId}
              onSelectAsset={handleSelectAsset}
              onSelectZone={(locId) => {
                setSelectedAssetId(null);
                setActiveZoneId((prev) => (prev === locId ? null : locId));
              }}
              onDrillDownZone={handleChangeFocusLocation}
              layoutKey={layoutKey}
              resetSignal={resetSignal}
              isDark={isDark}
            />

            <Floor3DZoneLegend
              zones={layout.zones}
              activeZoneId={activeZoneId}
              totalAssets={layout.totalAssetsInScope}
              onSelectZone={(id) => {
                setActiveZoneId(id);
                setSelectedAssetId(null);
              }}
              onDrillDownZone={handleChangeFocusLocation}
              onStepUp={
                breadcrumbs.length > 1
                  ? () => handleChangeFocusLocation(breadcrumbs[breadcrumbs.length - 2].id)
                  : undefined
              }
            />

            <div className="pointer-events-none absolute bottom-3 right-3 z-10 hidden sm:flex items-center gap-2 rounded-md border border-border bg-card/90 px-3 py-1.5 text-[11px] text-muted-foreground shadow-card backdrop-blur-sm">
              <span>Drag: Rotate</span>
              <span>•</span>
              <span>Right-drag: Pan</span>
              <span>•</span>
              <span>Scroll: Zoom</span>
              <span>•</span>
              <span>Click Zone: Zoom</span>
              <span>•</span>
              <span>Double-click: Open Inside</span>
              <span>•</span>
              <span>Click Asset: Inspect</span>
              <span>•</span>
              <span className="font-mono font-semibold text-foreground">R: Reset</span>
            </div>
          </>
        )}
      </div>

      <AssetQuickInspectModal
        asset={selectedAsset}
        isOpen={Boolean(selectedAsset)}
        onClose={() => setSelectedAssetId(null)}
        onOpenAssetDetails={(assetId) =>
          navigate(`/assets/${encodeURIComponent(selectedAsset?.assetCode || assetId)}`)
        }
      />
    </div>
  );
};

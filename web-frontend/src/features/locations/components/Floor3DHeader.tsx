/**
 * Top control bar for the 3D Location Floor page.
 * Provides Back navigation, Hierarchy Breadcrumbs, Asset Status filter pills,
 * Camera reset, and manual refresh using Adaptive Telemetry semantic tokens.
 */

import React from 'react';
import {
  ArrowLeft,
  Box,
  ChevronRight,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { LocationStatusFilterBar } from '@/features/locations/components/LocationStatusFilterBar';
import type { AssetStatus } from '@/features/assets/types/asset.types';
import type {
  Floor3DStatusFilter,
  LocationBreadcrumbItem,
} from '@/features/locations/types/location-3d.types';

export interface Floor3DHeaderProps {
  breadcrumbs?: LocationBreadcrumbItem[];
  onChangeFocusLocation: (locationId: string | null) => void;
  statusFilter: Floor3DStatusFilter;
  onChangeStatusFilter: (filter: Floor3DStatusFilter) => void;
  statusCounts: Record<AssetStatus, number>;
  totalAssets: number;
  isFetching: boolean;
  onResetCamera: () => void;
  onRefresh: () => void;
  onBack: () => void;
}

export const Floor3DHeader: React.FC<Floor3DHeaderProps> = ({
  breadcrumbs = [],
  onChangeFocusLocation,
  statusFilter,
  onChangeStatusFilter,
  statusCounts,
  totalAssets,
  isFetching,
  onResetCamera,
  onRefresh,
  onBack,
}) => {
  return (
    <div className="flex flex-col gap-3 border-b border-border bg-card px-4 py-3 shadow-sm">
      {/* Row 1: Navigation, Title, Location Selector & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <Button
            variant="outline"
            size="sm"
            onClick={onBack}
            leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}
            data-testid="floor-3d-back-btn"
          >
            Back
          </Button>

          <div className="flex items-center gap-2">
            <Box className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
            <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-foreground">
              3D Location Floor
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onResetCamera}
            leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
            title="Reset 3D camera overview (Shortcut: R)"
            data-testid="floor-3d-reset-camera-btn"
          >
            Reset View
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onRefresh}
            isLoading={isFetching}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            data-testid="floor-3d-refresh-btn"
          >
            Refresh
          </Button>
        </div>
      </div>

      {/* Optional Hierarchy Breadcrumbs when drilled into a Location */}
      {breadcrumbs.length > 1 && (
        <nav
          aria-label="3D location hierarchy breadcrumb"
          className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground"
          data-testid="floor-3d-breadcrumbs"
        >
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <React.Fragment key={crumb.id ?? 'root'}>
                {idx > 0 && (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" aria-hidden="true" />
                )}
                <button
                  type="button"
                  disabled={isLast}
                  onClick={() => onChangeFocusLocation(crumb.id)}
                  data-testid={`breadcrumb-loc-${crumb.id ?? 'root'}`}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors ${
                    isLast
                      ? 'bg-primary/10 font-semibold text-primary cursor-default'
                      : 'hover:bg-muted hover:text-foreground'
                  }`}
                >
                  <span>{crumb.name}</span>
                  {crumb.typeCode && (
                    <span className="font-mono text-[10px] uppercase opacity-75">
                      ({crumb.typeCode})
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </nav>
      )}

      {/* Row 2: Asset Status Filter Pills */}
      <LocationStatusFilterBar
        statusFilter={statusFilter}
        onChangeStatusFilter={onChangeStatusFilter}
        statusCounts={statusCounts}
        totalAssets={totalAssets}
        ariaLabel="Filter 3D assets by operational status"
      />
    </div>
  );
};

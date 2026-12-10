/**
 * Top control bar for the Isometric Floor View.
 * Provides Back navigation, clickable Hierarchy Breadcrumbs, Fit View, and Refresh.
 */

import React from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Layers,
  Maximize2,
  RefreshCw,
  Tag,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { LocationStatusFilterBar } from '@/features/locations/components/LocationStatusFilterBar';
import type { AssetStatus } from '@/features/assets/types/asset.types';
import type { Floor3DStatusFilter } from '@/features/locations/types/location-3d.types';
import type { IsometricBreadcrumbItem } from '@/features/locations/types/isometric.types';

export interface IsometricHeaderProps {
  breadcrumbs: IsometricBreadcrumbItem[];
  showAllLabels: boolean;
  statusFilter: Floor3DStatusFilter;
  statusCounts: Record<AssetStatus, number>;
  totalAssets: number;
  isFetching: boolean;
  onChangeFocusLocation: (locationId: string | null) => void;
  onToggleLabels: () => void;
  onChangeStatusFilter: (filter: Floor3DStatusFilter) => void;
  onFitView: () => void;
  onRefresh: () => void;
  onBack: () => void;
}

export const IsometricHeader: React.FC<IsometricHeaderProps> = ({
  breadcrumbs,
  showAllLabels,
  statusFilter,
  statusCounts,
  totalAssets,
  isFetching,
  onChangeFocusLocation,
  onToggleLabels,
  onChangeStatusFilter,
  onFitView,
  onRefresh,
  onBack,
}) => {
  return (
    <div className="flex flex-col gap-3 border-b border-border bg-card px-4 py-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <Button
            variant="outline"
            size="sm"
            onClick={onBack}
            leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}
            data-testid="iso-back-btn"
          >
            Back
          </Button>

          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
            <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-foreground">
              Isometric Floor View
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant={showAllLabels ? 'primary' : 'outline'}
            size="sm"
            onClick={onToggleLabels}
            leftIcon={<Tag className="h-3.5 w-3.5" />}
            title="Toggle floating machine name labels"
            data-testid="iso-toggle-labels-btn"
          >
            {showAllLabels ? 'Labels On' : 'Labels'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onFitView}
            leftIcon={<Maximize2 className="h-3.5 w-3.5" />}
            title="Fit all machines in viewport"
            data-testid="iso-fit-header-btn"
          >
            Fit
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onRefresh}
            isLoading={isFetching}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            data-testid="iso-refresh-btn"
          >
            Refresh
          </Button>
        </div>
      </div>

      {/* Hierarchy Breadcrumbs when scoped to a Location */}
      {breadcrumbs.length > 1 && (
        <nav
          aria-label="Isometric location hierarchy breadcrumb"
          className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground"
          data-testid="iso-breadcrumbs"
        >
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <React.Fragment key={crumb.id ?? 'root'}>
                {idx > 0 && (
                  <ChevronRight
                    className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60"
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  disabled={isLast}
                  onClick={() => onChangeFocusLocation(crumb.id)}
                  data-testid={`iso-breadcrumb-${crumb.id ?? 'root'}`}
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

      {/* Row 2: Asset Status Filter Pills (matches 3D Floor Header) */}
      <LocationStatusFilterBar
        statusFilter={statusFilter}
        onChangeStatusFilter={onChangeStatusFilter}
        statusCounts={statusCounts}
        totalAssets={totalAssets}
        ariaLabel="Filter isometric assets by operational status"
      />
    </div>
  );
};

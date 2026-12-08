/**
 * Top control bar for the Isometric Floor View.
 * Provides Back navigation, Location scope selector, Group-by toggle (Category vs Sub-Location),
 * clickable Hierarchy Breadcrumbs, Fit View, and Refresh.
 */

import React from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Layers,
  MapPin,
  Maximize2,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type {
  IsometricBreadcrumbItem,
  IsometricGroupBy,
  IsometricLocationOption,
} from '@/features/location-isometric/types/isometric.types';

export interface IsometricHeaderProps {
  locationOptions: IsometricLocationOption[];
  focusLocationId: string | null;
  breadcrumbs: IsometricBreadcrumbItem[];
  groupBy: IsometricGroupBy;
  isFetching: boolean;
  onChangeFocusLocation: (locationId: string | null) => void;
  onChangeGroupBy: (mode: IsometricGroupBy) => void;
  onFitView: () => void;
  onRefresh: () => void;
  onBack: () => void;
}

export const IsometricHeader: React.FC<IsometricHeaderProps> = ({
  locationOptions,
  focusLocationId,
  breadcrumbs,
  groupBy,
  isFetching,
  onChangeFocusLocation,
  onChangeGroupBy,
  onFitView,
  onRefresh,
  onBack,
}) => {
  return (
    <div className="flex flex-col gap-2.5 border-b border-border bg-card px-4 py-3 shadow-sm">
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

          {/* Location Scope Selector */}
          <div className="flex items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1">
            <MapPin className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
            <label htmlFor="iso-location-select" className="sr-only">
              Select Location Scope
            </label>
            <select
              id="iso-location-select"
              value={focusLocationId ?? ''}
              onChange={(e) => onChangeFocusLocation(e.target.value || null)}
              className="max-w-[260px] bg-transparent text-xs font-medium text-foreground focus:outline-none"
              data-testid="iso-location-select"
            >
              <option value="">All Root Locations</option>
              {locationOptions.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {`${'\u00A0\u00A0'.repeat(loc.depth)}${loc.name} (${loc.typeCode})`}
                </option>
              ))}
            </select>
          </div>

          {/* Grouping Mode Switcher */}
          <div
            className="inline-flex items-center rounded-md border border-border bg-muted/50 p-0.5 text-xs"
            role="group"
            aria-label="Group isometric lanes by"
          >
            <button
              type="button"
              onClick={() => onChangeGroupBy('category')}
              data-testid="iso-group-category"
              className={`rounded px-2.5 py-1 font-medium transition-colors ${
                groupBy === 'category'
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              By Category
            </button>
            <button
              type="button"
              onClick={() => onChangeGroupBy('location')}
              data-testid="iso-group-location"
              className={`rounded px-2.5 py-1 font-medium transition-colors ${
                groupBy === 'location'
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              By Location
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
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
    </div>
  );
};

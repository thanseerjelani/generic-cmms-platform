/**
 * Top control bar for the 3D Location Floor page.
 * Provides Back navigation, Location hierarchy picker, Asset Status filter pills,
 * Camera reset, and manual refresh using Adaptive Telemetry semantic tokens.
 */

import React from 'react';
import {
  ArrowLeft,
  Ban,
  Box,
  CheckCircle2,
  ChevronRight,
  MapPin,
  PauseCircle,
  RefreshCw,
  RotateCcw,
  Wrench,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { AssetStatus } from '@/features/assets/types/asset.types';
import type {
  FlattenedLocationOption,
  Floor3DStatusFilter,
  LocationBreadcrumbItem,
} from '@/features/location-3d/types/location-3d.types';

export interface Floor3DHeaderProps {
  locationOptions: FlattenedLocationOption[];
  focusLocationId: string | null;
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

const STATUS_PILLS: ReadonlyArray<{
  status: AssetStatus;
  label: string;
  activeClasses: string;
  idleClasses: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    status: 'ACTIVE',
    label: 'Active',
    activeClasses: 'border-success bg-success/15 text-success ring-1 ring-success/40',
    idleClasses: 'border-border bg-card text-foreground hover:bg-success/10',
    Icon: CheckCircle2,
  },
  {
    status: 'UNDER_MAINTENANCE',
    label: 'Under Maintenance',
    activeClasses: 'border-warning bg-warning/15 text-warning ring-1 ring-warning/40',
    idleClasses: 'border-border bg-card text-foreground hover:bg-warning/10',
    Icon: Wrench,
  },
  {
    status: 'INACTIVE',
    label: 'Inactive',
    activeClasses: 'border-muted-foreground bg-muted text-foreground ring-1 ring-muted-foreground/40',
    idleClasses: 'border-border bg-card text-muted-foreground hover:bg-muted/70',
    Icon: PauseCircle,
  },
  {
    status: 'DECOMMISSIONED',
    label: 'Decommissioned',
    activeClasses: 'border-destructive bg-destructive/15 text-destructive ring-1 ring-destructive/40',
    idleClasses: 'border-border bg-card text-foreground hover:bg-destructive/10',
    Icon: Ban,
  },
];

export const Floor3DHeader: React.FC<Floor3DHeaderProps> = ({
  locationOptions,
  focusLocationId,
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

          {/* Location Selector */}
          <div className="flex items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1">
            <MapPin className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
            <label htmlFor="floor-3d-location-select" className="sr-only">
              Select Location Scope
            </label>
            <select
              id="floor-3d-location-select"
              value={focusLocationId ?? ''}
              onChange={(e) => onChangeFocusLocation(e.target.value || null)}
              className="max-w-[260px] bg-transparent text-xs font-medium text-foreground focus:outline-none"
              data-testid="floor-3d-location-select"
            >
              <option value="">All Root Locations</option>
              {locationOptions.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {`${'\u00A0\u00A0'.repeat(loc.depth)}${loc.name} (${loc.typeCode})`}
                </option>
              ))}
            </select>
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
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Filter 3D assets by operational status"
      >
        <button
          type="button"
          onClick={() => onChangeStatusFilter('ALL')}
          data-testid="status-filter-ALL"
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            statusFilter === 'ALL'
              ? 'border-primary bg-primary/15 text-primary ring-1 ring-primary/40'
              : 'border-border bg-card text-foreground hover:bg-muted/60'
          }`}
        >
          <span>All Assets</span>
          <span className="font-mono tabular-nums font-bold">{totalAssets}</span>
        </button>

        {STATUS_PILLS.map(({ status, label, activeClasses, idleClasses, Icon }) => {
          const isActive = statusFilter === status;
          const count = statusCounts[status] ?? 0;
          return (
            <button
              key={status}
              type="button"
              onClick={() => onChangeStatusFilter(status)}
              data-testid={`status-filter-${status}`}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                isActive ? activeClasses : idleClasses
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{label}</span>
              <span className="font-mono tabular-nums font-bold">{count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

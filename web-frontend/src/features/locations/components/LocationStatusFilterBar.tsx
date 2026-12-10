/**
 * Shared operational Asset Status filter pills used by both
 * 3D Location Floor and Isometric Floor headers.
 */

import React from 'react';
import { Ban, CheckCircle2, PauseCircle, Wrench } from 'lucide-react';
import type { AssetStatus } from '@/features/assets/types/asset.types';
import type { Floor3DStatusFilter } from '@/features/locations/types/location-3d.types';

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
    activeClasses:
      'border-muted-foreground bg-muted text-foreground ring-1 ring-muted-foreground/40',
    idleClasses: 'border-border bg-card text-muted-foreground hover:bg-muted/70',
    Icon: PauseCircle,
  },
  {
    status: 'DECOMMISSIONED',
    label: 'Decommissioned',
    activeClasses:
      'border-destructive bg-destructive/15 text-destructive ring-1 ring-destructive/40',
    idleClasses: 'border-border bg-card text-foreground hover:bg-destructive/10',
    Icon: Ban,
  },
];

export interface LocationStatusFilterBarProps {
  statusFilter: Floor3DStatusFilter;
  onChangeStatusFilter: (filter: Floor3DStatusFilter) => void;
  statusCounts: Record<AssetStatus, number>;
  totalAssets: number;
  ariaLabel?: string;
}

export const LocationStatusFilterBar: React.FC<LocationStatusFilterBarProps> = ({
  statusFilter,
  onChangeStatusFilter,
  statusCounts,
  totalAssets,
  ariaLabel = 'Filter assets by operational status',
}) => {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={ariaLabel}>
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
  );
};

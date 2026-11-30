/**
 * Non-color-redundant status, criticality, level, and archival badges for Asset Master.
 * Uses Adaptive Telemetry semantic Tailwind tokens only.
 */

import React from 'react';
import {
  AlertTriangle,
  Archive,
  Ban,
  CheckCircle2,
  CircleDot,
  Flame,
  Layers,
  PauseCircle,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import {
  ASSET_LEVEL_LABELS,
  ASSET_STATUS_LABELS,
  CRITICALITY_LABELS,
} from '@/features/assets/utils/asset-view.utils';
import type {
  AssetLevel,
  AssetStatus,
  CriticalityRating,
} from '@/features/assets/types/asset.types';

const STATUS_STYLES: Record<
  AssetStatus,
  { classes: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  ACTIVE: {
    classes: 'text-success bg-success/10 border-success/30',
    Icon: CheckCircle2,
  },
  INACTIVE: {
    classes: 'text-muted-foreground bg-muted border-border',
    Icon: PauseCircle,
  },
  UNDER_MAINTENANCE: {
    classes: 'text-warning bg-warning/10 border-warning/30',
    Icon: Wrench,
  },
  DECOMMISSIONED: {
    classes: 'text-destructive bg-destructive/10 border-destructive/30',
    Icon: Ban,
  },
};

export interface AssetStatusBadgeProps {
  status: AssetStatus;
  className?: string;
}

export const AssetStatusBadge: React.FC<AssetStatusBadgeProps> = ({ status, className = '' }) => {
  const config = STATUS_STYLES[status] ?? STATUS_STYLES.INACTIVE;
  const Icon = config.Icon;
  const label = ASSET_STATUS_LABELS[status] ?? status;

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium ${config.classes} ${className}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};

const CRITICALITY_STYLES: Record<
  CriticalityRating,
  { classes: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  CRITICAL: {
    classes: 'text-destructive bg-destructive/10 border-destructive/30',
    Icon: Flame,
  },
  HIGH: {
    classes: 'text-warning bg-warning/10 border-warning/30',
    Icon: AlertTriangle,
  },
  MEDIUM: {
    classes: 'text-info bg-info/10 border-info/30',
    Icon: ShieldAlert,
  },
  LOW: {
    classes: 'text-muted-foreground bg-muted/60 border-border',
    Icon: CircleDot,
  },
};

export interface AssetCriticalityBadgeProps {
  criticality: CriticalityRating | null;
  className?: string;
}

export const AssetCriticalityBadge: React.FC<AssetCriticalityBadgeProps> = ({
  criticality,
  className = '',
}) => {
  if (!criticality) {
    return (
      <span
        className={`font-mono text-xs text-muted-foreground ${className}`}
        title="No criticality rating assigned"
      >
        —
      </span>
    );
  }

  const config = CRITICALITY_STYLES[criticality] ?? CRITICALITY_STYLES.LOW;
  const Icon = config.Icon;
  const label = CRITICALITY_LABELS[criticality] ?? criticality;

  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium ${config.classes} ${className}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};

export interface AssetLevelBadgeProps {
  level: AssetLevel;
  className?: string;
}

export const AssetLevelBadge: React.FC<AssetLevelBadgeProps> = ({ level, className = '' }) => {
  const label = ASSET_LEVEL_LABELS[level] ?? level;
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-foreground ${className}`}
    >
      <Layers className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};

export interface AssetArchivedBadgeProps {
  className?: string;
}

export const AssetArchivedBadge: React.FC<AssetArchivedBadgeProps> = ({ className = '' }) => (
  <span
    className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground ${className}`}
  >
    <Archive className="h-3 w-3 shrink-0" aria-hidden="true" />
    <span>Archived</span>
  </span>
);

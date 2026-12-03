/**
 * Semantic Stock Status badge combining color tokens with distinct icon and label
 * (non-color redundancy per Adaptive Telemetry design rules).
 */

import React from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
} from 'lucide-react';
import { STOCK_STATUS_LABELS } from '@/features/inventory/utils/inventory.utils';
import type { StockStatus } from '@/features/inventory/types/inventory.types';

export interface StockStatusBadgeProps {
  status: StockStatus;
  size?: 'sm' | 'md';
}

const STATUS_STYLE_MAP: Record<
  StockStatus,
  { classes: string; icon: React.ComponentType<{ className?: string }> }
> = {
  OUT_OF_STOCK: {
    classes: 'border-destructive/30 bg-destructive/10 text-destructive',
    icon: AlertOctagon,
  },
  BELOW_MINIMUM: {
    classes: 'border-destructive/30 bg-destructive/10 text-destructive',
    icon: ArrowDownCircle,
  },
  LOW_STOCK: {
    classes: 'border-warning/30 bg-warning/10 text-warning',
    icon: AlertTriangle,
  },
  HEALTHY: {
    classes: 'border-success/30 bg-success/10 text-success',
    icon: CheckCircle2,
  },
  OVER_MAXIMUM: {
    classes: 'border-info/30 bg-info/10 text-info',
    icon: ArrowUpCircle,
  },
};

export const StockStatusBadge: React.FC<StockStatusBadgeProps> = ({ status, size = 'sm' }) => {
  const { classes, icon: Icon } = STATUS_STYLE_MAP[status];
  const sizing =
    size === 'md' ? 'px-2.5 py-1 text-xs gap-1.5' : 'px-2 py-0.5 text-[11px] gap-1';

  return (
    <span
      data-testid={`stock-status-badge-${status}`}
      className={`inline-flex items-center rounded-md border font-medium whitespace-nowrap ${sizing} ${classes}`}
    >
      <Icon className={size === 'md' ? 'h-3.5 w-3.5 shrink-0' : 'h-3 w-3 shrink-0'} aria-hidden="true" />
      <span>{STOCK_STATUS_LABELS[status]}</span>
    </span>
  );
};

import type { ComponentType } from 'react';
import { Link } from 'react-router-dom';

import { cn } from '@/lib/utils';

export type OverviewStatTone = 'primary' | 'success' | 'warning' | 'destructive' | 'info' | 'neutral';

export interface OverviewStatCardProps {
  title: string;
  value: number | string;
  categoryLabel: string;
  icon: ComponentType<{ className?: string }>;
  to: string;
  tone?: OverviewStatTone;
  isLoading?: boolean;
}

const STAT_TONE_CLASSES: Record<OverviewStatTone, { icon: string; label: string }> = {
  primary: {
    icon: 'bg-primary/10 text-primary border-primary/20',
    label: 'text-primary',
  },
  success: {
    icon: 'bg-success/10 text-success border-success/20',
    label: 'text-success',
  },
  warning: {
    icon: 'bg-warning/10 text-warning border-warning/20',
    label: 'text-warning',
  },
  destructive: {
    icon: 'bg-destructive/10 text-destructive border-destructive/20',
    label: 'text-destructive',
  },
  info: {
    icon: 'bg-info/10 text-info border-info/20',
    label: 'text-info',
  },
  neutral: {
    icon: 'bg-muted text-muted-foreground border-border',
    label: 'text-muted-foreground',
  },
};

export function OverviewStatCard({
  title,
  value,
  categoryLabel,
  icon: Icon,
  to,
  tone = 'primary',
  isLoading = false,
}: OverviewStatCardProps) {
  const styles = STAT_TONE_CLASSES[tone];

  return (
    <Link
      to={to}
      className="group flex items-start justify-between gap-3 rounded-lg border border-foreground/25 dark:border-border bg-card p-4 shadow-card-hover dark:shadow-card transition-all hover:border-primary/50 hover:shadow-card-elevated dark:hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="min-w-0">
        <div className="truncate text-xs font-medium text-foreground">{title}</div>
        <div className="mt-2">
          {isLoading ? (
            <span className="inline-block h-7 w-12 rounded bg-muted animate-pulse" />
          ) : (
            <span className="font-mono text-2xl font-bold tracking-tight tabular-nums text-foreground">
              {value}
            </span>
          )}
        </div>
        <div
          className={cn(
            'mt-2 truncate text-[10px] font-semibold uppercase tracking-wider',
            styles.label
          )}
        >
          {categoryLabel}
        </div>
      </div>

      <div
        className={cn(
          'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-transform group-hover:scale-105',
          styles.icon
        )}
      >
        <Icon className="h-4 w-4" />
      </div>
    </Link>
  );
}


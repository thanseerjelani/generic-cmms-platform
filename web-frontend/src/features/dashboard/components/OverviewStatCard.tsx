import type { ComponentType } from 'react';
import { Link } from 'react-router-dom';

import { cn } from '@/lib/utils';

export type OverviewStatTone = 'primary' | 'success' | 'warning' | 'destructive' | 'info' | 'neutral';

export interface OverviewStatCardProps {
  title: string;
  value: number | string;
  categoryLabel: string;
  icon: ComponentType<{ className?: string }>;
  to?: string;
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
  const baseClassName =
    'group flex items-start justify-between gap-1.5 rounded-lg border border-foreground/25 dark:border-border bg-card p-3 shadow-card-hover dark:shadow-card transition-all sm:gap-3 sm:p-4';

  const content = (
    <>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-medium leading-snug text-foreground sm:text-xs">
          {title}
        </div>
        <div className="mt-1.5 sm:mt-2">
          {isLoading ? (
            <span className="inline-block h-6 w-10 rounded bg-muted animate-pulse sm:h-7 sm:w-12" />
          ) : (
            <span className="font-mono text-xl font-bold tracking-tight tabular-nums text-foreground sm:text-2xl">
              {value}
            </span>
          )}
        </div>
        <div
          className={cn(
            'mt-1.5 text-[9px] font-semibold uppercase tracking-wide sm:mt-2 sm:truncate sm:text-[10px] sm:tracking-wider',
            styles.label
          )}
        >
          {categoryLabel}
        </div>
      </div>

      <div
        className={cn(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-transform sm:h-9 sm:w-9',
          to && 'group-hover:scale-105',
          styles.icon
        )}
      >
        <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
      </div>
    </>
  );

  if (to) {
    return (
      <Link
        to={to}
        className={cn(
          baseClassName,
          'hover:border-primary/50 hover:shadow-card-elevated dark:hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        )}
      >
        {content}
      </Link>
    );
  }

  return <div className={baseClassName}>{content}</div>;
}


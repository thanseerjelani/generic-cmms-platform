import type { ComponentType } from 'react';
import { Link } from 'react-router-dom';

import { cn } from '@/lib/utils';

export type HighlightTone = 'primary' | 'success' | 'warning' | 'destructive' | 'info';

export interface RatioHighlightCardProps {
  title: string;
  value: string | number;
  subtitle: string;
  icon: ComponentType<{ className?: string }>;
  tone?: HighlightTone;
  to?: string;
  isLoading?: boolean;
}

const ICON_TONE_CLASSES: Record<HighlightTone, string> = {
  primary: 'bg-primary/10 text-primary border-primary/20',
  success: 'bg-success/10 text-success border-success/20',
  warning: 'bg-warning/10 text-warning border-warning/20',
  destructive: 'bg-destructive/10 text-destructive border-destructive/20',
  info: 'bg-info/10 text-info border-info/20',
};

export function RatioHighlightCard({
  title,
  value,
  subtitle,
  icon: Icon,
  tone = 'primary',
  to,
  isLoading = false,
}: RatioHighlightCardProps) {
  const cardBody = (
    <>
      <div
        className={cn(
          'flex h-10 w-10 items-center justify-center rounded-lg border',
          ICON_TONE_CLASSES[tone]
        )}
      >
        <Icon className="h-5 w-5" />
      </div>

      <div className="mt-4 text-sm font-medium text-muted-foreground">{title}</div>

      <div className="mt-1">
        {isLoading ? (
          <span className="inline-block h-8 w-20 rounded bg-muted animate-pulse" />
        ) : (
          <span className="font-mono text-3xl font-bold tracking-tight tabular-nums text-foreground">
            {value}
          </span>
        )}
      </div>

      <p className="mt-1.5 text-xs text-muted-foreground">{subtitle}</p>
    </>
  );

  const baseClass =
    'flex flex-col rounded-lg border border-foreground/25 dark:border-border bg-card p-5 shadow-card-hover dark:shadow-card transition-all';

  if (to) {
    return (
      <Link
        to={to}
        className={cn(
          baseClass,
          'hover:border-primary/40 hover:shadow-card-elevated dark:hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        )}
      >
        {cardBody}
      </Link>
    );
  }

  return <div className={baseClass}>{cardBody}</div>;
}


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
          'flex h-9 w-9 items-center justify-center rounded-lg border sm:h-10 sm:w-10',
          ICON_TONE_CLASSES[tone]
        )}
      >
        <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
      </div>

      <div className="mt-3 text-xs font-medium text-muted-foreground sm:mt-4 sm:text-sm">
        {title}
      </div>

      <div className="mt-1">
        {isLoading ? (
          <span className="inline-block h-7 w-16 rounded bg-muted animate-pulse sm:h-8 sm:w-20" />
        ) : (
          <span className="font-mono text-2xl font-bold tracking-tight tabular-nums text-foreground sm:text-3xl">
            {value}
          </span>
        )}
      </div>

      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{subtitle}</p>
    </>
  );

  const baseClass =
    'flex flex-col rounded-lg border border-foreground/25 dark:border-border bg-card p-4 shadow-card-hover dark:shadow-card transition-all sm:p-5';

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


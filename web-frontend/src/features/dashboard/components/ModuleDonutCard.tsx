import type { ComponentType } from 'react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';

export type DonutTone =
  | 'success'
  | 'warning'
  | 'destructive'
  | 'info'
  | 'accent'
  | 'primary'
  | 'muted';

export interface DonutSegment {
  id: string;
  label: string;
  count: number;
  tone: DonutTone;
}

export interface ModuleDonutCardProps {
  title: string;
  subtitle: string;
  icon: ComponentType<{ className?: string }>;
  total: number;
  centerLabel: string;
  segments: DonutSegment[];
  actionLabel: string;
  actionTo: string;
  isLoading?: boolean;
  emptyText?: string;
}

const STROKE_CLASSES: Record<DonutTone, string> = {
  success: 'stroke-success',
  warning: 'stroke-warning',
  destructive: 'stroke-destructive',
  info: 'stroke-info',
  accent: 'stroke-accent',
  primary: 'stroke-primary',
  muted: 'stroke-muted-foreground/40',
};

const DOT_CLASSES: Record<DonutTone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  destructive: 'bg-destructive',
  info: 'bg-info',
  accent: 'bg-accent',
  primary: 'bg-primary',
  muted: 'bg-muted-foreground/50',
};

const RING_RADIUS = 38;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function ModuleDonutCard({
  title,
  subtitle,
  icon: Icon,
  total,
  centerLabel,
  segments,
  actionLabel,
  actionTo,
  isLoading = false,
  emptyText = 'No records yet',
}: ModuleDonutCardProps) {
  const segmentSum = segments.reduce((acc, s) => acc + Math.max(0, s.count), 0);

  let cumulativeFraction = 0;
  const arcs =
    segmentSum > 0
      ? segments
          .filter((s) => s.count > 0)
          .map((seg) => {
            const fraction = seg.count / segmentSum;
            const dashLength = fraction * RING_CIRCUMFERENCE;
            const dashOffset = -cumulativeFraction * RING_CIRCUMFERENCE;
            cumulativeFraction += fraction;
            return {
              ...seg,
              dashLength,
              dashOffset,
            };
          })
      : [];

  return (
    <div className="flex flex-col justify-between rounded-lg border border-border bg-card p-5 shadow-card">
      {/* Header */}
      <div className="flex items-start gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/40 text-muted-foreground">
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-foreground">{title}</h3>
          <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>
        </div>
      </div>

      {/* Center Donut Visualization */}
      <div className="my-5 flex flex-col items-center">
        {isLoading ? (
          <div className="h-28 w-28 rounded-full border-[10px] border-muted animate-pulse" />
        ) : (
          <div className="relative flex h-28 w-28 items-center justify-center">
            <svg
              viewBox="0 0 100 100"
              className="h-28 w-28 -rotate-90"
              role="img"
              aria-label={`${title}: ${total} ${centerLabel}`}
            >
              <circle
                cx="50"
                cy="50"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="11"
                className="stroke-muted/70"
              />
              {arcs.map((arc) => (
                <circle
                  key={arc.id}
                  cx="50"
                  cy="50"
                  r={RING_RADIUS}
                  fill="none"
                  strokeWidth="11"
                  strokeDasharray={`${arc.dashLength} ${RING_CIRCUMFERENCE}`}
                  strokeDashoffset={arc.dashOffset}
                  className={cn('transition-all duration-300', STROKE_CLASSES[arc.tone])}
                />
              ))}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
              <span className="font-mono text-xl font-bold tabular-nums text-foreground">
                {total}
              </span>
              <span className="max-w-[74px] truncate text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
                {centerLabel}
              </span>
            </div>
          </div>
        )}

        {/* Compact Legend */}
        {!isLoading && (
          <div className="mt-4 w-full space-y-1.5">
            {segmentSum === 0 ? (
              <p className="text-center text-xs text-muted-foreground">{emptyText}</p>
            ) : (
              segments.map((seg) => (
                <div
                  key={seg.id}
                  className="flex items-center justify-between text-xs text-muted-foreground"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={cn('h-2 w-2 shrink-0 rounded-full', DOT_CLASSES[seg.tone])}
                    />
                    <span className="truncate">{seg.label}</span>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-foreground">
                    {seg.count}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Footer CTA Button */}
      <Button variant="outline" size="sm" asChild className="w-full justify-center">
        <Link to={actionTo}>{actionLabel}</Link>
      </Button>
    </div>
  );
}

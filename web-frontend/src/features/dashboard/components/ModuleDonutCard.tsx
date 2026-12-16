import { useState, type ComponentType } from 'react';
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
  muted: 'stroke-muted-foreground/45',
};

const DOT_CLASSES: Record<DonutTone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  destructive: 'bg-destructive',
  info: 'bg-info',
  accent: 'bg-accent',
  primary: 'bg-primary',
  muted: 'bg-muted-foreground/55',
};

const RING_RADIUS = 46;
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
  const [hoveredId, setHoveredId] = useState<string | null>(null);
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
              pct: Math.round(fraction * 100),
              dashLength,
              dashOffset,
            };
          })
      : [];

  const activeSeg = arcs.find((a) => a.id === hoveredId) ?? null;

  return (
    <div className="flex flex-col justify-between rounded-lg border border-foreground/25 dark:border-border bg-card p-4 shadow-card-hover dark:shadow-card transition-all sm:p-5">
      {/* Header */}
      <div className="flex items-start gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/40 text-muted-foreground">
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold text-foreground">{title}</h3>
          <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>
        </div>
      </div>

      {/* Center Donut Visualization */}
      <div className="relative my-3 flex flex-col items-center sm:my-5">
        {/* Interactive Floating Tooltip */}
        {activeSeg && !isLoading && (
          <div
            role="tooltip"
            className="pointer-events-none absolute -top-3 z-10 flex items-center gap-2 whitespace-nowrap rounded-md border border-foreground/15 dark:border-border bg-popover px-2.5 py-1 text-xs font-medium text-popover-foreground shadow-card-elevated"
          >
            <span className={cn('h-2 w-2 rounded-full', DOT_CLASSES[activeSeg.tone])} />
            <span>{activeSeg.label}:</span>
            <span className="font-mono font-bold tabular-nums">
              {activeSeg.count} ({activeSeg.pct}%)
            </span>
          </div>
        )}

        {isLoading ? (
          <div className="h-32 w-32 rounded-full border-[11px] border-muted animate-pulse sm:h-36 sm:w-36" />
        ) : (
          <div className="relative flex aspect-square w-full max-w-[132px] items-center justify-center sm:max-w-[152px]">
            <svg
              viewBox="0 0 120 120"
              className="h-full w-full -rotate-90 overflow-visible"
              role="img"
              aria-label={`${title}: ${total} ${centerLabel}`}
              onMouseLeave={() => setHoveredId(null)}
            >
              <circle
                cx="60"
                cy="60"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="11"
                className="stroke-muted/70"
              />
              {arcs.map((arc) => {
                const isActive = hoveredId === arc.id;
                const isDimmed = hoveredId !== null && !isActive;
                return (
                  <circle
                    key={arc.id}
                    cx="60"
                    cy="60"
                    r={RING_RADIUS}
                    fill="none"
                    strokeWidth={isActive ? 13.5 : 11}
                    strokeDasharray={`${arc.dashLength} ${RING_CIRCUMFERENCE}`}
                    strokeDashoffset={arc.dashOffset}
                    tabIndex={0}
                    aria-label={`${arc.label}: ${arc.count} (${arc.pct}%)`}
                    onMouseEnter={() => setHoveredId(arc.id)}
                    onClick={() => setHoveredId((prev) => (prev === arc.id ? null : arc.id))}
                    onFocus={() => setHoveredId(arc.id)}
                    onBlur={() => setHoveredId(null)}
                    className={cn(
                      'cursor-pointer outline-none transition-all duration-200',
                      STROKE_CLASSES[arc.tone],
                      isDimmed && 'opacity-40'
                    )}
                  >
                    <title>{`${arc.label}: ${arc.count} (${arc.pct}%)`}</title>
                  </circle>
                );
              })}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
              <span className="font-mono text-2xl font-bold leading-none tabular-nums text-foreground">
                {total}
              </span>
              <span className="mt-1 max-w-[78px] truncate text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                {centerLabel}
              </span>
            </div>
          </div>
        )}

        {/* Compact Legend */}
        {!isLoading && (
          <div className="mt-4 w-full space-y-1">
            {segmentSum === 0 ? (
              <p className="text-center text-xs text-muted-foreground">{emptyText}</p>
            ) : (
              segments.map((seg) => {
                const pct = segmentSum > 0 ? Math.round((seg.count / segmentSum) * 100) : 0;
                const isActive = hoveredId === seg.id;
                return (
                  <div
                    key={seg.id}
                    onMouseEnter={() => seg.count > 0 && setHoveredId(seg.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() =>
                      seg.count > 0 && setHoveredId((prev) => (prev === seg.id ? null : seg.id))
                    }
                    title={`${seg.label}: ${seg.count} (${pct}%)`}
                    className={cn(
                      'flex items-center justify-between rounded px-1.5 py-1 text-xs text-muted-foreground transition-colors',
                      isActive ? 'bg-muted/70 text-foreground' : 'hover:bg-muted/40'
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn('h-2 w-2 shrink-0 rounded-full', DOT_CLASSES[seg.tone])}
                      />
                      <span className="truncate">{seg.label}</span>
                    </div>
                    <span className="font-mono font-semibold tabular-nums text-foreground">
                      {seg.count}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Footer CTA Button */}
      <Button
        variant="outline"
        size="sm"
        asChild
        className="min-h-[42px] w-full justify-center sm:min-h-0"
      >
        <Link to={actionTo}>{actionLabel}</Link>
      </Button>
    </div>
  );
}

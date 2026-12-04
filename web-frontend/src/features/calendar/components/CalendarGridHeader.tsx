/**
 * Calendar grid navigation bar: Prev / Next, Today button, period label, and View Switcher.
 */

import React from 'react';
import {
  Calendar as CalendarIcon,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  List,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { CalendarViewMode } from '@/features/calendar/types/calendar.types';

export interface CalendarGridHeaderProps {
  periodLabel: string;
  viewMode: CalendarViewMode;
  onViewModeChange: (mode: CalendarViewMode) => void;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
}

const VIEW_OPTIONS: ReadonlyArray<{
  value: CalendarViewMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: 'month', label: 'Month', icon: CalendarDays },
  { value: 'week', label: 'Week', icon: CalendarRange },
  { value: 'day', label: 'Day', icon: CalendarIcon },
  { value: 'agenda', label: 'Agenda', icon: List },
];

export const CalendarGridHeader: React.FC<CalendarGridHeaderProps> = ({
  periodLabel,
  viewMode,
  onViewModeChange,
  onPrev,
  onNext,
  onToday,
}) => {
  return (
    <div className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center rounded-md border border-border bg-background p-0.5">
          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous period"
            data-testid="calendar-prev-btn"
            className="inline-flex h-7 w-7 items-center justify-center rounded text-foreground hover:bg-muted transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onNext}
            aria-label="Next period"
            data-testid="calendar-next-btn"
            className="inline-flex h-7 w-7 items-center justify-center rounded text-foreground hover:bg-muted transition-colors"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onToday}
          leftIcon={<CalendarIcon className="h-3.5 w-3.5" />}
          data-testid="calendar-today-btn"
        >
          Today
        </Button>

        <h2
          data-testid="calendar-period-label"
          className="ml-1 font-display text-base font-bold tracking-tight text-foreground sm:text-lg"
        >
          {periodLabel}
        </h2>
      </div>

      {/* View Switcher */}
      <div
        role="tablist"
        aria-label="Calendar view mode"
        className="inline-flex items-center self-start rounded-lg border border-border bg-muted/50 p-1 sm:self-auto"
      >
        {VIEW_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = viewMode === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onViewModeChange(opt.value)}
              data-testid={`calendar-view-${opt.value}`}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-all ${
                active
                  ? 'bg-card text-foreground shadow-sm border border-border/80'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

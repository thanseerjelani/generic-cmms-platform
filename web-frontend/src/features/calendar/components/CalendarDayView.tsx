/**
 * Detailed Single-Day Schedule View with full CMMS telemetry cards.
 */

import React from 'react';
import {
  AlertCircle,
  CalendarPlus,
  Clock,
  MapPin,
  Repeat,
  User,
  Wrench,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { CalendarOccurrence } from '@/features/calendar/types/calendar.types';
import {
  formatDisplayTime,
  formatLocalDateKey,
} from '@/features/calendar/utils/calendar-date.utils';
import {
  CALENDAR_CATEGORY_META,
  CALENDAR_PRIORITY_META,
  CALENDAR_STATUS_META,
} from '@/features/calendar/utils/calendar-theme.utils';

export interface CalendarDayViewProps {
  anchorDate: Date;
  occurrences: CalendarOccurrence[];
  onSelectEvent: (occurrence: CalendarOccurrence) => void;
  onCreateForDate: (dateKey: string) => void;
}

export const CalendarDayView: React.FC<CalendarDayViewProps> = ({
  anchorDate,
  occurrences,
  onSelectEvent,
  onCreateForDate,
}) => {
  const dateKey = formatLocalDateKey(anchorDate);
  const dayOccurrences = occurrences.filter((occ) => occ.occurrenceDate === dateKey);
  const allDayItems = dayOccurrences.filter((occ) => occ.allDay);
  const timedItems = dayOccurrences.filter((occ) => !occ.allDay);

  const renderEventRow = (occ: CalendarOccurrence) => {
    const catMeta = CALENDAR_CATEGORY_META[occ.category];
    const statusMeta = CALENDAR_STATUS_META[occ.status];
    const prioMeta = CALENDAR_PRIORITY_META[occ.priority];
    const CatIcon = catMeta.icon;
    const StatusIcon = statusMeta.icon;

    return (
      <button
        key={occ.occurrenceKey}
        type="button"
        onClick={() => onSelectEvent(occ)}
        className={`flex w-full flex-col gap-2 rounded-xl border p-3.5 text-left transition-all hover:shadow-card-hover sm:flex-row sm:items-center sm:justify-between ${
          occ.isOverdue
            ? 'border-destructive/40 bg-destructive/5'
            : 'border-border bg-background hover:border-primary/40'
        }`}
      >
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${catMeta.badgeClass}`}
            >
              <CatIcon className="h-3 w-3" aria-hidden="true" />
              {catMeta.shortCode} · {catMeta.label}
            </span>

            <span className="font-mono text-xs text-muted-foreground">{occ.code}</span>

            {occ.recurrence !== 'NONE' && (
              <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                <Repeat className="h-2.5 w-2.5" aria-hidden="true" />
                {occ.recurrence}
              </span>
            )}

            {occ.isOverdue && (
              <span className="inline-flex items-center gap-1 rounded border border-destructive/30 bg-destructive/10 px-2 py-0.5 font-mono text-[10px] font-bold text-destructive">
                <AlertCircle className="h-3 w-3" aria-hidden="true" />
                {occ.overdueDays}d overdue
              </span>
            )}
          </div>

          <div className="text-sm font-semibold text-foreground">{occ.title}</div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {occ.allDay
                ? 'All Day'
                : `${formatDisplayTime(occ.startTime)}${
                    occ.endTime ? ` – ${formatDisplayTime(occ.endTime)}` : ''
                  }`}
            </span>

            {occ.locationName && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                {occ.locationName}
              </span>
            )}

            {occ.assetName && (
              <span className="inline-flex items-center gap-1">
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                {occ.assetName}
                {occ.assetCode ? ` (${occ.assetCode})` : ''}
              </span>
            )}

            {occ.assignee && (
              <span className="inline-flex items-center gap-1">
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                {occ.assignee}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[11px] font-medium ${prioMeta.badgeClass}`}
          >
            {prioMeta.label}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium ${statusMeta.badgeClass}`}
          >
            <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {statusMeta.label}
          </span>
        </div>
      </button>
    );
  };

  return (
    <div data-testid="calendar-day-view" className="space-y-5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5">
        <div className="text-xs text-muted-foreground">
          Showing <span className="font-mono font-semibold text-foreground">{dayOccurrences.length}</span>{' '}
          scheduled item(s) for <span className="font-mono font-semibold text-foreground">{dateKey}</span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onCreateForDate(dateKey)}
          leftIcon={<CalendarPlus className="h-3.5 w-3.5" />}
        >
          Add Event on This Day
        </Button>
      </div>

      {dayOccurrences.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 py-12 text-center">
          <CalendarPlus className="mb-2 h-8 w-8 text-muted-foreground/70" aria-hidden="true" />
          <div className="text-sm font-semibold text-foreground">No events scheduled for this day</div>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Schedule a preventive maintenance task, inspection, or work order for {dateKey}.
          </p>
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="mt-4"
            onClick={() => onCreateForDate(dateKey)}
          >
            Schedule Event
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {allDayItems.length > 0 && (
            <div className="space-y-2">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                All-Day Schedules ({allDayItems.length})
              </div>
              <div className="space-y-2">{allDayItems.map(renderEventRow)}</div>
            </div>
          )}

          {timedItems.length > 0 && (
            <div className="space-y-2">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Timed Schedule ({timedItems.length})
              </div>
              <div className="space-y-2">{timedItems.map(renderEventRow)}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * Monthly 7-column (Mon–Sun) calendar grid view.
 * Clicking a day opens creation for that date; clicking an event opens details;
 * clicking "+N more" drills down into Day View for that date.
 */

import React, { useMemo } from 'react';
import { Plus } from 'lucide-react';
import type { CalendarOccurrence } from '@/features/calendar/types/calendar.types';
import {
  WEEKDAY_LABELS_MON_FIRST,
  formatLocalDateKey,
  getMonthGridDays,
} from '@/features/calendar/utils/calendar-date.utils';
import { CalendarEventChip } from './CalendarEventChip';

export interface CalendarMonthViewProps {
  anchorDate: Date;
  todayKey: string;
  occurrences: CalendarOccurrence[];
  onSelectEvent: (occurrence: CalendarOccurrence) => void;
  onCreateForDate: (dateKey: string) => void;
  onInspectDay: (dateKey: string) => void;
}

const MAX_CHIPS_PER_DAY = 3;

export const CalendarMonthView: React.FC<CalendarMonthViewProps> = ({
  anchorDate,
  todayKey,
  occurrences,
  onSelectEvent,
  onCreateForDate,
  onInspectDay,
}) => {
  const days = useMemo(() => getMonthGridDays(anchorDate), [anchorDate]);
  const activeMonth = anchorDate.getMonth();

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarOccurrence[]>();
    for (const occ of occurrences) {
      const list = map.get(occ.occurrenceDate);
      if (list) list.push(occ);
      else map.set(occ.occurrenceDate, [occ]);
    }
    return map;
  }, [occurrences]);

  return (
    <div data-testid="calendar-month-view" className="overflow-x-auto">
      <div className="min-w-[720px]">
        {/* Weekday Header Row */}
        <div className="grid grid-cols-7 border-b border-border bg-muted/40">
          {WEEKDAY_LABELS_MON_FIRST.map((dayLabel) => (
            <div
              key={dayLabel}
              className="px-3 py-2 text-center text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              {dayLabel}
            </div>
          ))}
        </div>

        {/* Day Cells */}
        <div className="grid grid-cols-7 divide-x divide-y divide-border">
          {days.map((day) => {
            const dateKey = formatLocalDateKey(day);
            const isCurrentMonth = day.getMonth() === activeMonth;
            const isToday = dateKey === todayKey;
            const dayEvents = eventsByDay.get(dateKey) ?? [];
            const visibleEvents = dayEvents.slice(0, MAX_CHIPS_PER_DAY);
            const overflowCount = dayEvents.length - visibleEvents.length;

            return (
              <div
                key={dateKey}
                data-testid={`calendar-day-cell-${dateKey}`}
                onClick={() => onCreateForDate(dateKey)}
                className={`group relative min-h-[116px] cursor-pointer p-2 transition-colors ${
                  isToday
                    ? 'bg-primary/5 ring-1 ring-inset ring-primary/60'
                    : isCurrentMonth
                      ? 'bg-card hover:bg-muted/25'
                      : 'bg-muted/25 text-muted-foreground hover:bg-muted/40'
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onInspectDay(dateKey);
                    }}
                    title={`View schedule for ${dateKey}`}
                    className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-md px-1 font-mono text-xs tabular-nums transition-colors ${
                      isToday
                        ? 'bg-primary font-bold text-primary-foreground'
                        : isCurrentMonth
                          ? 'font-semibold text-foreground hover:bg-muted'
                          : 'font-medium text-muted-foreground hover:bg-muted'
                    }`}
                  >
                    {day.getDate()}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCreateForDate(dateKey);
                    }}
                    aria-label={`Add event on ${dateKey}`}
                    className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="space-y-1">
                  {visibleEvents.map((occ) => (
                    <CalendarEventChip
                      key={occ.occurrenceKey}
                      occurrence={occ}
                      compact
                      onClick={onSelectEvent}
                    />
                  ))}

                  {overflowCount > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspectDay(dateKey);
                      }}
                      className="w-full rounded px-1.5 py-0.5 text-left font-mono text-[11px] font-medium text-primary hover:bg-primary/10"
                    >
                      +{overflowCount} more
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

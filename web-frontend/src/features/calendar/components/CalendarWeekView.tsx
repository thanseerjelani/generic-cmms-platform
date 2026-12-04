/**
 * 7-day (Mon–Sun) Week Schedule View.
 */

import React, { useMemo } from 'react';
import { MapPin, Plus } from 'lucide-react';
import type { CalendarOccurrence } from '@/features/calendar/types/calendar.types';
import {
  formatDisplayTime,
  formatLocalDateKey,
  getWeekGridDays,
} from '@/features/calendar/utils/calendar-date.utils';
import {
  CALENDAR_CATEGORY_META,
  CALENDAR_PRIORITY_META,
} from '@/features/calendar/utils/calendar-theme.utils';

export interface CalendarWeekViewProps {
  anchorDate: Date;
  todayKey: string;
  occurrences: CalendarOccurrence[];
  onSelectEvent: (occurrence: CalendarOccurrence) => void;
  onCreateForDate: (dateKey: string) => void;
}

export const CalendarWeekView: React.FC<CalendarWeekViewProps> = ({
  anchorDate,
  todayKey,
  occurrences,
  onSelectEvent,
  onCreateForDate,
}) => {
  const weekDays = useMemo(() => getWeekGridDays(anchorDate), [anchorDate]);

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
    <div
      data-testid="calendar-week-view"
      className="grid grid-cols-1 divide-y divide-border md:grid-cols-7 md:divide-x md:divide-y-0"
    >
      {weekDays.map((day) => {
        const dateKey = formatLocalDateKey(day);
        const isToday = dateKey === todayKey;
        const dayEvents = eventsByDay.get(dateKey) ?? [];
        const weekdayShort = day.toLocaleDateString('en-US', { weekday: 'short' });

        return (
          <div
            key={dateKey}
            className={`flex min-h-[260px] flex-col ${
              isToday ? 'bg-primary/5' : 'bg-card'
            }`}
          >
            {/* Day Header */}
            <div
              className={`flex items-center justify-between border-b border-border px-3 py-2.5 ${
                isToday ? 'bg-primary/10' : 'bg-muted/30'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {weekdayShort}
                </span>
                <span
                  className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-md px-1 font-mono text-xs tabular-nums ${
                    isToday
                      ? 'bg-primary font-bold text-primary-foreground'
                      : 'font-semibold text-foreground'
                  }`}
                >
                  {day.getDate()}
                </span>
              </div>

              <button
                type="button"
                onClick={() => onCreateForDate(dateKey)}
                aria-label={`Schedule event on ${dateKey}`}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Day Event List */}
            <div className="flex-1 space-y-2 p-2">
              {dayEvents.length === 0 ? (
                <button
                  type="button"
                  onClick={() => onCreateForDate(dateKey)}
                  className="flex h-full min-h-[80px] w-full items-center justify-center rounded-lg border border-dashed border-transparent text-[11px] text-muted-foreground/70 hover:border-border hover:bg-muted/30 hover:text-foreground transition-colors"
                >
                  + Schedule
                </button>
              ) : (
                dayEvents.map((occ) => {
                  const catMeta = CALENDAR_CATEGORY_META[occ.category];
                  const prioMeta = CALENDAR_PRIORITY_META[occ.priority];
                  const Icon = catMeta.icon;
                  return (
                    <button
                      key={occ.occurrenceKey}
                      type="button"
                      onClick={() => onSelectEvent(occ)}
                      className={`w-full rounded-lg border p-2 text-left transition-all hover:shadow-card-hover ${
                        occ.isOverdue
                          ? 'border-destructive/40 bg-destructive/10'
                          : 'border-border bg-background hover:border-primary/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${catMeta.badgeClass}`}
                        >
                          <Icon className="h-2.5 w-2.5" aria-hidden="true" />
                          {catMeta.shortCode}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${prioMeta.badgeClass}`}
                        >
                          {prioMeta.label}
                        </span>
                      </div>

                      <div className="mt-1.5 text-xs font-semibold text-foreground line-clamp-2">
                        {occ.title}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                        <span>
                          {occ.allDay
                            ? 'All day'
                            : `${formatDisplayTime(occ.startTime)}${
                                occ.endTime ? ` – ${formatDisplayTime(occ.endTime)}` : ''
                              }`}
                        </span>
                        {occ.isOverdue && (
                          <span className="font-semibold text-destructive">
                            {occ.overdueDays}d overdue
                          </span>
                        )}
                      </div>

                      {occ.locationName && (
                        <div className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground truncate">
                          <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{occ.locationName}</span>
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

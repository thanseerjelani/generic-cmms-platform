/**
 * Chronological Agenda / List View grouped by date.
 * Optimized for high-density scanning on desktop and touch ergonomics on mobile.
 */

import React, { useMemo } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Clock,
  MapPin,
  Plus,
  Repeat,
  Wrench,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { CalendarOccurrence } from '@/features/calendar/types/calendar.types';
import {
  formatDisplayTime,
  parseLocalDate,
} from '@/features/calendar/utils/calendar-date.utils';
import {
  CALENDAR_CATEGORY_META,
  CALENDAR_PRIORITY_META,
  CALENDAR_STATUS_META,
} from '@/features/calendar/utils/calendar-theme.utils';

export interface CalendarAgendaViewProps {
  todayKey: string;
  occurrences: CalendarOccurrence[];
  onSelectEvent: (occurrence: CalendarOccurrence) => void;
  onCreateEvent: () => void;
}

export const CalendarAgendaView: React.FC<CalendarAgendaViewProps> = ({
  todayKey,
  occurrences,
  onSelectEvent,
  onCreateEvent,
}) => {
  const grouped = useMemo(() => {
    const groups: Array<{ dateKey: string; items: CalendarOccurrence[] }> = [];
    const byDate = new Map<string, CalendarOccurrence[]>();

    for (const occ of occurrences) {
      const existing = byDate.get(occ.occurrenceDate);
      if (existing) {
        existing.push(occ);
      } else {
        const list = [occ];
        byDate.set(occ.occurrenceDate, list);
        groups.push({ dateKey: occ.occurrenceDate, items: list });
      }
    }

    return groups;
  }, [occurrences]);

  if (grouped.length === 0) {
    return (
      <div
        data-testid="calendar-agenda-view"
        className="flex flex-col items-center justify-center p-12 text-center"
      >
        <CalendarDays className="mb-2 h-8 w-8 text-muted-foreground/70" aria-hidden="true" />
        <div className="text-sm font-semibold text-foreground">
          No maintenance events in this period
        </div>
        <p className="mt-1 max-w-sm text-xs text-muted-foreground">
          Adjust your active filters or schedule a new work order, PM task, or inspection.
        </p>
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="mt-4"
          leftIcon={<Plus className="h-3.5 w-3.5" />}
          onClick={onCreateEvent}
        >
          Schedule Event
        </Button>
      </div>
    );
  }

  return (
    <div data-testid="calendar-agenda-view" className="divide-y divide-border">
      {grouped.map(({ dateKey, items }) => {
        const dateObj = parseLocalDate(dateKey);
        const isToday = dateKey === todayKey;
        const formattedDay = dateObj.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });

        return (
          <div key={dateKey} className="p-4">
            <div className="mb-2.5 flex items-center gap-2">
              <span
                className={`font-display text-sm font-bold ${
                  isToday ? 'text-primary' : 'text-foreground'
                }`}
              >
                {formattedDay}
              </span>
              {isToday && (
                <span className="rounded-full bg-primary px-2 py-0.5 font-mono text-[10px] font-semibold text-primary-foreground">
                  TODAY
                </span>
              )}
              <span className="font-mono text-xs text-muted-foreground">
                ({items.length})
              </span>
            </div>

            <div className="space-y-2">
              {items.map((occ) => {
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
                    className={`flex min-h-[44px] w-full flex-col gap-2 rounded-lg border p-3 text-left transition-all hover:shadow-card-hover md:flex-row md:items-center md:justify-between ${
                      occ.isOverdue
                        ? 'border-destructive/40 bg-destructive/5'
                        : 'border-border bg-background hover:border-primary/40'
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        className={`mt-0.5 inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold shrink-0 ${catMeta.badgeClass}`}
                      >
                        <CatIcon className="h-3 w-3" aria-hidden="true" />
                        {catMeta.shortCode}
                      </span>

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {occ.code}
                          </span>
                          <span className="text-sm font-semibold text-foreground">
                            {occ.title}
                          </span>
                          {occ.recurrence !== 'NONE' && (
                            <Repeat
                              className="h-3 w-3 text-muted-foreground"
                              aria-label="Recurring schedule"
                            />
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {occ.allDay
                              ? 'All Day'
                              : `${formatDisplayTime(occ.startTime)}${
                                  occ.endTime ? ` – ${formatDisplayTime(occ.endTime)}` : ''
                                }`}
                          </span>
                          {occ.locationName && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3" aria-hidden="true" />
                              {occ.locationName}
                            </span>
                          )}
                          {occ.assetName && (
                            <span className="inline-flex items-center gap-1">
                              <Wrench className="h-3 w-3" aria-hidden="true" />
                              {occ.assetName}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {occ.isOverdue && (
                        <span className="inline-flex items-center gap-1 rounded border border-destructive/30 bg-destructive/10 px-2 py-0.5 font-mono text-[10px] font-bold text-destructive">
                          <AlertCircle className="h-3 w-3" aria-hidden="true" />
                          {occ.overdueDays}d overdue
                        </span>
                      )}
                      <span
                        className={`rounded border px-2 py-0.5 font-mono text-[11px] ${prioMeta.badgeClass}`}
                      >
                        {prioMeta.label}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium ${statusMeta.badgeClass}`}
                      >
                        <StatusIcon className="h-3 w-3" aria-hidden="true" />
                        {statusMeta.label}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};

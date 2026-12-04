/**
 * "Up Next" collapsible priority strip showing overdue and upcoming open events.
 */

import React, { useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
} from 'lucide-react';
import type { CalendarOccurrence } from '@/features/calendar/types/calendar.types';
import { formatShortDate } from '@/features/calendar/utils/calendar-date.utils';
import { CALENDAR_CATEGORY_META } from '@/features/calendar/utils/calendar-theme.utils';

export interface CalendarUpNextStripProps {
  items: CalendarOccurrence[];
  todayKey: string;
  onSelectEvent: (occurrence: CalendarOccurrence) => void;
}

export const CalendarUpNextStrip: React.FC<CalendarUpNextStripProps> = ({
  items,
  todayKey,
  onSelectEvent,
}) => {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <section
      aria-label="Up Next schedule alerts"
      data-testid="calendar-up-next-strip"
      className="rounded-xl border border-border bg-card p-3.5 shadow-card"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          className="inline-flex items-center gap-2 text-left text-xs font-semibold text-foreground hover:text-primary transition-colors"
        >
          <Clock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <span>Up Next</span>
          <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
            {items.length}
          </span>
          {collapsed ? (
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
          )}
        </button>

        {items.some((i) => i.isOverdue) && (
          <span className="inline-flex items-center gap-1 rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-destructive">
            <AlertCircle className="h-3 w-3" aria-hidden="true" />
            {items.filter((i) => i.isOverdue).length} overdue
          </span>
        )}
      </div>

      {!collapsed && (
        <div className="mt-3">
          {items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
              No overdue or upcoming maintenance events in the next 14 days.
            </div>
          ) : (
            <div className="flex gap-2.5 overflow-x-auto pb-1">
              {items.map((item) => {
                const catMeta = CALENDAR_CATEGORY_META[item.category];
                const isDueToday = !item.isOverdue && item.occurrenceDate === todayKey;

                return (
                  <button
                    key={item.occurrenceKey}
                    type="button"
                    onClick={() => onSelectEvent(item)}
                    data-testid={`up-next-card-${item.id}`}
                    className={`group flex min-w-[230px] max-w-[280px] shrink-0 items-center justify-between gap-2.5 rounded-lg border p-2.5 text-left transition-all hover:shadow-card-hover ${
                      item.isOverdue
                        ? 'border-destructive/40 bg-destructive/5 hover:border-destructive/60'
                        : 'border-border bg-background hover:border-primary/40'
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <span
                        className={`mt-1 h-7 w-1 shrink-0 rounded-full ${
                          item.isOverdue ? 'bg-destructive' : catMeta.dotClass
                        }`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] font-semibold text-muted-foreground">
                            {catMeta.shortCode}
                          </span>
                          <span className="truncate text-xs font-semibold text-foreground group-hover:text-primary">
                            {item.title}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums">
                          {item.isOverdue ? (
                            <span className="font-semibold text-destructive">
                              {item.overdueDays}d overdue
                            </span>
                          ) : isDueToday ? (
                            <span className="font-semibold text-primary">Due today</span>
                          ) : (
                            <span className="text-muted-foreground">Upcoming</span>
                          )}
                          <span className="text-muted-foreground">
                            {formatShortDate(item.occurrenceDate)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

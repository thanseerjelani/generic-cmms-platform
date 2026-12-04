/**
 * Focused Category Box displayed when a single Legend category is selected.
 * Shows the matching events for that category directly inside the box, with
 * click-to-inspect, quick Add button, and All Events reset action.
 */

import React from 'react';
import {
  AlertCircle,
  Clock,
  MapPin,
  Plus,
  Repeat,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type {
  CalendarEvent,
  CalendarOccurrence,
} from '@/features/calendar/types/calendar.types';
import {
  diffDaysBetweenKeys,
  formatDisplayTime,
  formatShortDate,
} from '@/features/calendar/utils/calendar-date.utils';
import {
  CALENDAR_PRIORITY_META,
  CALENDAR_STATUS_META,
  type CategoryMeta,
} from '@/features/calendar/utils/calendar-theme.utils';

export interface CalendarCategoryBoxProps {
  categoryMeta: CategoryMeta;
  events: CalendarEvent[];
  todayKey: string;
  onSelectEvent: (occurrence: CalendarOccurrence) => void;
  onAddCategoryEvent: () => void;
  onCloseCategory: () => void;
}

function toOccurrence(ev: CalendarEvent, todayKey: string): CalendarOccurrence {
  const isOpen = ev.status === 'SCHEDULED' || ev.status === 'IN_PROGRESS';
  const overdueDays =
    isOpen && ev.endDate < todayKey ? diffDaysBetweenKeys(ev.endDate, todayKey) : 0;

  return {
    ...ev,
    occurrenceKey: `${ev.id}::${ev.startDate}`,
    sourceEventId: ev.id,
    occurrenceDate: ev.startDate,
    isRecurringInstance: false,
    overdueDays,
    isOverdue: overdueDays > 0,
  };
}

export const CalendarCategoryBox: React.FC<CalendarCategoryBoxProps> = ({
  categoryMeta,
  events,
  todayKey,
  onSelectEvent,
  onAddCategoryEvent,
  onCloseCategory,
}) => {
  const Icon = categoryMeta.icon;
  const occurrences = events
    .map((ev) => toOccurrence(ev, todayKey))
    .sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      return a.startDate.localeCompare(b.startDate);
    });

  return (
    <section
      aria-label={`${categoryMeta.label} details`}
      data-testid="calendar-active-category-banner"
      className={`animate-fade-in-fast rounded-xl border p-3.5 shadow-card ${categoryMeta.badgeClass}`}
    >
      {/* Box Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <h2 className="font-display text-sm font-bold">{categoryMeta.label} Only</h2>
          <span className="rounded-full bg-background/90 px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground tabular-nums">
            {occurrences.length} matching
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="bg-background/90 text-foreground hover:bg-background"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={onAddCategoryEvent}
            data-testid="calendar-category-box-add-btn"
          >
            Add {categoryMeta.shortCode}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-foreground hover:bg-background/60"
            leftIcon={<X className="h-3.5 w-3.5" />}
            onClick={onCloseCategory}
            data-testid="calendar-category-box-close-btn"
          >
            All Events
          </Button>
        </div>
      </div>

      {/* Matching Events Inside the Box */}
      <div className="mt-3">
        {occurrences.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-background/90 px-3.5 py-3 text-xs text-muted-foreground">
            <span>No {categoryMeta.label.toLowerCase()} match your active filters.</span>
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={onAddCategoryEvent}
            >
              Schedule {categoryMeta.shortCode}
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {occurrences.map((occ) => {
              const statusMeta = CALENDAR_STATUS_META[occ.status];
              const prioMeta = CALENDAR_PRIORITY_META[occ.priority];
              const StatusIcon = statusMeta.icon;

              return (
                <button
                  key={occ.occurrenceKey}
                  type="button"
                  onClick={() => onSelectEvent(occ)}
                  data-testid={`category-box-item-${occ.id}`}
                  className={`flex w-full flex-col justify-between gap-2 rounded-lg border bg-card p-3 text-left text-foreground transition-all hover:shadow-card-hover ${
                    occ.isOverdue
                      ? 'border-destructive/50 hover:border-destructive'
                      : 'border-border hover:border-primary/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] font-semibold text-muted-foreground">
                          {occ.code}
                        </span>
                        {occ.recurrence !== 'NONE' && (
                          <span className="inline-flex items-center gap-0.5 rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            <Repeat className="h-2.5 w-2.5" aria-hidden="true" />
                            {occ.recurrence}
                          </span>
                        )}
                        {occ.isOverdue && (
                          <span className="inline-flex items-center gap-1 rounded border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-destructive">
                            <AlertCircle className="h-2.5 w-2.5" aria-hidden="true" />
                            {occ.overdueDays}d overdue
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-semibold text-foreground line-clamp-1 sm:text-sm">
                        {occ.title}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${prioMeta.badgeClass}`}
                      >
                        {prioMeta.label}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${statusMeta.badgeClass}`}
                      >
                        <StatusIcon className="h-3 w-3" aria-hidden="true" />
                        {statusMeta.label}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {formatShortDate(occ.startDate)}
                      {' · '}
                      {occ.allDay
                        ? 'All Day'
                        : `${formatDisplayTime(occ.startTime)}${
                            occ.endTime ? ` – ${formatDisplayTime(occ.endTime)}` : ''
                          }`}
                    </span>
                    {occ.locationName && (
                      <span className="inline-flex items-center gap-1 truncate">
                        <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{occ.locationName}</span>
                      </span>
                    )}
                    {occ.assetName && (
                      <span className="inline-flex items-center gap-1 truncate">
                        <Wrench className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{occ.assetName}</span>
                      </span>
                    )}
                    {occ.assignee && (
                      <span className="inline-flex items-center gap-1 truncate">
                        <User className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{occ.assignee}</span>
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};

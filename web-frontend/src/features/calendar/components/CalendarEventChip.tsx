/**
 * Standardized Calendar Event Pill used across Month, Week, and Day cells.
 * Pairs category semantic tokens with non-color redundant icon + overdue marker.
 */

import React from 'react';
import { AlertCircle, CheckCircle2, Repeat } from 'lucide-react';
import type { CalendarOccurrence } from '@/features/calendar/types/calendar.types';
import { formatDisplayTime } from '@/features/calendar/utils/calendar-date.utils';
import { CALENDAR_CATEGORY_META } from '@/features/calendar/utils/calendar-theme.utils';

export interface CalendarEventChipProps {
  occurrence: CalendarOccurrence;
  compact?: boolean;
  onClick: (occurrence: CalendarOccurrence) => void;
}

export const CalendarEventChip: React.FC<CalendarEventChipProps> = ({
  occurrence,
  compact = false,
  onClick,
}) => {
  const catMeta = CALENDAR_CATEGORY_META[occurrence.category];
  const Icon = catMeta.icon;
  const isCompleted = occurrence.status === 'COMPLETED';
  const isCancelled = occurrence.status === 'CANCELLED';

  const chipStyle = occurrence.isOverdue
    ? 'border-destructive/50 bg-destructive/10 text-destructive hover:bg-destructive/15'
    : isCompleted
      ? 'border-success/35 bg-success/10 text-success hover:bg-success/15 opacity-85'
      : isCancelled
        ? 'border-border bg-muted/60 text-muted-foreground line-through opacity-70'
        : catMeta.chipClass;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick(occurrence);
      }}
      data-testid={`calendar-event-chip-${occurrence.id}`}
      title={`${occurrence.code} · ${occurrence.title}${occurrence.isOverdue ? ` (${occurrence.overdueDays}d overdue)` : ''}`}
      className={`group flex w-full items-center gap-1 rounded border px-1.5 text-left transition-colors ${
        compact ? 'py-0.5 text-[11px]' : 'py-1 text-xs'
      } ${chipStyle}`}
    >
      {occurrence.isOverdue ? (
        <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
      ) : isCompleted ? (
        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
      ) : (
        <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      )}

      {!occurrence.allDay && occurrence.startTime && (
        <span className="hidden sm:inline shrink-0 font-mono text-[10px] tabular-nums opacity-90">
          {formatDisplayTime(occurrence.startTime)}
        </span>
      )}

      <span className="min-w-0 flex-1 truncate font-medium">{occurrence.title}</span>

      {occurrence.recurrence !== 'NONE' && (
        <Repeat className="h-2.5 w-2.5 shrink-0 opacity-75" aria-label="Recurring schedule" />
      )}
    </button>
  );
};

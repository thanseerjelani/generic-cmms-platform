/**
 * Pure local-timezone date math, recurrence expansion, and formatting helpers
 * for the MaintOps Maintenance Calendar.
 */

import type {
  CalendarEvent,
  CalendarOccurrence,
  CalendarRecurrence,
  CalendarViewMode,
} from '@/features/calendar/types/calendar.types';

export const WEEKDAY_LABELS_MON_FIRST = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayDateKey(now: Date = new Date()): string {
  return formatLocalDateKey(now);
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  return next;
}

export function addMonthsSafe(date: Date, months: number): Date {
  const targetMonth = date.getMonth() + months;
  const firstOfTarget = new Date(date.getFullYear(), targetMonth, 1);
  const lastDayOfTarget = new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth() + 1,
    0,
  ).getDate();
  return new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth(),
    Math.min(date.getDate(), lastDayOfTarget),
  );
}

export function diffDaysBetweenKeys(fromDateKey: string, toDateKey: string): number {
  const from = parseLocalDate(fromDateKey);
  const to = parseLocalDate(toDateKey);
  const utcFrom = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const utcTo = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((utcTo - utcFrom) / (1000 * 60 * 60 * 24));
}

/**
 * Returns Monday (index 0) through Sunday (index 6) for a local Date.
 */
export function getMondayFirstWeekdayIndex(date: Date): number {
  return (date.getDay() + 6) % 7;
}

export function getStartOfWeekMon(date: Date): Date {
  return addDays(date, -getMondayFirstWeekdayIndex(date));
}

export function getMonthGridDays(anchorDate: Date): Date[] {
  const firstOfMonth = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
  const lastOfMonth = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 1, 0);
  const start = getStartOfWeekMon(firstOfMonth);
  const trailingOffset = 6 - getMondayFirstWeekdayIndex(lastOfMonth);
  const end = addDays(lastOfMonth, trailingOffset);

  const days: Date[] = [];
  let cursor = start;
  while (cursor <= end) {
    days.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return days;
}

export function getWeekGridDays(anchorDate: Date): Date[] {
  const start = getStartOfWeekMon(anchorDate);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function getVisibleRangeKeys(
  anchorDate: Date,
  view: CalendarViewMode,
): { startKey: string; endKey: string } {
  if (view === 'day') {
    const key = formatLocalDateKey(anchorDate);
    return { startKey: key, endKey: key };
  }
  if (view === 'week') {
    const days = getWeekGridDays(anchorDate);
    return {
      startKey: formatLocalDateKey(days[0]),
      endKey: formatLocalDateKey(days[days.length - 1]),
    };
  }
  if (view === 'agenda') {
    const first = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
    const last = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 1, 0);
    return {
      startKey: formatLocalDateKey(first),
      endKey: formatLocalDateKey(last),
    };
  }
  const monthDays = getMonthGridDays(anchorDate);
  return {
    startKey: formatLocalDateKey(monthDays[0]),
    endKey: formatLocalDateKey(monthDays[monthDays.length - 1]),
  };
}

export function navigatePeriod(
  anchorDate: Date,
  view: CalendarViewMode,
  direction: -1 | 1,
): Date {
  if (view === 'day') return addDays(anchorDate, direction);
  if (view === 'week') return addDays(anchorDate, direction * 7);
  return addMonthsSafe(anchorDate, direction);
}

export function formatPeriodLabel(anchorDate: Date, view: CalendarViewMode): string {
  if (view === 'day') {
    return anchorDate.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  if (view === 'week') {
    const days = getWeekGridDays(anchorDate);
    const first = days[0];
    const last = days[6];
    const sameMonth = first.getMonth() === last.getMonth();
    const sameYear = first.getFullYear() === last.getFullYear();

    if (sameMonth && sameYear) {
      const month = first.toLocaleDateString('en-US', { month: 'short' });
      return `${month} ${first.getDate()} – ${last.getDate()}, ${first.getFullYear()}`;
    }
    if (sameYear) {
      const fStr = first.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const lStr = last.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      return `${fStr} – ${lStr}, ${first.getFullYear()}`;
    }
    const fStr = first.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const lStr = last.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    return `${fStr} – ${lStr}`;
  }
  return anchorDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function formatDisplayTime(timeStr?: string): string {
  if (!timeStr) return '';
  const [hStr, mStr] = timeStr.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return timeStr;
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatShortDate(dateKey: string): string {
  return parseLocalDate(dateKey).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function advanceByRecurrence(date: Date, recurrence: CalendarRecurrence): Date {
  switch (recurrence) {
    case 'DAILY':
      return addDays(date, 1);
    case 'WEEKLY':
      return addDays(date, 7);
    case 'MONTHLY':
      return addMonthsSafe(date, 1);
    case 'QUARTERLY':
      return addMonthsSafe(date, 3);
    case 'YEARLY':
      return addMonthsSafe(date, 12);
    default:
      return date;
  }
}

function buildOccurrence(
  event: CalendarEvent,
  occurrenceDateKey: string,
  instanceEndKey: string,
  isRecurringInstance: boolean,
  todayKey: string,
): CalendarOccurrence {
  const isOpen = event.status === 'SCHEDULED' || event.status === 'IN_PROGRESS';
  const overdueDays = isOpen && instanceEndKey < todayKey ? diffDaysBetweenKeys(instanceEndKey, todayKey) : 0;

  return {
    ...event,
    occurrenceKey: `${event.id}::${occurrenceDateKey}`,
    sourceEventId: event.id,
    occurrenceDate: occurrenceDateKey,
    isRecurringInstance,
    overdueDays,
    isOverdue: overdueDays > 0,
  };
}

/**
 * Expands base events (including multi-day spans and recurring schedules)
 * into per-day CalendarOccurrence records within [rangeStartKey, rangeEndKey].
 */
export function expandEventsForRange(
  events: CalendarEvent[],
  rangeStartKey: string,
  rangeEndKey: string,
  todayKey: string = getTodayDateKey(),
): CalendarOccurrence[] {
  const occurrences: CalendarOccurrence[] = [];
  const rangeEnd = parseLocalDate(rangeEndKey);

  for (const event of events) {
    const durationDays = Math.max(0, diffDaysBetweenKeys(event.startDate, event.endDate));

    if (event.recurrence === 'NONE' || event.status === 'CANCELLED') {
      const start = parseLocalDate(event.startDate);
      for (let offset = 0; offset <= durationDays; offset += 1) {
        const dayKey = formatLocalDateKey(addDays(start, offset));
        if (dayKey >= rangeStartKey && dayKey <= rangeEndKey) {
          occurrences.push(buildOccurrence(event, dayKey, event.endDate, false, todayKey));
        }
      }
      continue;
    }

    let cursorStart = parseLocalDate(event.startDate);
    let iterations = 0;
    const MAX_OCCURRENCES = 240;

    while (cursorStart <= rangeEnd && iterations < MAX_OCCURRENCES) {
      const cursorStartKey = formatLocalDateKey(cursorStart);
      const cursorEndKey = formatLocalDateKey(addDays(cursorStart, durationDays));

      if (cursorEndKey >= rangeStartKey && cursorStartKey <= rangeEndKey) {
        for (let offset = 0; offset <= durationDays; offset += 1) {
          const dayKey = formatLocalDateKey(addDays(cursorStart, offset));
          if (dayKey >= rangeStartKey && dayKey <= rangeEndKey) {
            occurrences.push(
              buildOccurrence(event, dayKey, cursorEndKey, iterations > 0, todayKey),
            );
          }
        }
      }

      cursorStart = advanceByRecurrence(cursorStart, event.recurrence);
      iterations += 1;
    }
  }

  return occurrences.sort((a, b) => {
    if (a.occurrenceDate !== b.occurrenceDate) {
      return a.occurrenceDate.localeCompare(b.occurrenceDate);
    }
    if (a.allDay !== b.allDay) {
      return a.allDay ? -1 : 1;
    }
    return (a.startTime ?? '').localeCompare(b.startTime ?? '');
  });
}

/**
 * Computes open overdue and upcoming items for the "Up Next" alert strip,
 * deduplicated per sourceEventId so recurring items don't flood the queue.
 */
export function getUpNextOccurrences(
  events: CalendarEvent[],
  todayKey: string = getTodayDateKey(),
  horizonDays: number = 14,
): CalendarOccurrence[] {
  const futureEndKey = formatLocalDateKey(addDays(parseLocalDate(todayKey), horizonDays));
  const openEvents = events.filter(
    (e) => e.status === 'SCHEDULED' || e.status === 'IN_PROGRESS',
  );

  const items: CalendarOccurrence[] = [];

  for (const event of openEvents) {
    const overdueDays = event.endDate < todayKey ? diffDaysBetweenKeys(event.endDate, todayKey) : 0;

    if (overdueDays > 0) {
      items.push(buildOccurrence(event, event.startDate, event.endDate, false, todayKey));
      continue;
    }

    if (event.recurrence === 'NONE') {
      if (event.startDate >= todayKey && event.startDate <= futureEndKey) {
        items.push(buildOccurrence(event, event.startDate, event.endDate, false, todayKey));
      }
      continue;
    }

    // Find next occurrence >= todayKey within horizon
    let cursor = parseLocalDate(event.startDate);
    const futureEnd = parseLocalDate(futureEndKey);
    let guard = 0;
    while (cursor <= futureEnd && guard < 240) {
      const key = formatLocalDateKey(cursor);
      if (key >= todayKey) {
        const dur = Math.max(0, diffDaysBetweenKeys(event.startDate, event.endDate));
        const endKey = formatLocalDateKey(addDays(cursor, dur));
        items.push(buildOccurrence(event, key, endKey, guard > 0, todayKey));
        break;
      }
      cursor = advanceByRecurrence(cursor, event.recurrence);
      guard += 1;
    }
  }

  return items.sort((a, b) => {
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    if (a.isOverdue && b.isOverdue) return b.overdueDays - a.overdueDays;
    return a.occurrenceDate.localeCompare(b.occurrenceDate);
  });
}

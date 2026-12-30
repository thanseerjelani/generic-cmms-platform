import type { BadgeTone } from '../../../components/ui/Badge';
import type { PmCalendarDueState, PmIntervalUnit } from '../types/pm.types';

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isoToLocalDateKey(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso.slice(0, 10);
  }
  return toDateKey(parsed);
}

export function getWeekStart(date: Date): Date {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - start.getDay());
  return start;
}

export function getWeekDays(anchorDate: Date): Date[] {
  const start = getWeekStart(anchorDate);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
}

export function formatMonthYear(date: Date): string {
  return date.toLocaleDateString(undefined, {
    month: 'short',
    year: 'numeric',
  });
}

export function formatSelectedDayHeading(dateKey: string): string {
  const todayKey = toDateKey(new Date());
  const parsed = new Date(`${dateKey}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateKey;
  const formatted = parsed.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  return dateKey === todayKey ? `Today · ${formatted}` : formatted;
}

export function formatDueTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function getDueStateBadge(
  dueState: PmCalendarDueState,
  isOverdue: boolean
): { label: string; tone: BadgeTone } {
  if (isOverdue || dueState === 'OVERDUE') {
    return { label: 'Overdue', tone: 'danger' };
  }
  switch (dueState) {
    case 'COMPLETED':
      return { label: 'Done', tone: 'success' };
    case 'DUE_TODAY':
    case 'DUE':
      return { label: 'Due Today', tone: 'warning' };
    case 'UPCOMING':
    default:
      return { label: 'Scheduled', tone: 'primary' };
  }
}

export function formatIntervalLabel(
  value: number,
  unit: PmIntervalUnit
): string {
  const unitNames: Record<PmIntervalUnit, [string, string]> = {
    DAY: ['day', 'days'],
    WEEK: ['week', 'weeks'],
    MONTH: ['month', 'months'],
    YEAR: ['year', 'years'],
  };
  const [singular, plural] = unitNames[unit] ?? [unit.toLowerCase(), unit.toLowerCase()];
  return `Every ${value} ${value === 1 ? singular : plural}`;
}

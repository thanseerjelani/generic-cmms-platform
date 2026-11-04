/**
 * Pure display formatting utilities for the User Details feature.
 * Independent of React, API services, and component state.
 */

export const DAY_LABELS: Record<number, string> = {
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
  7: 'Sun',
};

/**
 * Formats an array of day indices (1 = Mon ... 7 = Sun) into a readable schedule string.
 * Example: [1, 2, 3, 4, 5] -> "Mon, Tue, Wed, Thu, Fri"
 */
export function formatWorkingDays(days?: number[]): string {
  if (!days || days.length === 0) return 'Days unassigned';
  return days.map((d) => DAY_LABELS[d] || `Day ${d}`).join(', ');
}

/**
 * Formats shift working hours with midnight crossing indicator.
 * Example: ("08:00:00", "17:00:00", false) -> "08:00 – 17:00"
 */
export function formatShiftTime(
  startTime?: string,
  endTime?: string,
  crossesMidnight?: boolean
): string {
  if (!startTime || !endTime) return '';
  const start = startTime.slice(0, 5);
  const end = endTime.slice(0, 5);
  return `${start} – ${end}${crossesMidnight ? ' (+1 day)' : ''}`;
}

/**
 * Returns Tailwind badge classes based on whether a role is built-in system or custom.
 */
export function getRoleBadgeClass(isSystem?: boolean): string {
  return isSystem
    ? 'bg-primary/10 text-primary border-primary/25'
    : 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/25';
}

/**
 * Returns Tailwind badge classes for user account lifecycle statuses.
 */
export function getUserStatusBadgeClass(status?: string): string {
  switch (status) {
    case 'ACTIVE':
      return 'bg-success/10 text-success';
    case 'SUSPENDED':
      return 'bg-warning/10 text-warning';
    case 'DISABLED':
    case 'DEACTIVATED':
      return 'bg-destructive/10 text-destructive';
    default:
      return 'bg-muted text-muted-foreground';
  }
}


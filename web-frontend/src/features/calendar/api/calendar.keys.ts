import type { CalendarViewMode } from '@/features/calendar/types/calendar.types';

export const calendarKeys = {
  all: ['calendar'] as const,
  events: () => [...calendarKeys.all, 'events'] as const,
  list: (filters?: { view?: CalendarViewMode }) =>
    [...calendarKeys.events(), filters ?? {}] as const,
};

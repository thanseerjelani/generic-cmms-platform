import type { PmCalendarFilterParams } from '../types/pm.types';

export const pmKeys = {
  all: ['preventiveMaintenance'] as const,
  calendars: () => [...pmKeys.all, 'calendar'] as const,
  calendar: (params: PmCalendarFilterParams) =>
    [...pmKeys.calendars(), params] as const,
};

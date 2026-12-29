import type { PmCalendarFilterParams, PmIntervalUnit } from '../types/pm.types';

export const pmKeys = {
  all: ['pm'] as const,
  batches: () => [...pmKeys.all, 'batches'] as const,
  batchList: (params: Record<string, unknown>) => [...pmKeys.batches(), 'list', params] as const,
  batchDetail: (batchId: string) => [...pmKeys.batches(), 'detail', batchId] as const,
  calendar: () => [...pmKeys.all, 'calendar'] as const,
  calendarWindow: (params: PmCalendarFilterParams) => [...pmKeys.calendar(), params] as const,
  todaySummary: (params: {
    asset_id?: string;
    checklist_template_id?: string;
    interval_unit?: PmIntervalUnit;
    assignee_user_id?: string;
    from_at?: string;
    to_at?: string;
  }) => [...pmKeys.all, 'today-summary', params] as const,
  publishedCatalog: () => [...pmKeys.all, 'published-checklist-catalog'] as const,
};

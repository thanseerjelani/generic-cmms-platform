/**
 * Domain types for the MaintOps Maintenance Calendar module.
 */

export type CalendarEventCategory =
  | 'WORK_ORDER'
  | 'PM_SCHEDULE'
  | 'MAINTENANCE_REQUEST'
  | 'INSPECTION'
  | 'INSPECTION_REMINDER'
  | 'PURCHASE_ORDER';

export type CalendarEventStatus =
  | 'SCHEDULED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED';

export type CalendarEventPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type CalendarRecurrence =
  | 'NONE'
  | 'DAILY'
  | 'WEEKLY'
  | 'MONTHLY'
  | 'QUARTERLY'
  | 'YEARLY';

export type CalendarViewMode = 'month' | 'week' | 'day' | 'agenda';

export type CalendarLocationSelection =
  | { mode: 'all' }
  | { mode: 'unassigned' }
  | { mode: 'location'; locationId: string };

export interface CalendarEvent {
  id: string;
  code: string;
  title: string;
  category: CalendarEventCategory;
  status: CalendarEventStatus;
  priority: CalendarEventPriority;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  startTime?: string; // HH:mm (24h)
  endTime?: string; // HH:mm (24h)
  allDay: boolean;
  recurrence: CalendarRecurrence;
  locationId?: string | null;
  locationName?: string | null;
  assetId?: string | null;
  assetName?: string | null;
  assetCode?: string | null;
  assignee?: string | null;
  description?: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Projected instance of a CalendarEvent for a specific visible date.
 * Non-recurring events produce 1 instance; recurring events expand within the visible range.
 */
export interface CalendarOccurrence extends CalendarEvent {
  occurrenceKey: string;
  sourceEventId: string;
  occurrenceDate: string; // YYYY-MM-DD
  isRecurringInstance: boolean;
  overdueDays: number; // > 0 when past due and still open
  isOverdue: boolean;
}

export interface CalendarEventCreatePayload {
  title: string;
  category: CalendarEventCategory;
  status: CalendarEventStatus;
  priority: CalendarEventPriority;
  startDate: string;
  endDate: string;
  startTime?: string;
  endTime?: string;
  allDay: boolean;
  recurrence: CalendarRecurrence;
  locationId?: string | null;
  locationName?: string | null;
  assetId?: string | null;
  assetName?: string | null;
  assetCode?: string | null;
  assignee?: string | null;
  description?: string | null;
}

export type CalendarEventUpdatePayload = Partial<CalendarEventCreatePayload>;

export interface CalendarFilterState {
  searchInput: string;
  debouncedSearch: string;
  categories: CalendarEventCategory[];
  statuses: CalendarEventStatus[];
  priorities: CalendarEventPriority[];
  overdueOnly: boolean;
  locationSelection: CalendarLocationSelection;
  includeDescendantLocations: boolean;
}

/**
 * Semantic Adaptive Telemetry token mappings & non-color redundant icon/label metadata
 * for Maintenance Calendar categories, statuses, priorities, and recurrence options.
 *
 * Strictly uses Tailwind semantic theme tokens (no hardcoded hex or raw palette classes).
 */

import type { ComponentType } from 'react';
import {
  BellRing,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Inbox,
  PlayCircle,
  ShoppingCart,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  CalendarEventCategory,
  CalendarEventPriority,
  CalendarEventStatus,
  CalendarRecurrence,
} from '@/features/calendar/types/calendar.types';

export interface CategoryMeta {
  value: CalendarEventCategory;
  label: string;
  shortCode: string;
  icon: ComponentType<{ className?: string }>;
  dotClass: string;
  chipClass: string;
  badgeClass: string;
}

export const CALENDAR_CATEGORY_META: Record<CalendarEventCategory, CategoryMeta> = {
  WORK_ORDER: {
    value: 'WORK_ORDER',
    label: 'Work Orders',
    shortCode: 'WO',
    icon: Wrench,
    dotClass: 'bg-warning',
    chipClass: 'border-warning/40 bg-warning/10 text-warning hover:bg-warning/15',
    badgeClass: 'border-warning/30 bg-warning/10 text-warning',
  },
  PM_SCHEDULE: {
    value: 'PM_SCHEDULE',
    label: 'PM Schedules',
    shortCode: 'PM',
    icon: CalendarClock,
    dotClass: 'bg-primary',
    chipClass: 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/15',
    badgeClass: 'border-primary/30 bg-primary/10 text-primary',
  },
  MAINTENANCE_REQUEST: {
    value: 'MAINTENANCE_REQUEST',
    label: 'Maintenance Requests',
    shortCode: 'MR',
    icon: Inbox,
    dotClass: 'bg-info',
    chipClass: 'border-info/40 bg-info/10 text-info hover:bg-info/15 border-dashed',
    badgeClass: 'border-info/30 bg-info/10 text-info',
  },
  INSPECTION: {
    value: 'INSPECTION',
    label: 'Inspections',
    shortCode: 'INSP',
    icon: ClipboardCheck,
    dotClass: 'bg-accent',
    chipClass: 'border-accent/40 bg-accent/10 text-accent hover:bg-accent/15',
    badgeClass: 'border-accent/30 bg-accent/10 text-accent',
  },
  INSPECTION_REMINDER: {
    value: 'INSPECTION_REMINDER',
    label: 'Inspection Reminders',
    shortCode: 'REM',
    icon: BellRing,
    dotClass: 'bg-secondary',
    chipClass: 'border-border bg-muted/70 text-foreground hover:bg-muted',
    badgeClass: 'border-border bg-muted text-muted-foreground',
  },
  PURCHASE_ORDER: {
    value: 'PURCHASE_ORDER',
    label: 'Purchase Orders',
    shortCode: 'PO',
    icon: ShoppingCart,
    dotClass: 'bg-success',
    chipClass: 'border-success/40 bg-success/10 text-success hover:bg-success/15',
    badgeClass: 'border-success/30 bg-success/10 text-success',
  },
};

export const CALENDAR_CATEGORY_LIST: CategoryMeta[] = [
  CALENDAR_CATEGORY_META.WORK_ORDER,
  CALENDAR_CATEGORY_META.PM_SCHEDULE,
  CALENDAR_CATEGORY_META.MAINTENANCE_REQUEST,
  CALENDAR_CATEGORY_META.INSPECTION,
  CALENDAR_CATEGORY_META.INSPECTION_REMINDER,
  CALENDAR_CATEGORY_META.PURCHASE_ORDER,
];

export interface StatusMeta {
  value: CalendarEventStatus;
  label: string;
  icon: ComponentType<{ className?: string }>;
  badgeClass: string;
}

export const CALENDAR_STATUS_META: Record<CalendarEventStatus, StatusMeta> = {
  SCHEDULED: {
    value: 'SCHEDULED',
    label: 'Scheduled',
    icon: Clock,
    badgeClass: 'border-primary/30 bg-primary/10 text-primary',
  },
  IN_PROGRESS: {
    value: 'IN_PROGRESS',
    label: 'In Progress',
    icon: PlayCircle,
    badgeClass: 'border-warning/30 bg-warning/10 text-warning',
  },
  COMPLETED: {
    value: 'COMPLETED',
    label: 'Completed',
    icon: CheckCircle2,
    badgeClass: 'border-success/30 bg-success/10 text-success',
  },
  CANCELLED: {
    value: 'CANCELLED',
    label: 'Cancelled',
    icon: XCircle,
    badgeClass: 'border-border bg-muted text-muted-foreground',
  },
};

export const CALENDAR_STATUS_OPTIONS = Object.values(CALENDAR_STATUS_META).map((s) => ({
  value: s.value,
  label: s.label,
}));

export const CALENDAR_PRIORITY_META: Record<
  CalendarEventPriority,
  { value: CalendarEventPriority; label: string; badgeClass: string }
> = {
  LOW: {
    value: 'LOW',
    label: 'Low',
    badgeClass: 'border-border bg-muted/60 text-muted-foreground',
  },
  MEDIUM: {
    value: 'MEDIUM',
    label: 'Medium',
    badgeClass: 'border-info/30 bg-info/10 text-info',
  },
  HIGH: {
    value: 'HIGH',
    label: 'High',
    badgeClass: 'border-warning/30 bg-warning/10 text-warning',
  },
  CRITICAL: {
    value: 'CRITICAL',
    label: 'Critical',
    badgeClass: 'border-destructive/30 bg-destructive/10 text-destructive',
  },
};

export const CALENDAR_PRIORITY_OPTIONS = Object.values(CALENDAR_PRIORITY_META).map((p) => ({
  value: p.value,
  label: p.label,
}));

export const CALENDAR_RECURRENCE_LABELS: Record<CalendarRecurrence, string> = {
  NONE: 'Does not repeat',
  DAILY: 'Daily',
  WEEKLY: 'Weekly',
  MONTHLY: 'Monthly',
  QUARTERLY: 'Quarterly',
  YEARLY: 'Yearly',
};

export const CALENDAR_RECURRENCE_OPTIONS = (
  Object.keys(CALENDAR_RECURRENCE_LABELS) as CalendarRecurrence[]
).map((value) => ({
  value,
  label: CALENDAR_RECURRENCE_LABELS[value],
}));

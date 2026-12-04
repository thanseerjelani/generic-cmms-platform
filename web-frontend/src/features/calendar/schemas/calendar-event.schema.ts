import { z } from 'zod';

export const calendarCategoryEnum = z.enum([
  'WORK_ORDER',
  'PM_SCHEDULE',
  'MAINTENANCE_REQUEST',
  'INSPECTION',
  'INSPECTION_REMINDER',
  'PURCHASE_ORDER',
]);

export const calendarStatusEnum = z.enum([
  'SCHEDULED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
]);

export const calendarPriorityEnum = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

export const calendarRecurrenceEnum = z.enum([
  'NONE',
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'YEARLY',
]);

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export const calendarEventSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(2, 'Event title must be at least 2 characters')
      .max(140, 'Event title cannot exceed 140 characters'),
    category: calendarCategoryEnum,
    status: calendarStatusEnum,
    priority: calendarPriorityEnum,
    startDate: z.string().regex(DATE_PATTERN, 'Start date must be YYYY-MM-DD'),
    endDate: z.string().regex(DATE_PATTERN, 'End date must be YYYY-MM-DD'),
    allDay: z.boolean(),
    startTime: z.string().optional().default('09:00'),
    endTime: z.string().optional().default('10:00'),
    recurrence: calendarRecurrenceEnum,
    locationId: z.string().optional().default(''),
    locationName: z.string().max(120).optional().default(''),
    assetId: z.string().optional().default(''),
    assetName: z.string().max(120).optional().default(''),
    assetCode: z.string().max(60).optional().default(''),
    assignee: z.string().max(100).optional().default(''),
    description: z.string().max(1000).optional().default(''),
  })
  .superRefine((data, ctx) => {
    if (data.endDate < data.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'End date cannot be earlier than start date',
      });
    }

    if (!data.allDay) {
      if (!data.startTime || !TIME_PATTERN.test(data.startTime)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startTime'],
          message: 'Enter a valid start time (HH:MM)',
        });
      }
      if (!data.endTime || !TIME_PATTERN.test(data.endTime)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endTime'],
          message: 'Enter a valid end time (HH:MM)',
        });
      }
      if (
        data.startDate === data.endDate &&
        data.startTime &&
        data.endTime &&
        TIME_PATTERN.test(data.startTime) &&
        TIME_PATTERN.test(data.endTime) &&
        data.endTime < data.startTime
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endTime'],
          message: 'End time cannot be earlier than start time on the same day',
        });
      }
    }
  });

export type CalendarEventFormValues = z.infer<typeof calendarEventSchema>;

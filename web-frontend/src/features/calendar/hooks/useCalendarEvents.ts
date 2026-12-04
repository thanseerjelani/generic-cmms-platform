/**
 * TanStack Query hooks for Maintenance Calendar events.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { calendarKeys } from '@/features/calendar/api/calendar.keys';
import { calendarStorageApi } from '@/features/calendar/api/calendar.storage';
import type {
  CalendarEvent,
  CalendarEventCreatePayload,
  CalendarEventUpdatePayload,
} from '@/features/calendar/types/calendar.types';

export function useCalendarEventsQuery() {
  return useQuery<CalendarEvent[]>({
    queryKey: calendarKeys.events(),
    queryFn: () => calendarStorageApi.listEvents(),
    staleTime: 60_000,
  });
}

export function useCreateCalendarEventMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CalendarEventCreatePayload) => calendarStorageApi.createEvent(payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: calendarKeys.all });
    },
  });
}

export function useUpdateCalendarEventMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      eventId,
      payload,
    }: {
      eventId: string;
      payload: CalendarEventUpdatePayload;
    }) => calendarStorageApi.updateEvent(eventId, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: calendarKeys.all });
    },
  });
}

export function useDeleteCalendarEventMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (eventId: string) => calendarStorageApi.deleteEvent(eventId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: calendarKeys.all });
    },
  });
}

export function useResetCalendarEventsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => calendarStorageApi.resetToSampleSchedule(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: calendarKeys.all });
    },
  });
}

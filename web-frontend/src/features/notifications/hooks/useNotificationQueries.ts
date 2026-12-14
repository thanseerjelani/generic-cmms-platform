import { useQuery } from '@tanstack/react-query';

import { notificationsApi } from '../api/notifications.api';
import { notificationsKeys } from '../api/notifications.keys';
import type { NotificationListParams } from '../types/notification.types';

export function useNotificationsListQuery(params: NotificationListParams = {}, enabled = true) {
  return useQuery({
    queryKey: notificationsKeys.list(params),
    queryFn: ({ signal }) => notificationsApi.list(params, signal),
    enabled,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });
}

export function useUnreadNotificationCountQuery(enabled = true) {
  return useQuery({
    queryKey: notificationsKeys.unreadCount(),
    queryFn: ({ signal }) => notificationsApi.getUnreadCount(signal),
    enabled,
    staleTime: 15_000,
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
  });
}

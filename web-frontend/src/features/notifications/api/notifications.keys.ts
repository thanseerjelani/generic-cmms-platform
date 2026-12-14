import type { NotificationListParams } from '../types/notification.types';

export const notificationsKeys = {
  all: ['notifications'] as const,
  lists: () => [...notificationsKeys.all, 'list'] as const,
  list: (params: NotificationListParams) => [...notificationsKeys.lists(), params] as const,
  unreadCount: () => [...notificationsKeys.all, 'unreadCount'] as const,
};

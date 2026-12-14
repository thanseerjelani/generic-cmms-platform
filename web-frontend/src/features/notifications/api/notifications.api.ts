import { apiClient } from '@/lib/axios/client';

import type {
  InAppNotification,
  InAppNotificationListResponse,
  MarkAllReadResponse,
  NotificationListParams,
  UnreadNotificationCountResponse,
} from '../types/notification.types';

export const notificationsApi = {
  async list(
    params: NotificationListParams = {},
    signal?: AbortSignal
  ): Promise<InAppNotificationListResponse> {
    const res = await apiClient.get<InAppNotificationListResponse>('/notifications', {
      params,
      signal,
    });
    return res.data;
  },

  async getUnreadCount(signal?: AbortSignal): Promise<UnreadNotificationCountResponse> {
    const res = await apiClient.get<UnreadNotificationCountResponse>(
      '/notifications/unread-count',
      { signal }
    );
    return res.data;
  },

  async markRead(notificationId: string): Promise<InAppNotification> {
    const res = await apiClient.patch<InAppNotification>(
      `/notifications/${encodeURIComponent(notificationId)}/read`
    );
    return res.data;
  },

  async markAllRead(): Promise<MarkAllReadResponse> {
    const res = await apiClient.post<MarkAllReadResponse>('/notifications/mark-all-read');
    return res.data;
  },
};

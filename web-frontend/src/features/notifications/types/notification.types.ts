export type NotificationCategory = 'WORK_ORDER' | 'PM_ASSIGNMENT' | 'INVENTORY' | 'SYSTEM';

export interface InAppNotification {
  id: string;
  event_type: string;
  category: NotificationCategory;
  title: string;
  message: string;
  entity_type: string | null;
  entity_id: string | null;
  action_url: string | null;
  actor_user_id: string | null;
  actor_name: string | null;
  metadata_json: Record<string, unknown>;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface InAppNotificationListResponse {
  items: InAppNotification[];
  total: number;
  unread_count: number;
  page: number;
  page_size: number;
}

export interface UnreadNotificationCountResponse {
  unread_count: number;
}

export interface MarkAllReadResponse {
  marked_count: number;
}

export interface NotificationListParams {
  unread_only?: boolean;
  category?: NotificationCategory;
  search?: string;
  from_at?: string;
  to_at?: string;
  page?: number;
  page_size?: number;
}

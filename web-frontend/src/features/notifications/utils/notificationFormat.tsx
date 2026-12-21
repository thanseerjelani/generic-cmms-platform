import { AlertTriangle, Bell, CalendarCheck, Package, Wrench } from 'lucide-react';

import type { InAppNotification, NotificationCategory } from '../types/notification.types';

export function isOverdueNotification(
  item: Pick<InAppNotification, 'event_type'>
): boolean {
  return item.event_type === 'work_order.overdue.v1' || item.event_type.includes('overdue');
}

export function formatNotificationDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterdayStart = new Date(todayStart);
  yesterdayStart.setDate(yesterdayStart.getDate() - 1);
  const targetDayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate());

  const timePart = date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  if (targetDayStart.getTime() === todayStart.getTime()) {
    return `Today · ${timePart}`;
  }
  if (targetDayStart.getTime() === yesterdayStart.getTime()) {
    return `Yesterday · ${timePart}`;
  }

  const datePart = date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  return `${datePart} · ${timePart}`;
}

export function formatNotificationRelativeTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  const diffSeconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSeconds < 60) return 'Just now';
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

export function getNotificationCategoryMeta(
  category: NotificationCategory,
  eventType?: string
) {
  if (eventType && isOverdueNotification({ event_type: eventType })) {
    return {
      label: 'Work Order',
      badgeClass: 'border-destructive/40 bg-destructive/15 text-destructive',
      Icon: AlertTriangle,
    };
  }
  switch (category) {
    case 'WORK_ORDER':
      return {
        label: 'Work Order',
        badgeClass: 'border-info/30 bg-info/10 text-info',
        Icon: Wrench,
      };
    case 'PM_ASSIGNMENT':
      return {
        label: 'PM Assignment',
        badgeClass: 'border-primary/30 bg-primary/10 text-primary',
        Icon: CalendarCheck,
      };
    case 'INVENTORY':
      return {
        label: 'Inventory',
        badgeClass: 'border-warning/30 bg-warning/10 text-warning',
        Icon: Package,
      };
    default:
      return {
        label: 'System',
        badgeClass: 'border-border bg-muted text-muted-foreground',
        Icon: Bell,
      };
  }
}

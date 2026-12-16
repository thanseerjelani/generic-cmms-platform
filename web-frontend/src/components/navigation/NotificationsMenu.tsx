import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

import { Tooltip } from '@/components/ui/Tooltip';
import {
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
} from '@/features/notifications/hooks/useNotificationMutations';
import {
  useNotificationsListQuery,
  useUnreadNotificationCountQuery,
} from '@/features/notifications/hooks/useNotificationQueries';
import type { InAppNotification } from '@/features/notifications/types/notification.types';
import {
  formatNotificationRelativeTime,
  getNotificationCategoryMeta,
} from '@/features/notifications/utils/notificationFormat';
import { cn } from '@/lib/utils';

/**
 * Navbar notifications popover showing live unread badge, latest notifications,
 * mark-all-read action, and navigation to target records or /notifications.
 */
export function NotificationsMenu() {
  const [isOpen, setIsOpen] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const unreadQuery = useUnreadNotificationCountQuery(true);
  const latestQuery = useNotificationsListQuery(
    { page: 1, page_size: 8, unread_only: unreadOnly || undefined },
    isOpen
  );
  const markReadMutation = useMarkNotificationReadMutation();
  const markAllMutation = useMarkAllNotificationsReadMutation();

  const unreadCount = unreadQuery.data?.unread_count ?? 0;
  const items = latestQuery.data?.items ?? [];

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    }

    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }

    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleNotificationClick = (item: InAppNotification) => {
    if (!item.is_read) {
      void markReadMutation.mutateAsync(item.id);
    }
    setIsOpen(false);
    if (item.action_url) {
      navigate(item.action_url);
    }
  };

  return (
    <div className="relative inline-block text-left" ref={containerRef}>
      <Tooltip title="Notifications" placement="bottom" open={isOpen ? false : undefined}>
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
          className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-foreground/80 hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 transition-colors sm:h-10 sm:w-10"
        >
          <Bell className="h-5 w-5" strokeWidth={1.75} />
          {unreadCount > 0 && (
            <span
              data-testid="notifications-unread-badge"
              className="absolute -right-0.5 -top-0.5 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-destructive px-1 font-mono text-[10px] font-bold text-destructive-foreground shadow-sm"
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>
      </Tooltip>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="fixed inset-x-3 top-16 z-50 overflow-hidden rounded-xl border border-border bg-card shadow-card-elevated origin-top-right animate-dropdown-in sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-96"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2.5 sm:px-4 sm:py-3">
            <h2 className="text-sm font-semibold text-foreground whitespace-nowrap">
              Notifications
            </h2>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                role="switch"
                aria-checked={unreadOnly}
                aria-label="Show unread notifications only"
                onClick={() => setUnreadOnly((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground whitespace-nowrap"
              >
                <span>Unread</span>
                <span
                  className={cn(
                    'relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors',
                    unreadOnly ? 'bg-primary' : 'bg-muted-foreground/30'
                  )}
                >
                  <span
                    className={cn(
                      'inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform',
                      unreadOnly ? 'translate-x-3.5' : 'translate-x-0.5'
                    )}
                  />
                </span>
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllMutation.mutateAsync()}
                  disabled={markAllMutation.isPending}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-50 whitespace-nowrap"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all read
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[min(24rem,calc(100vh-8rem))] overflow-y-auto divide-y divide-border/70">
            {latestQuery.isLoading ? (
              <div className="px-4 py-10 text-center text-xs text-muted-foreground">
                Loading notifications...
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-10">
                <Bell className="h-9 w-9 text-muted-foreground/40" strokeWidth={1.5} />
                <p className="text-sm text-muted-foreground">
                  {unreadOnly ? 'No unread notifications' : 'No notifications'}
                </p>
              </div>
            ) : (
              items.map((item) => {
                const { Icon, badgeClass } = getNotificationCategoryMeta(item.category);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNotificationClick(item)}
                    className={cn(
                      'w-full px-4 py-3 text-left transition-colors hover:bg-muted/60 flex items-start gap-3',
                      !item.is_read && 'bg-info/5'
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border',
                        badgeClass
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={cn(
                            'text-xs leading-snug text-foreground',
                            !item.is_read ? 'font-semibold' : 'font-medium'
                          )}
                        >
                          {item.title}
                        </span>
                        {!item.is_read && (
                          <span
                            className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary"
                            aria-label="Unread"
                          />
                        )}
                      </div>
                      <p className="line-clamp-2 text-xs text-muted-foreground leading-relaxed">
                        {item.message}
                      </p>
                      <div className="font-mono text-[10px] text-muted-foreground">
                        {formatNotificationRelativeTime(item.created_at)}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="border-t border-border px-4 py-2.5 text-center bg-muted/20">
            <Link
              to="/notifications"
              onClick={() => setIsOpen(false)}
              className="text-xs font-medium text-primary hover:underline"
            >
              View all notifications
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

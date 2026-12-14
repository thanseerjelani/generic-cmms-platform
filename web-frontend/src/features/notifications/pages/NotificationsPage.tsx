import { useState } from 'react';
import { Bell, Check, CheckCheck, ExternalLink } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { BackButton } from '@/components/navigation/BackButton';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { TablePagination } from '@/components/ui/TablePagination';
import { cn } from '@/lib/utils';

import {
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
} from '../hooks/useNotificationMutations';
import { useNotificationsListQuery } from '../hooks/useNotificationQueries';
import type { InAppNotification, NotificationCategory } from '../types/notification.types';
import {
  formatNotificationRelativeTime,
  getNotificationCategoryMeta,
} from '../utils/notificationFormat';

const CATEGORY_OPTIONS: Array<{ value: NotificationCategory | ''; label: string }> = [
  { value: '', label: 'All Categories' },
  { value: 'WORK_ORDER', label: 'Work Orders' },
  { value: 'PM_ASSIGNMENT', label: 'PM Assignments' },
  { value: 'INVENTORY', label: 'Inventory' },
  { value: 'SYSTEM', label: 'System' },
];

export function NotificationsPage() {
  const navigate = useNavigate();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [category, setCategory] = useState<NotificationCategory | ''>('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const listQuery = useNotificationsListQuery({
    unread_only: unreadOnly,
    category: category || undefined,
    page,
    page_size: pageSize,
  });
  const markReadMutation = useMarkNotificationReadMutation();
  const markAllMutation = useMarkAllNotificationsReadMutation();

  const items = listQuery.data?.items ?? [];
  const total = listQuery.data?.total ?? 0;
  const unreadCount = listQuery.data?.unread_count ?? 0;

  const handleOpenNotification = (item: InAppNotification) => {
    if (!item.is_read) {
      void markReadMutation.mutateAsync(item.id);
    }
    if (item.action_url) {
      navigate(item.action_url);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div className="flex items-start gap-3">
          <BackButton label="Back" aria-label="Go back" />
          <div>
            <h1 className="font-display text-lg font-semibold tracking-tight text-foreground">
              Notifications
            </h1>
            <p className="text-xs text-muted-foreground">
              Review Work Order updates, PM assignments, and operational alerts.
            </p>
          </div>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={unreadCount === 0}
          isLoading={markAllMutation.isPending}
          onClick={() => void markAllMutation.mutateAsync()}
        >
          <CheckCheck className="mr-1.5 h-3.5 w-3.5" />
          Mark All as Read ({unreadCount})
        </Button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-border bg-card p-1">
          <button
            type="button"
            onClick={() => {
              setUnreadOnly(false);
              setPage(1);
            }}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              !unreadOnly
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => {
              setUnreadOnly(true);
              setPage(1);
            }}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              unreadOnly
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            Unread ({unreadCount})
          </button>
        </div>

        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => {
            setCategory(e.target.value as NotificationCategory | '');
            setPage(1);
          }}
          className="h-9 rounded-md border border-border bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        >
          {CATEGORY_OPTIONS.map((opt) => (
            <option key={opt.value || 'all'} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {listQuery.isError && (
        <Alert type="error">
          Unable to load notifications right now. Please try again.
        </Alert>
      )}

      {listQuery.isLoading ? (
        <div className="rounded-lg border border-border bg-card p-10 text-center text-xs text-muted-foreground shadow-card">
          Loading notifications...
        </div>
      ) : items.length === 0 ? (
        <div className="flex min-h-[280px] flex-col items-center justify-center rounded-xl border border-border bg-card px-6 py-12 text-center shadow-card">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted/60">
            <Bell className="h-6 w-6 text-muted-foreground/50" strokeWidth={1.5} />
          </div>
          <h2 className="text-base font-semibold text-foreground">No notifications</h2>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            {unreadOnly
              ? "You're all caught up — no unread notifications."
              : 'New Work Order and PM Assignment updates will appear here.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-border rounded-lg border border-border bg-card shadow-card">
          {items.map((item) => {
            const { Icon, label, badgeClass } = getNotificationCategoryMeta(item.category);
            return (
              <div
                key={item.id}
                className={cn(
                  'flex flex-col gap-3 p-4 transition-colors sm:flex-row sm:items-center sm:justify-between',
                  !item.is_read && 'bg-info/5'
                )}
              >
                <div className="flex items-start gap-3">
                  <span
                    className={cn(
                      'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border',
                      badgeClass
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          'text-sm text-foreground',
                          !item.is_read ? 'font-semibold' : 'font-medium'
                        )}
                      >
                        {item.title}
                      </span>
                      <span
                        className={cn(
                          'inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium',
                          badgeClass
                        )}
                      >
                        {label}
                      </span>
                      {!item.is_read && (
                        <span className="inline-flex items-center gap-1 rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary">
                          UNREAD
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">{item.message}</p>
                    <div className="font-mono text-[11px] text-muted-foreground">
                      {formatNotificationRelativeTime(item.created_at)}
                      {item.actor_name ? ` · By ${item.actor_name}` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {!item.is_read && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={markReadMutation.isPending}
                      onClick={() => void markReadMutation.mutateAsync(item.id)}
                    >
                      <Check className="mr-1 h-3.5 w-3.5" />
                      Mark Read
                    </Button>
                  )}
                  {item.action_url && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleOpenNotification(item)}
                    >
                      Open
                      <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {total > pageSize && (
        <TablePagination
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
        />
      )}
    </div>
  );
}

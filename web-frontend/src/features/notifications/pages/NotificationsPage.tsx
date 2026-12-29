import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  CheckCheck,
  ExternalLink,
  Search,
  X,
} from 'lucide-react';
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
  formatNotificationDate,
  getNotificationCategoryMeta,
  isOverdueNotification,
} from '../utils/notificationFormat';

const CATEGORY_OPTIONS: Array<{ value: NotificationCategory | ''; label: string }> = [
  { value: '', label: 'All Categories' },
  { value: 'WORK_ORDER', label: 'Work Orders' },
  { value: 'PM_ASSIGNMENT', label: 'PM Assignments' },
  { value: 'INVENTORY', label: 'Inventory' },
  { value: 'SYSTEM', label: 'System' },
];

function toLocalDayBoundaryIso(dateStr: string, endOfDay: boolean): string | undefined {
  if (!dateStr) return undefined;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return undefined;
  const [year, month, day] = parts;
  const dt = endOfDay
    ? new Date(year, month - 1, day, 23, 59, 59, 999)
    : new Date(year, month - 1, day, 0, 0, 0, 0);
  return Number.isNaN(dt.getTime()) ? undefined : dt.toISOString();
}

function getTodayInputDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function NotificationsPage() {
  const navigate = useNavigate();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [category, setCategory] = useState<NotificationCategory | ''>('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const listQuery = useNotificationsListQuery({
    unread_only: unreadOnly,
    category: category || undefined,
    search: debouncedSearch || undefined,
    from_at: toLocalDayBoundaryIso(fromDate, false),
    to_at: toLocalDayBoundaryIso(toDate, true),
    page,
    page_size: pageSize,
  });
  const markReadMutation = useMarkNotificationReadMutation();
  const markAllMutation = useMarkAllNotificationsReadMutation();

  const items = listQuery.data?.items ?? [];
  const total = listQuery.data?.total ?? 0;
  const unreadCount = listQuery.data?.unread_count ?? 0;
  const todayStr = getTodayInputDate();
  const isTodaySelected = fromDate === todayStr && toDate === todayStr;
  const hasActiveFilters = Boolean(category || debouncedSearch || fromDate || toDate || unreadOnly);

  const handleClearFilters = () => {
    setUnreadOnly(false);
    setCategory('');
    setSearchInput('');
    setDebouncedSearch('');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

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
      <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3 shadow-card lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => {
                setUnreadOnly(false);
                setPage(1);
              }}
              className={cn(
                'rounded-md px-3 py-1 text-xs font-medium transition-colors',
                !unreadOnly
                  ? 'bg-primary text-primary-foreground shadow-sm'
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
                'rounded-md px-3 py-1 text-xs font-medium transition-colors',
                unreadOnly
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              Unread ({unreadCount})
            </button>
          </div>

          <div className="relative min-w-[220px] flex-1 sm:w-64 sm:flex-none">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search WO #, asset, message..."
              aria-label="Search notifications"
              className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-8 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

          <button
            type="button"
            onClick={() => {
              if (isTodaySelected) {
                setFromDate('');
                setToDate('');
              } else {
                setFromDate(todayStr);
                setToDate(todayStr);
              }
              setPage(1);
            }}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors',
              isTodaySelected
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border bg-background text-muted-foreground hover:text-foreground'
            )}
          >
            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
            Today
          </button>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="From date"
              value={fromDate}
              max={toDate || undefined}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border border-border bg-background px-2.5 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <span className="text-xs text-muted-foreground">to</span>
            <input
              type="date"
              aria-label="To date"
              value={toDate}
              min={fromDate || undefined}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border border-border bg-background px-2.5 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          {hasActiveFilters && (
            <Button type="button" size="sm" variant="ghost" onClick={handleClearFilters}>
              <X className="mr-1 h-3.5 w-3.5" />
              Clear
            </Button>
          )}
        </div>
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
        <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card shadow-card">
          {items.map((item) => {
            const isOverdue = isOverdueNotification(item);
            const { Icon, label, badgeClass } = getNotificationCategoryMeta(
              item.category,
              item.event_type
            );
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
                      {isOverdue && (
                        <span className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-destructive">
                          <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                          OVERDUE
                        </span>
                      )}
                      <span
                        className={cn(
                          'inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium',
                          isOverdue
                            ? 'border-info/30 bg-info/10 text-info'
                            : badgeClass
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
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                      <span>{formatNotificationDate(item.created_at)}</span>
                      {item.actor_name && <span>· By {item.actor_name}</span>}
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

      {total > 0 && (
        <TablePagination
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
          onPageSizeChange={(nextSize) => {
            setPageSize(nextSize);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}

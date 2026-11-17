import { Bell } from 'lucide-react';

import { BackButton } from '@/components/navigation/BackButton';

/**
 * Full notifications page — empty state until a notifications feed is wired.
 */
export function NotificationsPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 border-b border-border pb-4">
        <BackButton label="Back" aria-label="Go back" />
        <p className="pt-1.5 text-xs text-muted-foreground">
          Review system alerts, invitations, and operational updates in one place.
        </p>
      </div>

      <div className="flex min-h-[320px] flex-col items-center justify-center rounded-xl border border-border bg-card px-6 py-16 text-center shadow-sm">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-muted/60">
          <Bell className="h-7 w-7 text-muted-foreground/50" strokeWidth={1.5} />
        </div>
        <h2 className="text-base font-semibold text-foreground">No notifications</h2>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          You&apos;re all caught up. New alerts and updates will appear here when available.
        </p>
      </div>
    </div>
  );
}

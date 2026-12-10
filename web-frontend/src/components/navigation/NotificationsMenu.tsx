import { useEffect, useRef, useState } from 'react';
import { Tooltip } from '@/components/ui/Tooltip';
import { Bell } from 'lucide-react';
import { Link } from 'react-router-dom';

/**
 * Navbar notifications popover with empty state and link to full page.
 */
export function NotificationsMenu() {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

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

  return (
    <div className="relative inline-block text-left" ref={containerRef}>
      <Tooltip title="Notifications" placement="bottom" open={isOpen ? false : undefined}>
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-label="Notifications"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-700 hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 transition-colors dark:text-slate-200"
        >
          <Bell className="h-5 w-5" strokeWidth={1.75} />
        </button>
      </Tooltip>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 top-full mt-2 w-72 rounded-xl border border-border/70 bg-white shadow-lg z-50 overflow-hidden dark:bg-card"
        >
          <div className="border-b border-border/70 px-4 py-3">
            <h2 className="text-sm font-semibold text-foreground">Notifications</h2>
          </div>

          <div className="flex flex-col items-center justify-center gap-2 px-4 py-10">
            <Bell className="h-10 w-10 text-muted-foreground/40" strokeWidth={1.5} />
            <p className="text-sm text-muted-foreground">No notifications</p>
          </div>

          <div className="border-t border-border/70 px-4 py-3 text-center">
            <Link
              to="/notifications"
              onClick={() => setIsOpen(false)}
              className="text-sm font-medium text-slate-800 hover:underline dark:text-primary"
            >
              View all notifications
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

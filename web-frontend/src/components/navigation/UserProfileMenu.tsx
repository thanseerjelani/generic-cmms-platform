import { useEffect, useRef, useState } from 'react';
import { Tooltip } from '@/components/ui/Tooltip';
import { LogOut, Settings as SettingsIcon, User as UserIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

import { formatRoleName } from '@/lib/utils';
import type { CurrentUser } from '@/types/api';

export interface UserProfileMenuProps {
  user: CurrentUser | null;
  onLogout: () => void;
}

/**
 * Accessible UserProfileMenu Component.
 *
 * Profile icon trigger opens an account popover with identity, role badge,
 * My Profile, and Sign out. Dismissible via Escape or outside click.
 */
export function UserProfileMenu({ user, onLogout }: UserProfileMenuProps) {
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

  const primaryRole = user?.roles?.[0];

  return (
    <div className="relative inline-block text-left" ref={containerRef}>
      <Tooltip title="Profile" placement="bottom" open={isOpen ? false : undefined}>
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-label="User account menu"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 transition-colors dark:text-slate-200 sm:h-10 sm:w-10"
        >
          <UserIcon className="h-5 w-5" strokeWidth={1.75} />
        </button>
      </Tooltip>

      {isOpen && (
        <div
          role="menu"
          aria-label="User profile options"
          className="absolute right-0 top-full mt-2 w-64 rounded-xl border border-border/70 bg-white p-4 shadow-lg z-50 focus:outline-none origin-top-right animate-dropdown-in dark:bg-card"
        >
          <div className="space-y-1.5 pb-3">
            <div className="text-sm font-semibold text-foreground">My Account</div>
            <div className="text-xs text-muted-foreground truncate">{user?.email}</div>
            {primaryRole && (
              <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:bg-primary/15 dark:text-primary">
                {formatRoleName(primaryRole)}
              </span>
            )}
          </div>

          <div className="border-t border-border/70 pt-2 space-y-0.5">
            <Link
              to="/profile"
              role="menuitem"
              onClick={() => setIsOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-2 py-2.5 text-sm font-medium text-foreground hover:bg-muted/80 transition-colors min-h-[40px]"
            >
              <SettingsIcon className="h-4 w-4 text-muted-foreground" />
              <span>My Profile</span>
            </Link>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIsOpen(false);
                onLogout();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 transition-colors min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:text-red-400 dark:hover:bg-red-500/10"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

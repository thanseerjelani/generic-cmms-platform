import { useEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut, Settings as SettingsIcon, User as UserIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

import { useAuthStore } from '@/store/auth.store';
import type { CurrentUser } from '@/types/api';

export interface UserProfileMenuProps {
  user: CurrentUser | null;
  onLogout: () => void;
}

/**
 * Accessible UserProfileMenu Component.
 *
 * Provides a responsive user profile trigger and menu containing:
 * - Real user identity (full name, email, user code)
 * - Assigned roles list without assuming a single primary role
 * - Direct navigation to supported account and security tabs
 * - Fully accessible Sign out action available at all viewports (mobile and desktop)
 * - Dismissible via Escape key or clicking outside
 */
export function UserProfileMenu({ user, onLogout }: UserProfileMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { hasPermission } = useAuthStore();
  const canAccessSettings = hasPermission('organization.profile.read');

  // Close menu on Escape or click outside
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

  const initials = user?.full_name?.charAt(0).toUpperCase() || 'U';
  const roles = user?.roles || [];

  return (
    <div className="relative inline-block text-left" ref={containerRef}>
      {/* 44px min touch target trigger */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label="User account menu"
        className="min-h-[44px] min-w-[44px] flex items-center gap-2.5 rounded-xl p-1.5 hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 transition-all select-none border border-transparent hover:border-border/60"
      >
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent text-white font-mono text-xs font-bold shadow-sm">
          {initials}
        </div>
        <div className="hidden md:block text-left">
          <div className="text-sm font-semibold text-foreground truncate max-w-[150px]">
            {user?.full_name || 'Authenticated User'}
          </div>
        </div>
        <ChevronDown
          className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Accessible Dropdown Panel */}
      {isOpen && (
        <div
          role="menu"
          aria-label="User profile options"
          className="absolute right-0 top-full mt-2 w-72 rounded-2xl border border-border/80 bg-card/95 backdrop-blur-xl p-3 shadow-card-elevated z-50 focus:outline-none animate-in fade-in-0 zoom-in-95 duration-150"
        >
          {/* Identity details */}
          <div className="border-b border-border/70 pb-3 px-2 pt-1">
            <div className="text-sm font-bold text-foreground truncate">
              {user?.full_name || 'Authenticated User'}
            </div>
            <div className="text-xs text-muted-foreground font-mono truncate mt-0.5">
              {user?.email}
            </div>
            {user?.user_code && (
              <div className="text-xs text-muted-foreground font-mono mt-0.5">
                ID: {user.user_code}
              </div>
            )}
          </div>

          {/* Assigned Roles */}
          <div className="py-2.5 px-2 border-b border-border/70">
            <div className="text-xs font-mono font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
              Assigned Roles ({roles.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {roles.length > 0 ? (
                roles.map((r) => (
                  <span
                    key={r}
                    className="rounded-md border border-primary/20 bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-semibold text-primary"
                  >
                    {r}
                  </span>
                ))
              ) : (
                <span className="text-xs text-muted-foreground">Standard User</span>
              )}
            </div>
          </div>

          {/* Navigation Links */}
          <div className="py-2 space-y-0.5">
            <Link
              to="/profile"
              onClick={() => setIsOpen(false)}
              className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium text-foreground hover:bg-muted/80 transition-colors min-h-[40px]"
            >
              <UserIcon className="h-4 w-4 text-primary" />
              <span>My Profile</span>
            </Link>

            {canAccessSettings && (
              <Link
                to="/settings"
                onClick={() => setIsOpen(false)}
                className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium text-foreground hover:bg-muted/80 transition-colors min-h-[40px]"
              >
                <SettingsIcon className="h-4 w-4 text-muted-foreground" />
                <span>Organization Settings</span>
              </Link>
            )}
          </div>

          {/* Sign Out */}
          <div className="border-t border-border/70 pt-2">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                onLogout();
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-sm font-semibold text-destructive hover:bg-destructive/10 transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive"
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

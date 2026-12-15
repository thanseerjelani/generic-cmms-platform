import { useCallback, useEffect, useState } from 'react';
import { Tooltip } from '@/components/ui/Tooltip';
import { Menu } from 'lucide-react';
import { useLocation } from 'react-router-dom';

import { ThemeToggle } from '@/components/common/ThemeToggle';
import { resolvePageTitle } from '@/lib/pageTitle';
import type { CurrentUser } from '@/types/api';
import { NotificationsMenu } from './NotificationsMenu';
import { UserProfileMenu } from './UserProfileMenu';

export interface GlobalHeaderProps {
  user: CurrentUser | null;
  isMobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
  onLogout: () => void;
}

/** Four outward corner brackets — enter fullscreen */
function EnterFullscreenIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M8 3H5a2 2 0 0 0-2 2v3" />
      <path d="M16 3h3a2 2 0 0 1 2 2v3" />
      <path d="M8 21H5a2 2 0 0 1-2-2v-3" />
      <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
    </svg>
  );
}

/** Four inward corner brackets — exit fullscreen */
function ExitFullscreenIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M8 3v3a2 2 0 0 1-2 2H3" />
      <path d="M16 3v3a2 2 0 0 0 2 2h3" />
      <path d="M8 21v-3a2 2 0 0 0-2-2H3" />
      <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
    </svg>
  );
}

/**
 * Reusable Global Header Component.
 *
 * Left: mobile menu trigger + dynamic page title from the active sidebar route.
 * Right: theme toggle, notifications, fullscreen toggle, and profile menu.
 */
export function GlobalHeader({
  user,
  isMobileMenuOpen,
  onToggleMobileMenu,
  onLogout,
}: GlobalHeaderProps) {
  const location = useLocation();
  const pageTitle = resolvePageTitle(location.pathname);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const syncFullscreen = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };

    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Browser may deny fullscreen without a valid gesture or support.
    }
  }, []);

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border bg-card/90 px-2.5 backdrop-blur-md transition-colors sm:px-6 lg:px-8">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-3">
        <button
          type="button"
          onClick={onToggleMobileMenu}
          aria-expanded={isMobileMenuOpen}
          aria-controls="mobile-navigation-drawer"
          aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-all hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <h1 className="truncate text-sm font-semibold tracking-tight text-foreground sm:text-lg">
          {pageTitle}
        </h1>
      </div>

      <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
        <ThemeToggle />

        <NotificationsMenu />

        <Tooltip
          title={isFullscreen ? 'Exit full screen' : 'Full screen'}
          placement="bottom"
        >
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
            className="hidden h-10 w-10 items-center justify-center rounded-lg text-slate-700 transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:text-slate-200 sm:inline-flex"
          >
            {isFullscreen ? (
              <ExitFullscreenIcon className="h-5 w-5" />
            ) : (
              <EnterFullscreenIcon className="h-5 w-5" />
            )}
          </button>
        </Tooltip>

        <UserProfileMenu user={user} onLogout={onLogout} />
      </div>
    </header>
  );
}

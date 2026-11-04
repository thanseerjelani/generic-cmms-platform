import { LogOut, Menu, Shield } from 'lucide-react';

import { ThemeToggle } from '@/components/common/ThemeToggle';
import { Button } from '@/components/ui/Button';
import { formatRoleName } from '@/lib/utils';
import type { CurrentUser } from '@/types/api';
import { UserProfileMenu } from './UserProfileMenu';

export interface GlobalHeaderProps {
  user: CurrentUser | null;
  isMobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
  onLogout: () => void;
  organizationName?: string | null;
  environment?: string;
}

/**
 * Reusable Global Header Component.
 *
 * Implements accessible navigation triggers, authentic environment indicators,
 * crisp multi-role badge chips, and universal sign-out access with modern glassmorphism styling.
 */
export function GlobalHeader({
  user,
  isMobileMenuOpen,
  onToggleMobileMenu,
  onLogout,
  organizationName,
  environment = 'ON-PREMISES',
}: GlobalHeaderProps) {
  const roles = user?.roles || [];

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border/70 bg-card/85 backdrop-blur-md px-4 sm:px-6 lg:px-8 transition-colors">
      {/* Left: Mobile Drawer Trigger & Environment/Organization Information */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onToggleMobileMenu}
          aria-expanded={isMobileMenuOpen}
          aria-controls="mobile-navigation-drawer"
          aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 transition-all lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2.5 text-sm text-muted-foreground font-mono">
          <span className="flex items-center gap-1.5 rounded-lg border border-border/70 bg-muted/40 px-2.5 py-1 text-foreground font-semibold shadow-sm">
            <Shield className="h-3.5 w-3.5 text-primary shrink-0" />
            <span className="tracking-wide text-xs">{environment}</span>
          </span>

          {organizationName && (
            <>
              <span className="text-border font-mono">/</span>
              <span className="text-foreground font-semibold truncate max-w-[160px] sm:max-w-[280px] text-sm">
                {organizationName}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Right: Role Indicator, Theme Switcher & User Profile Controls */}
      <div className="flex items-center gap-3">
        {/* Multi-Role Badge Display */}
        {roles.length > 0 && (
          <div className="hidden lg:flex items-center gap-1.5">
            <span className="rounded-md border border-primary/25 bg-primary/10 px-2.5 py-0.5 font-sans text-xs font-semibold text-primary shadow-sm tracking-wide">
              {formatRoleName(roles[0])}
            </span>
            {roles.length > 1 && (
              <span
                className="rounded-md bg-accent/15 border border-accent/25 px-1.5 py-0.5 font-mono text-xs font-bold text-accent"
                title={`Additional roles: ${roles.slice(1).join(', ')}`}
              >
                +{roles.length - 1}
              </span>
            )}
          </div>
        )}

        <ThemeToggle />
        <div className="h-4 w-px bg-border/80" />

        {/* User Account Menu */}
        <UserProfileMenu user={user} onLogout={onLogout} />

        {/* Desktop Quick Sign Out Button */}
        <Button
          variant="outline"
          size="sm"
          onClick={onLogout}
          leftIcon={<LogOut className="h-3.5 w-3.5" />}
          className="hidden sm:inline-flex text-xs rounded-lg hover:border-destructive/30 hover:bg-destructive/10 hover:text-destructive transition-colors"
        >
          Sign out
        </Button>
      </div>
    </header>
  );
}

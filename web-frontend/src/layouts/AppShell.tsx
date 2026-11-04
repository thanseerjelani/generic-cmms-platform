import { useEffect, useState } from 'react';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, LogOut, Settings, Wrench } from 'lucide-react';

import { Breadcrumbs } from '@/components/navigation/Breadcrumbs';
import { GlobalHeader } from '@/components/navigation/GlobalHeader';
import { MobileNavigation } from '@/components/navigation/MobileNavigation';
import { SidebarNavigation } from '@/components/navigation/SidebarNavigation';
import { getVisibleNavigation } from '@/config/navigation';
import { FeatureErrorBoundary } from '@/error-boundaries/FeatureErrorBoundary';
import { authApi } from '@/lib/api/auth.api';
import { organizationApi } from '@/lib/api/organization.api';
import { formatRoleName } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { useUIStore } from '@/store/ui.store';

export function AppShell() {
  const navigate = useNavigate();
  const { user, clearSession, hasPermission } = useAuthStore();
  const { sidebarOpen, toggleSidebar } = useUIStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [organizationName, setOrganizationName] = useState<string | null>(null);

  useEffect(() => {
    if (hasPermission('organization.profile.read')) {
      organizationApi
        .getProfile()
        .then((profile) => {
          if (profile?.name) setOrganizationName(profile.name);
        })
        .catch(() => {
          // Graceful fallback if network or uninitialized
        });
    }
  }, [hasPermission]);

  const handleLogout = async () => {
    try {
      await authApi.logout();
    } catch {
      // Proceed with local cleanup regardless of network status
    } finally {
      clearSession();
      navigate('/login');
    }
  };

  const userRoles = user?.roles || [];
  const navigationGroups = getVisibleNavigation(userRoles, hasPermission);
  const userInitial = user?.full_name?.charAt(0)?.toUpperCase() || 'U';
  const primaryRole = userRoles[0] || 'USER';

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      {/* ── Sidebar (Desktop: Permanent High-Performance Dark Slate Finish) ── */}
      <aside
        className={`hidden lg:flex flex-col h-full bg-[#0c121d] border-r border-[#1e293b] text-slate-100 transition-all duration-300 ease-in-out select-none shrink-0 ${
          sidebarOpen ? 'w-64' : 'w-[68px]'
        }`}
      >
        {/* Brand header */}
        <div
          className={`flex h-16 items-center border-b border-[#1e293b] shrink-0 ${
            sidebarOpen ? 'px-4 justify-between' : 'px-[18px] justify-center'
          }`}
        >
          <Link to="/" className="flex items-center gap-3 overflow-hidden min-w-0">
            {/* Logo mark */}
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary shadow-glow-sm text-white">
              <Wrench className="h-4.5 w-4.5" />
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-accent border-2 border-[#0c121d]" />
            </div>

            {sidebarOpen && (
              <div className="overflow-hidden min-w-0 animate-fade-in-fast">
                <div className="font-display text-base font-extrabold tracking-tight text-white truncate leading-tight">
                  GENERIC CMMS
                </div>
                <div className="text-xs font-mono tracking-[0.14em] text-slate-400 uppercase truncate">
                  Industrial Platform
                </div>
              </div>
            )}
          </Link>

          {sidebarOpen && (
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Collapse sidebar"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800/80 hover:text-white transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Collapse toggle when sidebar is closed */}
        {!sidebarOpen && (
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="absolute left-[68px] top-[22px] z-50 hidden lg:flex h-6 w-4 items-center justify-center rounded-r-md bg-primary text-white shadow-glow-sm hover:bg-primary/90 transition-colors"
          >
            <ChevronRight className="h-3 w-3" />
          </button>
        )}

        {/* Declarative modular navigation links */}
        <SidebarNavigation groups={navigationGroups} sidebarOpen={sidebarOpen} />

        {/* Settings shortcut at bottom */}
        <div className="border-t border-[#1e293b] px-3 py-2.5">
          <Link
            to="/settings"
            className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800/80 hover:text-white transition-colors ${
              !sidebarOpen ? 'justify-center px-2' : ''
            }`}
            title={!sidebarOpen ? 'Settings' : undefined}
          >
            <Settings className="h-4.5 w-4.5 shrink-0 text-slate-400" />
            {sidebarOpen && <span>Settings</span>}
          </Link>
        </div>

        {/* User profile footer in sidebar */}
        <div className="border-t border-[#1e293b] p-3">
          {sidebarOpen ? (
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 overflow-hidden min-w-0">
                {/* Avatar */}
                <div className="relative shrink-0">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-primary to-accent text-white font-bold text-xs shadow-sm">
                    {userInitial}
                  </div>
                  <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-success border-2 border-[#0c121d]" />
                </div>
                <div className="overflow-hidden min-w-0">
                  <div className="text-sm font-semibold text-white truncate">
                    {user?.full_name}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-slate-400 font-mono truncate mt-0.5">
                    <span className="rounded bg-primary/25 border border-primary/40 px-2 py-0.5 font-bold uppercase text-sky-300 tracking-wide text-[10px]">
                      {formatRoleName(primaryRole)}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Sign out"
                title="Sign out"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-destructive/20 hover:text-destructive transition-colors shrink-0"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <div className="relative">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-primary to-accent text-white font-bold text-xs shadow-sm">
                  {userInitial}
                </div>
                <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-success border-2 border-[#0c121d]" />
              </div>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Sign out"
                title="Sign out"
                className="flex w-full items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-destructive/20 hover:text-destructive transition-colors"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* ── Mobile Sidebar Drawer ─────────────────────────────────────────── */}
      <MobileNavigation
        isOpen={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        groups={navigationGroups}
        onLogout={handleLogout}
        userFullName={user?.full_name}
        userRole={userRoles[0]}
      />

      {/* ── Main Content Area ──────────────────────────────────────────────── */}
      <div className="flex flex-1 flex-col h-full overflow-hidden min-w-0">
        {/* Reusable Global Header */}
        <GlobalHeader
          user={user}
          isMobileMenuOpen={mobileMenuOpen}
          onToggleMobileMenu={() => setMobileMenuOpen((prev) => !prev)}
          onLogout={handleLogout}
          organizationName={organizationName}
        />

        {/* Page Content Viewport with Breadcrumbs and FeatureErrorBoundary */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden bg-mesh">
          <div className="w-full px-4 sm:px-6 lg:px-8 py-4 sm:py-5 space-y-4">
            <Breadcrumbs />
            <FeatureErrorBoundary>
              <Outlet />
            </FeatureErrorBoundary>
          </div>
        </main>
      </div>
    </div>
  );
}

import { LogOut, Wrench, X } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import type { NavigationGroup } from '@/config/navigation';
import { SidebarNavigation } from './SidebarNavigation';

interface MobileNavigationProps {
  isOpen: boolean;
  onClose: () => void;
  groups: NavigationGroup[];
  onLogout: () => void;
  userFullName?: string;
  userRole?: string;
}

export function MobileNavigation({
  isOpen,
  onClose,
  groups,
  onLogout,
  userFullName,
  userRole,
}: MobileNavigationProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex lg:hidden">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-background/80 backdrop-blur-md transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer */}
      <div
        id="mobile-navigation-drawer"
        className="relative flex w-80 max-w-[85vw] flex-col bg-[#0c121d] border-r border-[#1e293b] p-4 z-10 shadow-2xl animate-in slide-in-from-left duration-200"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-[#1e293b]">
          <div className="flex items-center gap-3">
            <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-white shadow-glow-sm">
              <Wrench className="h-4.5 w-4.5" />
              <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-accent border-2 border-[#0c121d]" />
            </div>
            <div>
              <div className="font-display text-base font-extrabold tracking-tight text-white">
                GENERIC CMMS
              </div>
              <div className="text-xs font-mono text-slate-400 uppercase tracking-[0.14em]">
                Industrial Platform
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation drawer"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation list */}
        <div className="flex-1 overflow-y-auto py-2">
          <SidebarNavigation groups={groups} sidebarOpen={true} onItemClick={onClose} />
        </div>

        {/* Footer profile & logout */}
        <div className="border-t border-[#1e293b] pt-4 mt-2 space-y-3">
          <div className="flex items-center gap-3 px-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-primary to-accent text-white font-mono text-xs font-bold shadow-sm">
              {userFullName?.charAt(0) || 'U'}
            </div>
            <div className="overflow-hidden">
              <div className="text-sm font-semibold text-white truncate">{userFullName}</div>
              <div className="text-xs font-mono text-slate-400 uppercase">{userRole}</div>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onClose();
              onLogout();
            }}
            leftIcon={<LogOut className="h-4 w-4" />}
            className="w-full text-destructive border-slate-800 hover:bg-destructive/10 hover:border-destructive/30"
          >
            Sign out
          </Button>
        </div>
      </div>
    </div>
  );
}

import { RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { formatRoleName } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { AdminDashboardSection } from '../components/AdminDashboardSection';
import { ManagerDashboardSection } from '../components/ManagerDashboardSection';
import { OperatorDashboardSection } from '../components/OperatorDashboardSection';
import { SupervisorDashboardSection } from '../components/SupervisorDashboardSection';
import { useRefreshDashboard } from '../hooks/useDashboardData';

export function DashboardPage() {
  const { user, hasPermission } = useAuthStore();
  const refreshDashboard = useRefreshDashboard();

  const roles = user?.roles || [];
  const isAdmin = roles.includes('ADMIN');
  const isManager = roles.includes('MANAGER');
  const isSupervisor = roles.includes('SUPERVISOR');
  const isTechnician = roles.includes('TECHNICIAN');
  const isTechnicianOnly = isTechnician && !isAdmin && !isManager && !isSupervisor;
  const showFallback = !isAdmin && !isManager && !isSupervisor && !isTechnician;

  const roleSummary =
    roles.length > 0 ? roles.map(formatRoleName).join(', ') : 'Operations';

  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Slim Command Header */}
      <div className="flex flex-col gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
              Welcome back, {user?.full_name ?? 'Operator'}
            </h1>
            {!isTechnicianOnly && (
              <>
                <span className="inline-flex items-center rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-primary">
                  {roleSummary}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-md border border-success/30 bg-success/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-success">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" />
                  Online
                </span>
              </>
            )}
          </div>
          {isTechnicianOnly ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {todayLabel} · Tap a task below to start or continue your maintenance work.
            </p>
          ) : (
            user?.user_code && (
              <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                ID: {user.user_code}
              </p>
            )
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size={isTechnicianOnly ? 'md' : 'sm'}
          onClick={() => void refreshDashboard()}
          className="self-start sm:self-auto"
        >
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {/* Role-Specific Command Views */}
      {isAdmin && <AdminDashboardSection />}

      {isManager && <ManagerDashboardSection />}

      {isSupervisor && <SupervisorDashboardSection />}

      {isTechnician && (
        <OperatorDashboardSection canViewTeams={hasPermission('teams.read')} />
      )}

      {showFallback && <ManagerDashboardSection />}
    </div>
  );
}

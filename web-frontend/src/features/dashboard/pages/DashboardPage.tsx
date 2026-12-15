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
  const showFallback = !isAdmin && !isManager && !isSupervisor && !isTechnician;

  const roleSummary =
    roles.length > 0 ? roles.map(formatRoleName).join(', ') : 'Operations';

  return (
    <div className="space-y-5 sm:space-y-6 animate-fade-in">
      {/* Slim Command Header */}
      <div className="flex items-start justify-between gap-3 border-b border-border/70 pb-4 sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-lg font-bold tracking-tight text-foreground sm:text-2xl">
              Welcome back, {user?.full_name ?? 'Operator'}
            </h1>
            <span className="inline-flex items-center rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-primary">
              {roleSummary}
            </span>
          </div>
          {user?.user_code && (
            <p className="mt-0.5 font-mono text-xs text-muted-foreground">
              ID: {user.user_code}
            </p>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void refreshDashboard()}
          aria-label="Refresh"
          title="Refresh dashboard"
          className="h-9 w-9 shrink-0 p-0"
        >
          <RefreshCw className="h-4 w-4" />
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

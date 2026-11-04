import { useEffect, useState } from 'react';
import { Activity, Cpu, Database, HardDrive, ShieldCheck, Sparkles } from 'lucide-react';

import { departmentsApi } from '@/lib/api/departments.api';
import { shiftsApi } from '@/lib/api/shifts.api';
import { teamsApi } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';
import { formatRoleName } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { AdminDashboardSection } from '../components/AdminDashboardSection';
import { ManagerDashboardSection } from '../components/ManagerDashboardSection';
import { OperatorDashboardSection } from '../components/OperatorDashboardSection';
import { SupervisorDashboardSection } from '../components/SupervisorDashboardSection';

export function DashboardPage() {
  const { user, hasPermission } = useAuthStore();

  const [stats, setStats] = useState({
    usersCount: 0,
    teamsCount: 0,
    departmentsCount: 0,
    shiftsCount: 0,
    isLoading: true,
  });

  useEffect(() => {
    async function loadStats() {
      try {
        const [usersRes, teamsRes, deptsRes, shiftsRes] = await Promise.allSettled([
          hasPermission('users.read') ? usersApi.listUsers({ limit: 1 }) : Promise.resolve(null),
          hasPermission('teams.read') ? teamsApi.listTeams() : Promise.resolve(null),
          hasPermission('departments.read') ? departmentsApi.listDepartments() : Promise.resolve(null),
          hasPermission('shifts.read') ? shiftsApi.listShifts() : Promise.resolve(null),
        ]);

        setStats({
          usersCount: usersRes.status === 'fulfilled' && usersRes.value ? usersRes.value.total : 0,
          teamsCount: teamsRes.status === 'fulfilled' && teamsRes.value ? teamsRes.value.length : 0,
          departmentsCount:
            deptsRes.status === 'fulfilled' && deptsRes.value ? deptsRes.value.length : 0,
          shiftsCount:
            shiftsRes.status === 'fulfilled' && shiftsRes.value ? shiftsRes.value.length : 0,
          isLoading: false,
        });
      } catch {
        setStats((prev) => ({ ...prev, isLoading: false }));
      }
    }

    loadStats();
  }, [hasPermission]);

  const roles = user?.roles || [];
  const isAdmin = roles.includes('ADMIN');
  const isManager = roles.includes('MANAGER');
  const isSupervisor = roles.includes('SUPERVISOR');
  const isTechnician = roles.includes('TECHNICIAN');

  // If user has no explicit matching role, default to showing permitted sections
  const showFallback = !isAdmin && !isManager && !isSupervisor && !isTechnician;

  return (
    <div className="space-y-8 animate-fade-in">
      {/* ── Welcome Banner / Mission Control Header ───────────────────────── */}
      <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-gradient-to-br from-card via-card/90 to-primary/5 p-6 sm:p-8 shadow-card">
        {/* Subtle background glow */}
        <div className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-primary/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-accent/10 blur-3xl" />

        <div className="relative flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-0.5 font-mono text-[10px] font-bold text-primary uppercase tracking-wider">
                <Sparkles className="h-3 w-3" />
                Plant Operational Cockpit
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-success">
                <span className="h-1.5 w-1.5 rounded-full bg-success animate-pulse" />
                Live Systems
              </span>
            </div>

            <h1 className="font-display text-2xl font-black tracking-tight text-foreground sm:text-3xl lg:text-4xl">
              Welcome back, <span className="text-gradient-primary">{user?.full_name}</span>
            </h1>

            <p className="text-xs sm:text-sm text-muted-foreground max-w-2xl">
              Authorized role scope:{' '}
              <span className="font-semibold text-foreground">
                {roles.length > 0 ? roles.map(formatRoleName).join(', ') : 'Technician'}
              </span>{' '}
              <span className="font-mono text-xs text-muted-foreground/80">({user?.user_code})</span>.
              All preventive and on-demand maintenance telemetry synchronized.
            </p>
          </div>

          {/* Quick telemetry badge cluster */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-3">
            <div className="rounded-xl border border-border/70 bg-card/80 backdrop-blur-sm p-3 font-mono text-center min-w-[100px] shadow-sm">
              <div className="text-[10px] text-muted-foreground uppercase tracking-wider">STATUS</div>
              <div className="text-sm font-bold text-success flex items-center justify-center gap-1 mt-0.5">
                <Activity className="h-3.5 w-3.5" /> READY
              </div>
            </div>
            <div className="rounded-xl border border-border/70 bg-card/80 backdrop-blur-sm p-3 font-mono text-center min-w-[100px] shadow-sm">
              <div className="text-[10px] text-muted-foreground uppercase tracking-wider">ENV</div>
              <div className="text-sm font-bold text-foreground mt-0.5">ON-PREM</div>
            </div>
          </div>
        </div>
      </div>

      {/* Role-Oriented Dashboard Sections (Rendered as union for multi-role users) */}
      {isAdmin && (
        <AdminDashboardSection
          usersCount={stats.usersCount}
          departmentsCount={stats.departmentsCount}
          shiftsCount={stats.shiftsCount}
          isLoading={stats.isLoading}
          canInvite={hasPermission('users.invite')}
        />
      )}

      {isManager && (
        <ManagerDashboardSection
          teamsCount={stats.teamsCount}
          usersCount={stats.usersCount}
          isLoading={stats.isLoading}
          canCreateTeam={hasPermission('teams.create')}
        />
      )}

      {isSupervisor && (
        <SupervisorDashboardSection
          teamsCount={stats.teamsCount}
          isLoading={stats.isLoading}
          canViewTeams={hasPermission('teams.read')}
        />
      )}

      {isTechnician && (
        <OperatorDashboardSection canViewTeams={hasPermission('teams.read')} />
      )}

      {showFallback && (
        <ManagerDashboardSection
          teamsCount={stats.teamsCount}
          usersCount={stats.usersCount}
          isLoading={stats.isLoading}
          canCreateTeam={hasPermission('teams.create')}
        />
      )}

      {/* System Invariant & Security Status Card */}
      <div className="rounded-2xl border border-border/80 bg-card/80 backdrop-blur-md p-6 sm:p-7 space-y-5 shadow-card hover-lift">
        <div className="flex items-center justify-between border-b border-border/60 pb-4">
          <div className="flex items-center gap-2.5 text-sm font-bold text-foreground">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary border border-primary/20">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <span>Platform &amp; Infrastructure Governance</span>
          </div>
          <span className="rounded-full bg-success/10 border border-success/30 px-3 py-1 font-mono text-[10px] font-bold text-success uppercase tracking-wider">
            Active · On-Premises
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
          <div className="rounded-xl border border-border/60 bg-muted/20 p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-muted-foreground font-semibold uppercase text-[10px] tracking-wider">
              <Database className="h-3.5 w-3.5 text-primary" />
              Database Architecture
            </div>
            <div className="text-foreground font-mono font-bold text-xs">PostgreSQL + SQLAlchemy 2.x</div>
            <p className="text-muted-foreground text-[11px] leading-relaxed">
              Alembic migrations synchronized at enterprise revision schema.
            </p>
          </div>

          <div className="rounded-xl border border-border/60 bg-muted/20 p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-muted-foreground font-semibold uppercase text-[10px] tracking-wider">
              <Cpu className="h-3.5 w-3.5 text-primary" />
              Security Framework
            </div>
            <div className="text-foreground font-mono font-bold text-xs">Argon2id + Dual-Token RBAC</div>
            <p className="text-muted-foreground text-[11px] leading-relaxed">
              NIST SP 800-63B password policy with session family revocation.
            </p>
          </div>

          <div className="rounded-xl border border-border/60 bg-muted/20 p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-muted-foreground font-semibold uppercase text-[10px] tracking-wider">
              <HardDrive className="h-3.5 w-3.5 text-primary" />
              Upcoming Engine
            </div>
            <div className="text-foreground font-mono font-bold text-xs">Milestone 9 (Locations &amp; Hierarchy)</div>
            <p className="text-muted-foreground text-[11px] leading-relaxed">
              Physical asset tree and site-location scopes scheduled next.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

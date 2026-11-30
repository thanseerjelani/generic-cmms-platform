import { Activity, ArrowUpRight, CalendarDays, ClipboardList, Layers, Users, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/Button';

interface ManagerDashboardProps {
  teamsCount: number;
  usersCount: number;
  isLoading: boolean;
  canCreateTeam: boolean;
}

export function ManagerDashboardSection({
  teamsCount,
  usersCount,
  isLoading,
  canCreateTeam,
}: ManagerDashboardProps) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-border/70 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary border border-primary/25">
            <Layers className="h-4 w-4" />
          </div>
          <h2 className="font-display text-sm font-bold tracking-tight text-foreground uppercase">
            Operations &amp; Maintenance Management
          </h2>
        </div>
        <span className="rounded-full bg-accent/10 border border-accent/25 px-2.5 py-0.5 font-mono text-[10px] font-bold text-accent uppercase tracking-wider">
          Manager Workspace
        </span>
      </div>

      {/* Active Operational Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div className="relative group overflow-hidden rounded-lg border border-border bg-card p-6 space-y-3 shadow-card hover:shadow-card-hover transition-all">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Maintenance Teams
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary border border-primary/20 group-hover:scale-110 transition-transform">
              <Layers className="h-4.5 w-4.5" />
            </div>
          </div>
          <div className="font-display text-3xl font-extrabold text-foreground tracking-tight">
            {isLoading ? (
              <span className="inline-block h-8 w-12 rounded bg-muted animate-pulse" />
            ) : (
              teamsCount
            )}
          </div>
          <div className="flex items-center justify-between pt-1 border-t border-border/40">
            <p className="text-[11px] text-muted-foreground">Active multi-disciplinary response units</p>
            <Link to="/teams" className="text-primary hover:text-primary/80 transition-colors">
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div className="relative group overflow-hidden rounded-lg border border-border bg-card p-6 space-y-3 shadow-card hover:shadow-card-hover transition-all">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Operational Personnel
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10 text-accent border border-accent/20 group-hover:scale-110 transition-transform">
              <Users className="h-4.5 w-4.5" />
            </div>
          </div>
          <div className="font-display text-3xl font-extrabold text-foreground tracking-tight">
            {isLoading ? (
              <span className="inline-block h-8 w-12 rounded bg-muted animate-pulse" />
            ) : (
              usersCount
            )}
          </div>
          <div className="flex items-center justify-between pt-1 border-t border-border/40">
            <p className="text-[11px] text-muted-foreground">Registered technicians &amp; supervisors</p>
            <Link to="/teams" className="text-accent hover:text-accent/80 transition-colors">
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* Work Queue & Execution Skeleton */}
      <div className="rounded-lg border border-border bg-card p-6 space-y-5 shadow-card">
        <div className="flex items-center justify-between">
          <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            Work Order &amp; Execution Queue
          </div>
          <span className="rounded-full bg-muted/60 border border-border px-2.5 py-0.5 font-mono text-[9px] text-muted-foreground font-semibold">
            Roadmap M11+
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl border border-dashed border-border/80 p-5 text-center space-y-2.5 bg-muted/15 hover:bg-muted/25 transition-colors">
            <div className="flex h-10 w-10 mx-auto items-center justify-center rounded-xl bg-muted/40 text-muted-foreground/80">
              <ClipboardList className="h-5 w-5" />
            </div>
            <div className="text-xs font-semibold text-foreground">Active Work Orders</div>
            <p className="text-[10px] text-muted-foreground leading-relaxed">Core reactive and corrective maintenance engine</p>
          </div>

          <div className="rounded-xl border border-dashed border-border/80 p-5 text-center space-y-2.5 bg-muted/15 hover:bg-muted/25 transition-colors">
            <div className="flex h-10 w-10 mx-auto items-center justify-center rounded-xl bg-muted/40 text-muted-foreground/80">
              <Activity className="h-5 w-5" />
            </div>
            <div className="text-xs font-semibold text-foreground">Maintenance Requests</div>
            <p className="text-[10px] text-muted-foreground leading-relaxed">Operator triage, approval, and team dispatch portal</p>
          </div>

          <div className="rounded-xl border border-dashed border-border/80 p-5 text-center space-y-2.5 bg-muted/15 hover:bg-muted/25 transition-colors">
            <div className="flex h-10 w-10 mx-auto items-center justify-center rounded-xl bg-muted/40 text-muted-foreground/80">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div className="text-xs font-semibold text-foreground">Preventive Maintenance</div>
            <p className="text-[10px] text-muted-foreground leading-relaxed">Calendar and meter-triggered recurring routines</p>
          </div>
        </div>

        <div className="flex items-center gap-3 pt-2">
          {canCreateTeam && (
            <Button variant="primary" size="sm" asChild className="rounded-md shadow-glow-sm">
              <Link to="/teams">
                <Wrench className="mr-1.5 h-3.5 w-3.5" />
                Configure Team
              </Link>
            </Button>
          )}
          <Button variant="outline" size="sm" asChild className="rounded-md hover:shadow-card-hover">
            <Link to="/teams">View Teams Directory</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

import { ArrowUpRight, Award, CheckSquare, ClipboardCheck, Clock, Users } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/Button';

interface SupervisorDashboardProps {
  teamsCount: number;
  isLoading: boolean;
  canViewTeams: boolean;
}

export function SupervisorDashboardSection({
  teamsCount,
  isLoading,
  canViewTeams,
}: SupervisorDashboardProps) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-border/70 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary border border-primary/25">
            <Award className="h-4 w-4" />
          </div>
          <h2 className="font-display text-sm font-bold tracking-tight text-foreground uppercase">
            Field Supervision &amp; Verification
          </h2>
        </div>
        <span className="rounded-full bg-primary/10 border border-primary/25 px-2.5 py-0.5 font-mono text-[10px] font-bold text-primary uppercase tracking-wider">
          Supervisor Workspace
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        <div className="relative group overflow-hidden rounded-lg border border-border bg-card p-6 space-y-3 shadow-card hover:shadow-card-hover transition-all">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Supervised Teams
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary border border-primary/20 group-hover:scale-110 transition-transform">
              <Users className="h-4.5 w-4.5" />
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
            <p className="text-[11px] text-muted-foreground">Teams available for operational coordination</p>
            <Link to="/teams" className="text-primary hover:text-primary/80 transition-colors">
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Planned Review & Workload Skeletons */}
        <div className="rounded-lg border border-dashed border-border bg-muted/15 p-6 space-y-3 hover:bg-muted/25 transition-colors">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider">Pending Verifications</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground">
              <ClipboardCheck className="h-4.5 w-4.5" />
            </div>
          </div>
          <div className="font-mono text-sm font-semibold text-muted-foreground">Planned (M10+)</div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">Sign-off queue for completed work orders</p>
        </div>

        <div className="rounded-lg border border-dashed border-border bg-muted/15 p-6 space-y-3 hover:bg-muted/25 transition-colors">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider">Shift Inspection Tasks</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground">
              <CheckSquare className="h-4.5 w-4.5" />
            </div>
          </div>
          <div className="font-mono text-sm font-semibold text-muted-foreground">Planned (M10+)</div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">Safety checklist completion and shift handover</p>
        </div>
      </div>

      {canViewTeams && (
        <div className="flex items-center gap-2.5">
          <Button variant="outline" size="sm" asChild className="rounded-md hover:shadow-card-hover">
            <Link to="/teams">
              <Users className="mr-1.5 h-3.5 w-3.5 text-primary" />
              Open Team Directory
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild className="rounded-md hover:shadow-card-hover">
            <Link to="/departments">
              <Clock className="mr-1.5 h-3.5 w-3.5 text-warning" />
              View Shift Windows
            </Link>
          </Button>
        </div>
      )}
    </div>
  );
}

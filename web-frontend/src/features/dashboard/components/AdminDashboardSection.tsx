import { ArrowUpRight, Boxes, Clock, KeyRound, Shield, UserCheck, Users } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/Button';

interface AdminDashboardProps {
  usersCount: number;
  departmentsCount: number;
  shiftsCount: number;
  isLoading: boolean;
  canInvite: boolean;
}

export function AdminDashboardSection({
  usersCount,
  departmentsCount,
  shiftsCount,
  isLoading,
  canInvite,
}: AdminDashboardProps) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-border/70 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary border border-primary/25">
            <Shield className="h-4 w-4" />
          </div>
          <h2 className="font-display text-sm font-bold tracking-tight text-foreground uppercase">
            System &amp; Organization Governance
          </h2>
        </div>
        <span className="rounded-full bg-primary/10 border border-primary/25 px-2.5 py-0.5 font-mono text-[10px] font-bold text-primary uppercase tracking-wider">
          Admin Console
        </span>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        {/* Metric 1 */}
        <div className="relative group overflow-hidden rounded-lg border border-border bg-card p-6 space-y-3 shadow-card hover:shadow-card-hover transition-all">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Total User Accounts
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary border border-primary/20 group-hover:scale-110 transition-transform">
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
            <p className="text-[11px] text-muted-foreground">Provisioned employees &amp; admins</p>
            <Link to="/users" className="text-primary hover:text-primary/80 transition-colors">
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Metric 2 */}
        <div className="relative group overflow-hidden rounded-lg border border-border bg-card p-6 space-y-3 shadow-card hover:shadow-card-hover transition-all">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Plant Departments
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10 text-accent border border-accent/20 group-hover:scale-110 transition-transform">
              <Boxes className="h-4.5 w-4.5" />
            </div>
          </div>
          <div className="font-display text-3xl font-extrabold text-foreground tracking-tight">
            {isLoading ? (
              <span className="inline-block h-8 w-12 rounded bg-muted animate-pulse" />
            ) : (
              departmentsCount
            )}
          </div>
          <div className="flex items-center justify-between pt-1 border-t border-border/40">
            <p className="text-[11px] text-muted-foreground">Operational plant divisions</p>
            <Link to="/departments" className="text-accent hover:text-accent/80 transition-colors">
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Metric 3 */}
        <div className="relative group overflow-hidden rounded-lg border border-border bg-card p-6 space-y-3 shadow-card hover:shadow-card-hover transition-all">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Configured Shifts
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-warning/10 text-warning border border-warning/20 group-hover:scale-110 transition-transform">
              <Clock className="h-4.5 w-4.5" />
            </div>
          </div>
          <div className="font-display text-3xl font-extrabold text-foreground tracking-tight">
            {isLoading ? (
              <span className="inline-block h-8 w-12 rounded bg-muted animate-pulse" />
            ) : (
              shiftsCount
            )}
          </div>
          <div className="flex items-center justify-between pt-1 border-t border-border/40">
            <p className="text-[11px] text-muted-foreground">Scheduled operating shift windows</p>
            <Link to="/shifts" className="text-warning hover:text-warning/80 transition-colors">
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* Admin Action Shortcuts */}
      <div className="rounded-lg border border-border bg-card p-6 space-y-4 shadow-card">
        <div className="flex items-center justify-between">
          <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            Governance &amp; Access Controls
          </div>
          <span className="text-[11px] font-mono text-muted-foreground">Direct Shortcuts</span>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {canInvite && (
            <Button variant="primary" size="sm" asChild className="rounded-md shadow-glow-sm">
              <Link to="/invitations">
                <UserCheck className="mr-1.5 h-3.5 w-3.5" />
                Invite Employee
              </Link>
            </Button>
          )}
          <Button variant="outline" size="sm" asChild className="rounded-md hover:shadow-card-hover">
            <Link to="/users">
              <Users className="mr-1.5 h-3.5 w-3.5 text-primary" />
              User Directory
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild className="rounded-md hover:shadow-card-hover">
            <Link to="/departments">
              <Boxes className="mr-1.5 h-3.5 w-3.5 text-accent" />
              Manage Departments
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild className="rounded-md hover:shadow-card-hover">
            <Link to="/shifts">
              <Clock className="mr-1.5 h-3.5 w-3.5 text-warning" />
              Manage Shifts
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild className="rounded-md hover:shadow-card-hover">
            <Link to="/settings">
              <KeyRound className="mr-1.5 h-3.5 w-3.5" />
              Platform Settings
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

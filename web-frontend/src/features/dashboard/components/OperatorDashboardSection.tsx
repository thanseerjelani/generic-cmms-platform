import { Barcode, ClipboardList, Clock, Users, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/Button';

interface OperatorDashboardProps {
  canViewTeams: boolean;
}

export function OperatorDashboardSection({ canViewTeams }: OperatorDashboardProps) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-border/70 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary border border-primary/25">
            <Wrench className="h-4 w-4" />
          </div>
          <h2 className="font-display text-sm font-bold tracking-tight text-foreground uppercase">
            Technician &amp; Operator Workstation
          </h2>
        </div>
        <span className="rounded-full bg-primary/10 border border-primary/25 px-2.5 py-0.5 font-mono text-[10px] font-bold text-primary uppercase tracking-wider">
          Field Operations
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        {/* Planned My Work Orders */}
        <div className="rounded-lg border border-dashed border-border bg-muted/15 p-6 space-y-3 hover:bg-muted/25 transition-colors">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider">Assigned Work Orders</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground">
              <ClipboardList className="h-4.5 w-4.5" />
            </div>
          </div>
          <div className="font-mono text-sm font-semibold text-muted-foreground">Planned (M10+)</div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">Personal execution queue for maintenance tasks</p>
        </div>

        {/* Planned Daily Schedule */}
        <div className="rounded-lg border border-dashed border-border bg-muted/15 p-6 space-y-3 hover:bg-muted/25 transition-colors">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider">Today's Schedule</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground">
              <Clock className="h-4.5 w-4.5" />
            </div>
          </div>
          <div className="font-mono text-sm font-semibold text-muted-foreground">Planned (M10+)</div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">Assigned operating shifts and on-call roster</p>
        </div>

        {/* Planned Mobile QR / Tool */}
        <div className="rounded-lg border border-dashed border-border bg-muted/15 p-6 space-y-3 hover:bg-muted/25 transition-colors">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold uppercase tracking-wider">Asset QR Lookup</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground">
              <Barcode className="h-4.5 w-4.5" />
            </div>
          </div>
          <div className="font-mono text-sm font-semibold text-muted-foreground">Planned (M10+)</div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">Scan equipment barcode or QR to view history</p>
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        {canViewTeams && (
          <Button variant="outline" size="sm" asChild className="rounded-md hover:shadow-card-hover">
            <Link to="/teams">
              <Users className="mr-1.5 h-3.5 w-3.5 text-primary" />
              View Team Directory
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}

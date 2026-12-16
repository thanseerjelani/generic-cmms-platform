import { AlertTriangle, CalendarClock, ClipboardCheck, ClipboardList, Users, Wrench } from 'lucide-react';

import { useOperationsDashboardData } from '../hooks/useDashboardData';
import { OperationalBreakdownPanel } from './OperationalBreakdownPanel';
import { ModuleDonutRow, OperationsHighlightRow } from './OperationsVisualSections';
import { OverviewStatCard } from './OverviewStatCard';

export function SupervisorDashboardSection() {
  const ops = useOperationsDashboardData({
    includeAssets: true,
    includeInventory: false,
    includePm: true,
    includeVerificationQueue: true,
  });

  const wo = ops.workOrders;
  const assetSummary = ops.assetSummary;

  return (
    <section aria-label="Supervisor Operations Overview" className="space-y-6">
      <OperationsHighlightRow ops={ops} variant="supervisor" />

      <div className="space-y-3">
        <div>
          <h2 className="font-display text-base font-bold tracking-tight text-foreground">
            Field Supervision Overview
          </h2>
          <p className="text-xs text-muted-foreground">
            Active team workload, completed work awaiting verification, and scheduled shift checklists
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3.5 xl:grid-cols-6 lg:gap-4">
          {ops.canReadWorkOrders && (
            <OverviewStatCard
              title="Active Work Orders"
              value={wo.activeTotal}
              categoryLabel="WORK ORDER"
              icon={ClipboardList}
              to="/work-orders"
              tone="primary"
              isLoading={ops.isLoading}
            />
          )}

          {ops.canReadWorkOrders && (
            <OverviewStatCard
              title="Needs Verification"
              value={wo.pendingVerification}
              categoryLabel="VERIFICATION"
              icon={ClipboardCheck}
              to="/work-orders?status=COMPLETED"
              tone="warning"
              isLoading={ops.isLoading}
            />
          )}

          {ops.canReadWorkOrders && (
            <OverviewStatCard
              title="Overdue Work Orders"
              value={wo.overdue}
              categoryLabel="WORK ORDER"
              icon={AlertTriangle}
              to="/work-orders"
              tone={wo.overdue > 0 ? 'destructive' : 'success'}
              isLoading={ops.isLoading}
            />
          )}

          {ops.canReadPm && (
            <OverviewStatCard
              title="PM Due Today"
              value={ops.pmToday?.total_checkpoint_count ?? 0}
              categoryLabel="PREVENTIVE"
              icon={CalendarClock}
              to="/pm/assignments"
              tone="info"
              isLoading={ops.isLoading && !ops.pmToday}
            />
          )}

          {ops.canReadAssets && (
            <OverviewStatCard
              title="Under Maintenance"
              value={assetSummary?.under_maintenance_assets ?? 0}
              categoryLabel="ASSET"
              icon={Wrench}
              to="/assets?status=UNDER_MAINTENANCE"
              tone="warning"
              isLoading={ops.isLoading && !assetSummary}
            />
          )}

          {ops.canReadTeams && (
            <OverviewStatCard
              title="Maintenance Teams"
              value={ops.teams.length}
              categoryLabel="TEAM"
              icon={Users}
              to="/teams"
              tone="primary"
              isLoading={ops.isLoading}
            />
          )}
        </div>
      </div>

      <ModuleDonutRow ops={ops} includeAssets includeInventory={false} />

      {ops.canReadWorkOrders && (
        <OperationalBreakdownPanel
          ops={ops}
          defaultTab="VERIFICATION"
          showAssetsTab
          showVerificationTab
        />
      )}
    </section>
  );
}

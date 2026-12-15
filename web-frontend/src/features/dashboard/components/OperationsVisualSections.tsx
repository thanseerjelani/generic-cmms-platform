import {
  CalendarClock,
  ClipboardList,
  Package,
  Users,
  Wrench,
} from 'lucide-react';

import type {
  AdminGovernanceData,
  OperationsDashboardData,
} from '../hooks/useDashboardData';
import { ModuleDonutCard } from './ModuleDonutCard';
import { RatioHighlightCard } from './RatioHighlightCard';

export type DashboardRoleVariant = 'admin' | 'manager' | 'supervisor';

export function OperationsHighlightRow({
  ops,
  org,
  variant = 'admin',
}: {
  ops: OperationsDashboardData;
  org?: AdminGovernanceData;
  variant?: DashboardRoleVariant;
}) {
  const assetSummary = ops.assetSummary;
  const wo = ops.workOrders;
  const inv = ops.inventorySummary;
  const pmToday = ops.pmToday;

  const totalAssets = assetSummary?.total_assets ?? 0;
  const activeAssets = assetSummary?.active_assets ?? 0;
  const underMaint = assetSummary?.under_maintenance_assets ?? 0;
  const woPipelineTotal = wo.activeTotal + wo.pendingVerification;

  if (variant === 'supervisor') {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 sm:[&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1">
        {ops.canReadWorkOrders && (
          <RatioHighlightCard
            title="Work Orders in Queue"
            value={woPipelineTotal}
            subtitle={`${wo.activeTotal} active · ${wo.pendingVerification} needs verification`}
            icon={ClipboardList}
            tone="primary"
            to="/work-orders"
            isLoading={ops.isLoading}
          />
        )}

        {ops.canReadTeams && (
          <RatioHighlightCard
            title="Maintenance Teams"
            value={ops.teams.length}
            subtitle="Active teams under field supervision"
            icon={Users}
            tone="info"
            to="/teams"
            isLoading={ops.isLoading}
          />
        )}

        {ops.canReadPm && (
          <RatioHighlightCard
            title="PM Next 7 Days"
            value={ops.pmUpcoming7dCount}
            subtitle={`${pmToday?.total_checkpoint_count ?? 0} due today · ${ops.pmActiveBatchesCount} active plans`}
            icon={CalendarClock}
            tone="success"
            to="/pm/assignments"
            isLoading={ops.isLoading}
          />
        )}
      </div>
    );
  }

  if (variant === 'manager') {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 sm:[&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1">
        {ops.canReadAssets && (
          <RatioHighlightCard
            title="Total Assets"
            value={totalAssets}
            subtitle={`${activeAssets} running · ${underMaint} under maintenance`}
            icon={Wrench}
            tone="info"
            to="/assets"
            isLoading={ops.isLoading && !assetSummary}
          />
        )}

        {ops.canReadWorkOrders && (
          <RatioHighlightCard
            title="Work Orders Overview"
            value={woPipelineTotal}
            subtitle={`${wo.activeTotal} active · ${wo.pendingVerification} needs verification`}
            icon={ClipboardList}
            tone="primary"
            to="/work-orders"
            isLoading={ops.isLoading}
          />
        )}

        {ops.canReadInventory && (
          <RatioHighlightCard
            title="Total Materials"
            value={inv?.total_materials ?? 0}
            subtitle={`${inv?.healthy_materials ?? 0} healthy stock · ${ops.checklistsTotal} checklists`}
            icon={Package}
            tone="success"
            to="/inventory"
            isLoading={ops.isLoading && !inv}
          />
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 sm:[&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1">
      {org?.canReadUsers && (
        <RatioHighlightCard
          title="Total Users"
          value={org.usersTotal}
          subtitle={`${org.teamsCount} teams · ${org.shiftsCount} shifts · ${org.rolesCount} roles`}
          icon={Users}
          tone="primary"
          to="/users"
          isLoading={org.isLoading}
        />
      )}

      {ops.canReadAssets && (
        <RatioHighlightCard
          title="Total Assets"
          value={totalAssets}
          subtitle={`${activeAssets} running · ${underMaint} under maintenance · ${org?.locationsTotal ?? 0} locations`}
          icon={Wrench}
          tone="info"
          to="/assets"
          isLoading={ops.isLoading && !assetSummary}
        />
      )}

      {ops.canReadWorkOrders && (
        <RatioHighlightCard
          title="Work Orders & PM"
          value={woPipelineTotal}
          subtitle={`${wo.activeTotal} active · ${wo.pendingVerification} to verify · ${ops.pmActiveBatchesCount} PM plans`}
          icon={ClipboardList}
          tone="success"
          to="/work-orders"
          isLoading={ops.isLoading}
        />
      )}
    </div>
  );
}

export function ModuleDonutRow({
  ops,
  includeAssets = true,
  includeInventory = true,
}: {
  ops: OperationsDashboardData;
  includeAssets?: boolean;
  includeInventory?: boolean;
}) {
  const assetSummary = ops.assetSummary;
  const wo = ops.workOrders;
  const inv = ops.inventorySummary;
  const pmToday = ops.pmToday;
  const pmBreakdown = ops.pmCalendarBreakdown;

  const woPipelineTotal = wo.activeTotal + wo.pendingVerification;
  const otherAssetsCount =
    (assetSummary?.inactive_assets ?? 0) + (assetSummary?.decommissioned_assets ?? 0);

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
      {includeAssets && ops.canReadAssets && (
        <ModuleDonutCard
          title="Asset Health"
          subtitle="Active vs maintenance & offline"
          icon={Wrench}
          total={assetSummary?.total_assets ?? 0}
          centerLabel="Total"
          actionLabel="View Assets"
          actionTo="/assets"
          isLoading={ops.isLoading && !assetSummary}
          segments={[
            { id: 'active', label: 'Running', count: assetSummary?.active_assets ?? 0, tone: 'success' },
            {
              id: 'maint',
              label: 'Maintenance',
              count: assetSummary?.under_maintenance_assets ?? 0,
              tone: 'warning',
            },
            { id: 'other', label: 'Inactive / Decomm.', count: otherAssetsCount, tone: 'muted' },
          ]}
        />
      )}

      {ops.canReadWorkOrders && (
        <ModuleDonutCard
          title="Work Orders"
          subtitle="Open pipeline & verification"
          icon={ClipboardList}
          total={woPipelineTotal}
          centerLabel="Total"
          actionLabel="View Work Orders"
          actionTo="/work-orders"
          isLoading={ops.isLoading && woPipelineTotal === 0}
          segments={[
            { id: 'open', label: 'Open / Assigned', count: wo.openAssigned, tone: 'accent' },
            { id: 'progress', label: 'In Progress', count: wo.inProgress, tone: 'primary' },
            { id: 'hold', label: 'On Hold', count: wo.onHold, tone: 'warning' },
            { id: 'verify', label: 'Needs Verification', count: wo.pendingVerification, tone: 'success' },
          ]}
        />
      )}

      {ops.canReadPm && (
        <ModuleDonutCard
          title="PM Schedules (7d)"
          subtitle="Due today, upcoming & overdue"
          icon={CalendarClock}
          total={pmBreakdown.total}
          centerLabel="Total"
          actionLabel="View PM Calendar"
          actionTo="/pm/assignments"
          isLoading={ops.isLoading && !pmToday}
          emptyText="No PM schedules due in the next 7 days."
          segments={[
            { id: 'due-today', label: 'Due Today', count: pmBreakdown.dueToday, tone: 'warning' },
            { id: 'upcoming', label: 'Upcoming (7d)', count: pmBreakdown.upcoming, tone: 'primary' },
            { id: 'completed', label: 'Completed', count: pmBreakdown.completed, tone: 'success' },
            { id: 'overdue', label: 'Overdue', count: pmBreakdown.overdue, tone: 'destructive' },
          ]}
        />
      )}

      {includeInventory && ops.canReadInventory && (
        <ModuleDonutCard
          title="Inventory Stock"
          subtitle="Stock thresholds & shortages"
          icon={Package}
          total={inv?.total_materials ?? 0}
          centerLabel="Total"
          actionLabel="View Inventory"
          actionTo="/inventory"
          isLoading={ops.isLoading && !inv}
          emptyText="No materials tracked in inventory."
          segments={[
            { id: 'healthy', label: 'Healthy Stock', count: inv?.healthy_materials ?? 0, tone: 'success' },
            { id: 'low', label: 'Low Stock', count: inv?.low_stock_materials ?? 0, tone: 'warning' },
            { id: 'out', label: 'Out of Stock', count: inv?.out_of_stock_materials ?? 0, tone: 'destructive' },
          ]}
        />
      )}
    </div>
  );
}


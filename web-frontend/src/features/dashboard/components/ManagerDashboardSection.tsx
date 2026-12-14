import {
  AlertTriangle,
  CalendarClock,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  Package,
  Wrench,
} from 'lucide-react';

import { useOperationsDashboardData } from '../hooks/useDashboardData';
import type { OverviewCardGroup } from './GroupedOverviewSection';
import { GroupedOverviewSection } from './GroupedOverviewSection';
import { OperationalBreakdownPanel } from './OperationalBreakdownPanel';
import { ModuleDonutRow, OperationsHighlightRow } from './OperationsVisualSections';

export function ManagerDashboardSection() {
  const ops = useOperationsDashboardData({
    includeAssets: true,
    includeInventory: true,
    includePm: true,
  });

  const wo = ops.workOrders;
  const assetSummary = ops.assetSummary;
  const invSummary = ops.inventorySummary;
  const stockAlerts =
    (invSummary?.out_of_stock_materials ?? 0) + (invSummary?.low_stock_materials ?? 0);

  const groups: OverviewCardGroup[] = [
    {
      id: 'work-pm',
      label: 'Work Orders & Preventive Maintenance',
      shortLabel: 'Work & PM',
      cards: [
        {
          id: 'active-wo',
          title: 'Active Work Orders',
          value: wo.activeTotal,
          categoryLabel: 'WORK ORDER',
          icon: ClipboardList,
          to: '/work-orders',
          tone: 'primary',
          isLoading: ops.isLoading,
          visible: ops.canReadWorkOrders,
        },
        {
          id: 'overdue-wo',
          title: 'Overdue Work Orders',
          value: wo.overdue,
          categoryLabel: 'WORK ORDER',
          icon: AlertTriangle,
          to: '/work-orders',
          tone: wo.overdue > 0 ? 'destructive' : 'success',
          isLoading: ops.isLoading,
          visible: ops.canReadWorkOrders,
        },
        {
          id: 'pending-verify',
          title: 'Needs Verification',
          value: wo.pendingVerification,
          categoryLabel: 'WORK ORDER',
          icon: ClipboardCheck,
          to: '/work-orders?status=COMPLETED',
          tone: 'success',
          isLoading: ops.isLoading,
          visible: ops.canReadWorkOrders,
        },
        {
          id: 'pm-plans',
          title: 'Active PM Plans',
          value: ops.pmActiveBatchesCount,
          categoryLabel: 'PREVENTIVE',
          icon: CalendarClock,
          to: '/pm/assignments',
          tone: 'info',
          isLoading: ops.isLoading,
          visible: ops.canReadPm,
        },
        {
          id: 'pm-today',
          title: 'PM Due Today',
          value: ops.pmToday?.total_checkpoint_count ?? 0,
          categoryLabel: 'PREVENTIVE',
          icon: CalendarClock,
          to: '/pm/assignments',
          tone: 'info',
          isLoading: ops.isLoading && !ops.pmToday,
          visible: ops.canReadPm,
        },
      ],
    },
    {
      id: 'assets-inventory',
      label: 'Assets, Checklists & Inventory',
      shortLabel: 'Assets & Inventory',
      cards: [
        {
          id: 'total-assets',
          title: 'Total Assets',
          value: assetSummary?.total_assets ?? 0,
          categoryLabel: 'ASSET',
          icon: Wrench,
          to: '/assets',
          tone: 'info',
          isLoading: ops.isLoading && !assetSummary,
          visible: ops.canReadAssets,
        },
        {
          id: 'maint-assets',
          title: 'Under Maintenance',
          value: assetSummary?.under_maintenance_assets ?? 0,
          categoryLabel: 'ASSET',
          icon: Wrench,
          to: '/assets?status=UNDER_MAINTENANCE',
          tone: 'warning',
          isLoading: ops.isLoading && !assetSummary,
          visible: ops.canReadAssets,
        },
        {
          id: 'checklists',
          title: 'Checklists',
          value: ops.checklistsTotal,
          categoryLabel: 'CHECKLIST',
          icon: CheckSquare,
          to: '/pm/checklists',
          tone: 'primary',
          isLoading: ops.isLoading,
          visible: ops.canReadChecklists,
        },
        {
          id: 'materials',
          title: 'Materials',
          value: invSummary?.total_materials ?? 0,
          categoryLabel: 'INVENTORY',
          icon: Package,
          to: '/inventory',
          tone: 'neutral',
          isLoading: ops.isLoading && !invSummary,
          visible: ops.canReadInventory,
        },
        {
          id: 'stock-alerts',
          title: 'Stock Alerts',
          value: stockAlerts,
          categoryLabel: 'INVENTORY',
          icon: AlertTriangle,
          to: '/inventory',
          tone: stockAlerts > 0 ? 'destructive' : 'success',
          isLoading: ops.isLoading && !invSummary,
          visible: ops.canReadInventory,
        },
      ],
    },
  ];

  return (
    <section aria-label="Manager Operations Overview" className="space-y-6">
      <OperationsHighlightRow ops={ops} variant="manager" />

      <GroupedOverviewSection title="Operations & Maintenance Overview" groups={groups} />

      <ModuleDonutRow ops={ops} includeAssets includeInventory />

      {(ops.canReadWorkOrders || ops.canReadAssets) && <OperationalBreakdownPanel ops={ops} />}
    </section>
  );
}

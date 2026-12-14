import { CheckSquare } from 'lucide-react';

import { useOperationsDashboardData } from '../hooks/useDashboardData';
import {
  buildAssetInventoryCoreCards,
  buildWorkPmOverviewCards,
} from '../utils/overviewCardPresets';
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

  const workPmCards = buildWorkPmOverviewCards(ops, {
    defaultChecklistVisible: false,
    defaultPmTodayVisible: true,
  }).filter((card) => card.id !== 'checklists');

  const assetSupplyCore = buildAssetInventoryCoreCards(ops, {
    includeStockAlertsDefault: true,
  });

  const groups: OverviewCardGroup[] = [
    {
      id: 'work-pm',
      label: 'Work Orders & Preventive Maintenance',
      shortLabel: 'Work & PM',
      cards: workPmCards,
    },
    {
      id: 'assets-inventory',
      label: 'Assets, Checklists & Inventory',
      shortLabel: 'Assets & Inventory',
      cards: [
        ...assetSupplyCore.slice(0, 2),
        {
          id: 'checklists',
          title: 'Checklists',
          description: 'Configured inspection and maintenance templates',
          value: ops.checklistsTotal,
          categoryLabel: 'CHECKLIST',
          icon: CheckSquare,
          to: '/pm/checklists',
          tone: 'primary',
          isLoading: ops.isLoading,
          visible: ops.canReadChecklists,
          defaultVisible: true,
        },
        ...assetSupplyCore.slice(2),
      ],
    },
  ];

  return (
    <section aria-label="Manager Operations Overview" className="space-y-6">
      <OperationsHighlightRow ops={ops} variant="manager" />

      <GroupedOverviewSection
        title="Operations & Maintenance Overview"
        groups={groups}
        storageKey="manager-overview"
      />

      <ModuleDonutRow ops={ops} includeAssets includeInventory />

      {(ops.canReadWorkOrders || ops.canReadAssets) && <OperationalBreakdownPanel ops={ops} />}
    </section>
  );
}

import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  FileText,
  KeyRound,
  MapPin,
  Package,
  UserPlus,
  Users,
  Wrench,
} from 'lucide-react';

import { useAdminGovernanceData, useOperationsDashboardData } from '../hooks/useDashboardData';
import type { OverviewCardGroup } from './GroupedOverviewSection';
import { GroupedOverviewSection } from './GroupedOverviewSection';
import { OperationalBreakdownPanel } from './OperationalBreakdownPanel';
import { ModuleDonutRow, OperationsHighlightRow } from './OperationsVisualSections';

export function AdminDashboardSection() {
  const ops = useOperationsDashboardData({
    includeAssets: true,
    includeInventory: true,
    includePm: true,
  });
  const org = useAdminGovernanceData(true);

  const wo = ops.workOrders;
  const assetSummary = ops.assetSummary;
  const invSummary = ops.inventorySummary;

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
      ],
    },
    {
      id: 'assets-resources',
      label: 'Assets, Inventory & Resources',
      shortLabel: 'Assets & Supply',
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
          id: 'materials',
          title: 'Materials',
          value: invSummary?.total_materials ?? 0,
          categoryLabel: 'INVENTORY',
          icon: Package,
          to: '/inventory',
          tone: 'warning',
          isLoading: ops.isLoading && !invSummary,
          visible: ops.canReadInventory,
        },
        {
          id: 'vendors',
          title: 'Vendors',
          value: org.vendorsCount,
          categoryLabel: 'VENDOR',
          icon: Building2,
          to: '/vendors',
          tone: 'primary',
          isLoading: org.isLoading,
          visible: org.canReadVendors,
        },
        {
          id: 'documents',
          title: 'Documents',
          value: org.documentsSummary?.total_documents ?? 0,
          categoryLabel: 'DOCUMENT',
          icon: FileText,
          to: '/documents',
          tone: 'info',
          isLoading: org.isLoading,
          visible: org.canReadDocuments,
        },
      ],
    },
    {
      id: 'org-access',
      label: 'Organization & Access',
      shortLabel: 'Organization',
      cards: [
        {
          id: 'users',
          title: 'User Accounts',
          value: org.usersTotal,
          categoryLabel: 'ORGANIZATION',
          icon: Users,
          to: '/users',
          tone: 'primary',
          isLoading: org.isLoading,
          visible: org.canReadUsers,
        },
        {
          id: 'pending-invites',
          title: 'Pending Invites',
          value: org.pendingInvitesCount,
          categoryLabel: 'ONBOARDING',
          icon: UserPlus,
          to: '/users?tab=invitations',
          tone: 'warning',
          isLoading: org.isLoading,
          visible: org.canInviteUsers,
        },
        {
          id: 'teams',
          title: 'Teams',
          value: org.teamsCount,
          categoryLabel: 'ORGANIZATION',
          icon: Users,
          to: '/teams',
          tone: 'info',
          isLoading: org.isLoading,
          visible: org.canReadTeams,
        },
        {
          id: 'locations',
          title: 'Locations',
          value: org.locationsTotal,
          categoryLabel: 'LOCATION',
          icon: MapPin,
          to: '/locations',
          tone: 'success',
          isLoading: org.isLoading,
          visible: org.canReadLocations,
        },
        {
          id: 'roles',
          title: 'Roles',
          value: org.rolesCount,
          categoryLabel: 'ACCESS CONTROL',
          icon: KeyRound,
          to: '/settings/roles',
          tone: 'neutral',
          isLoading: org.isLoading,
          visible: org.canReadRoles,
        },
      ],
    },
  ];

  return (
    <section aria-label="Admin Operations Overview" className="space-y-6">
      <OperationsHighlightRow ops={ops} org={org} variant="admin" />

      <GroupedOverviewSection title="Maintenance & System Overview" groups={groups} />

      <ModuleDonutRow ops={ops} includeAssets includeInventory />

      {(ops.canReadWorkOrders || ops.canReadAssets) && <OperationalBreakdownPanel ops={ops} />}
    </section>
  );
}

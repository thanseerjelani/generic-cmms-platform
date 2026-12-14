import {
  Building2,
  Clock,
  FileText,
  KeyRound,
  Layers,
  MapPin,
  UserPlus,
  Users,
} from 'lucide-react';

import { useAdminGovernanceData, useOperationsDashboardData } from '../hooks/useDashboardData';
import {
  buildAssetInventoryCoreCards,
  buildWorkPmOverviewCards,
} from '../utils/overviewCardPresets';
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

  const assetSupplyCore = buildAssetInventoryCoreCards(ops);
  const defaultAssetIds = new Set(['total-assets', 'maint-assets', 'materials']);
  const primaryAssetCards = assetSupplyCore.filter((c) => defaultAssetIds.has(c.id));
  const extraAssetCards = assetSupplyCore.filter((c) => !defaultAssetIds.has(c.id));

  const groups: OverviewCardGroup[] = [
    {
      id: 'work-pm',
      label: 'Work Orders & Preventive Maintenance',
      shortLabel: 'Work & PM',
      cards: buildWorkPmOverviewCards(ops, {
        defaultChecklistVisible: true,
        defaultPmTodayVisible: false,
      }),
    },
    {
      id: 'assets-resources',
      label: 'Assets, Inventory & Resources',
      shortLabel: 'Assets & Supply',
      cards: [
        ...primaryAssetCards,
        {
          id: 'vendors',
          title: 'Vendors',
          description: 'Registered external service and spare-part vendors',
          value: org.vendorsCount,
          categoryLabel: 'VENDOR',
          icon: Building2,
          to: '/vendors',
          tone: 'primary',
          isLoading: org.isLoading,
          visible: org.canReadVendors,
          defaultVisible: true,
        },
        {
          id: 'documents',
          title: 'Documents',
          description: 'Uploaded manuals, SOPs, and maintenance records',
          value: org.documentsSummary?.total_documents ?? 0,
          categoryLabel: 'DOCUMENT',
          icon: FileText,
          to: '/documents',
          tone: 'info',
          isLoading: org.isLoading,
          visible: org.canReadDocuments,
          defaultVisible: true,
        },
        ...extraAssetCards,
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
          description: 'Active and invited personnel accounts',
          value: org.usersTotal,
          categoryLabel: 'ORGANIZATION',
          icon: Users,
          to: '/users',
          tone: 'primary',
          isLoading: org.isLoading,
          visible: org.canReadUsers,
          defaultVisible: true,
        },
        {
          id: 'pending-invites',
          title: 'Pending Invites',
          description: 'User invitations awaiting account activation',
          value: org.pendingInvitesCount,
          categoryLabel: 'ONBOARDING',
          icon: UserPlus,
          to: '/users?tab=invitations',
          tone: 'warning',
          isLoading: org.isLoading,
          visible: org.canInviteUsers,
          defaultVisible: true,
        },
        {
          id: 'teams',
          title: 'Teams',
          description: 'Configured maintenance and field teams',
          value: org.teamsCount,
          categoryLabel: 'ORGANIZATION',
          icon: Users,
          to: '/teams',
          tone: 'info',
          isLoading: org.isLoading,
          visible: org.canReadTeams,
          defaultVisible: true,
        },
        {
          id: 'locations',
          title: 'Locations',
          description: 'Sites, buildings, floors, and zones in hierarchy',
          value: org.locationsTotal,
          categoryLabel: 'LOCATION',
          icon: MapPin,
          to: '/locations',
          tone: 'success',
          isLoading: org.isLoading,
          visible: org.canReadLocations,
          defaultVisible: true,
        },
        {
          id: 'roles',
          title: 'Roles',
          description: 'Configured role-based access profiles',
          value: org.rolesCount,
          categoryLabel: 'ACCESS CONTROL',
          icon: KeyRound,
          to: '/settings/roles',
          tone: 'neutral',
          isLoading: org.isLoading,
          visible: org.canReadRoles,
          defaultVisible: true,
        },
        {
          id: 'shifts',
          title: 'Shifts',
          description: 'Defined operational shift schedules',
          value: org.shiftsCount,
          categoryLabel: 'ORGANIZATION',
          icon: Clock,
          to: '/shifts',
          tone: 'info',
          isLoading: org.isLoading,
          visible: org.canReadShifts,
          defaultVisible: false,
        },
        {
          id: 'location-types',
          title: 'Location Types',
          description: 'Hierarchy structural levels configured for locations',
          value: org.locationTypesCount,
          categoryLabel: 'LOCATION',
          icon: Layers,
          to: '/locations',
          tone: 'neutral',
          isLoading: org.isLoading,
          visible: org.canReadLocations,
          defaultVisible: false,
        },
      ],
    },
  ];

  return (
    <section aria-label="Admin Operations Overview" className="space-y-6">
      <OperationsHighlightRow ops={ops} org={org} variant="admin" />

      <GroupedOverviewSection
        title="Maintenance & System Overview"
        groups={groups}
        storageKey="admin-overview"
      />

      <ModuleDonutRow ops={ops} includeAssets includeInventory />

      {(ops.canReadWorkOrders || ops.canReadAssets) && <OperationalBreakdownPanel ops={ops} />}
    </section>
  );
}

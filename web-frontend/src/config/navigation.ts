import type { ComponentType } from 'react';
import {
  Activity,
  Barcode,
  Boxes,
  Calendar,
  CalendarDays,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  Cpu,
  FileText,
  Gauge,
  Layers,
  MapPin,
  Package,
  Settings,
  ShieldCheck,
  User,
  Users,
  Wrench,
  Zap,
} from 'lucide-react';

export type NavigationItemStatus = 'active' | 'planned';

export interface NavigationItem {
  id: string;
  title: string;
  icon: ComponentType<{ className?: string }>;
  group: string;
  path?: string;
  requiredPermissions?: string[];
  permissionMatch?: 'any' | 'all';
  status: NavigationItemStatus;
  badge?: string;
  roles?: string[]; // Which role profile(s) should see this entry
  exact?: boolean;
  /** Nested submenu items rendered under a collapsible parent */
  children?: NavigationItem[];
}

export interface NavigationGroup {
  group: string;
  items: NavigationItem[];
}

export interface NavigationConfig {
  showPlannedModules?: boolean;
}

/**
 * Authoritative Centralized Navigation Registry.
 *
 * Implements simplified Settings architecture and V1.3 Approved Milestone Sequence:
 * - M9: Locations & Sites
 * - M10: Assets & Asset QR
 * - M11: Checklists, Inspections & Procedures Library
 * - M12: Work Requests & Maintenance Requests
 * - M13: Core Work Order Engine & Assigned Work Orders
 * - M14: Operator Mobile App
 * - M15: Inventory (Parts Inventory & Availability)
 * - M16: PM Schedule Management & Maintenance Calendars
 *
 * Active entries are strictly permission-guarded by backend effective permissions.
 * Planned entries are rendered as disabled placeholders when showPlannedModules is true,
 * and omitted when showPlannedModules is false.
 */
export const NAVIGATION_REGISTRY: NavigationItem[] = [
  // ── 1. GLOBAL / DASHBOARD (ALL ROLES) ───────────────────────────────────────
  {
    id: 'dashboard-overview',
    title: 'Overview',
    icon: Layers,
    group: 'DASHBOARD',
    path: '/',
    exact: true,
    status: 'active',
  },

  // ── 2. PEOPLE & ACCESS (ADMIN) ──────────────────────────────────────────────
  {
    id: 'admin-team',
    title: 'Team',
    icon: Users,
    group: 'PEOPLE & ACCESS',
    status: 'active',
    roles: ['ADMIN'],
    children: [
      {
        id: 'admin-users-invitations',
        title: 'Users',
        icon: User,
        group: 'PEOPLE & ACCESS',
        path: '/users',
        requiredPermissions: ['users.read', 'users.invite'],
        permissionMatch: 'any',
        status: 'active',
        roles: ['ADMIN'],
      },
      {
        id: 'admin-teams-members',
        title: 'Teams & Members',
        icon: Users,
        group: 'PEOPLE & ACCESS',
        path: '/teams',
        requiredPermissions: ['teams.read'],
        status: 'active',
        roles: ['ADMIN'],
      },
    ],
  },
  {
    id: 'admin-departments-shifts',
    title: 'Departments & Shifts',
    icon: Boxes,
    group: 'PEOPLE & ACCESS',
    path: '/departments',
    requiredPermissions: ['departments.read', 'shifts.read'],
    permissionMatch: 'any',
    status: 'active',
    roles: ['ADMIN'],
  },

  // ── 3. RESOURCES (MANAGER) ──────────────────────────────────────────────────
  {
    id: 'manager-team',
    title: 'Team',
    icon: Users,
    group: 'RESOURCES',
    status: 'active',
    roles: ['MANAGER'],
    children: [
      {
        id: 'manager-teams-members',
        title: 'Teams & Members',
        icon: Users,
        group: 'RESOURCES',
        path: '/teams',
        requiredPermissions: ['teams.read'],
        status: 'active',
        roles: ['MANAGER'],
      },
    ],
  },
  {
    id: 'manager-departments-shifts',
    title: 'Departments & Shifts',
    icon: Boxes,
    group: 'RESOURCES',
    path: '/departments',
    requiredPermissions: ['departments.read', 'shifts.read'],
    permissionMatch: 'any',
    status: 'active',
    roles: ['MANAGER'],
  },
  // M9: Locations & Sites
  {
    id: 'resources-locations-sites',
    title: 'Locations & Sites',
    icon: MapPin,
    group: 'RESOURCES',
    path: '/locations',
    requiredPermissions: ['locations.read'],
    status: 'active',
    roles: ['ADMIN', 'MANAGER'],
  },
  // M10: Assets / Asset Master
  {
    id: 'resources-asset-master',
    title: 'Assets / Asset Master',
    icon: Wrench,
    group: 'RESOURCES',
    path: '/assets',
    requiredPermissions: ['assets.read'],
    status: 'active',
  },
  // Documents
  {
    id: 'resources-documents',
    title: 'Documents',
    icon: FileText,
    group: 'RESOURCES',
    path: '/documents',
    requiredPermissions: ['documents.read'],
    status: 'active',
    roles: ['ADMIN', 'MANAGER'],
  },
  // M15: Parts Inventory (Active — permission-driven for ADMIN, MANAGER, and custom roles)
  {
    id: 'resources-parts-inventory',
    title: 'Parts Inventory',
    icon: Package,
    group: 'RESOURCES',
    path: '/inventory',
    requiredPermissions: ['inventory.materials.view', 'inventory.stock.view'],
    permissionMatch: 'any',
    status: 'active',
  },

  // ── 4. TEAM (SUPERVISOR & OPERATOR) ─────────────────────────────────────────
  {
    id: 'supervisor-teams-members',
    title: 'Teams & Members',
    icon: Users,
    group: 'TEAM',
    path: '/teams',
    requiredPermissions: ['teams.read'],
    status: 'active',
    roles: ['SUPERVISOR'],
  },
  {
    id: 'operator-team-directory',
    title: 'Team Directory',
    icon: Users,
    group: 'TEAM',
    path: '/teams',
    requiredPermissions: ['teams.read'],
    status: 'active',
    roles: ['TECHNICIAN'],
  },

  // ── 5. SETTINGS ────────────────────────────────────────────────────────────
  {
    id: 'settings-roles-permissions',
    title: 'Roles & Permissions',
    icon: ShieldCheck,
    group: 'SETTINGS',
    path: '/settings/roles',
    requiredPermissions: ['rbac.roles.manage'],
    status: 'active',
  },
  {
    id: 'settings-location-types',
    title: 'Location Types & Hierarchy',
    icon: Layers,
    group: 'SETTINGS',
    path: '/settings/location-types',
    requiredPermissions: ['location_types.manage'],
    status: 'active',
  },
  {
    id: 'settings',
    title: 'Settings',
    icon: Settings,
    group: 'SETTINGS',
    path: '/settings',
    exact: true,
    status: 'active',
  },

  // ── 6. PLANNED ROADMAP MODULES (V1.3 MILESTONE ALIGNMENT) ───────────────────
  // M11: Procedures & Checklists
  {
    id: 'planned-checklists-inspections',
    title: 'Checklists & Inspections',
    icon: CheckSquare,
    group: 'COMING SOON',
    status: 'planned',
    badge: 'M11',
    roles: ['MANAGER', 'SUPERVISOR', 'TECHNICIAN'],
  },
  {
    id: 'planned-procedures-library',
    title: 'Procedures Library',
    icon: FileText,
    group: 'COMING SOON',
    status: 'planned',
    badge: 'M11',
    roles: ['MANAGER', 'SUPERVISOR'],
  },

  // M12: Work Requests
  {
    id: 'planned-maintenance-requests',
    title: 'Maintenance Requests',
    icon: Activity,
    group: 'COMING SOON',
    status: 'planned',
    badge: 'M12',
    roles: ['MANAGER', 'SUPERVISOR', 'TECHNICIAN'],
  },

  // M13: Core Work Order Engine
  {
    id: 'planned-work-orders',
    title: 'Work Orders',
    icon: ClipboardList,
    group: 'COMING SOON',
    status: 'planned',
    badge: 'M13',
    roles: ['MANAGER', 'SUPERVISOR', 'TECHNICIAN'],
  },
  {
    id: 'planned-work-reviews',
    title: 'Reviews / Approvals',
    icon: ClipboardCheck,
    group: 'COMING SOON',
    status: 'planned',
    badge: 'M13',
    roles: ['SUPERVISOR'],
  },

  // M14: Mobile & Field QR Scanning
  {
    id: 'planned-asset-barcode',
    title: 'Asset QR / Barcode',
    icon: Barcode,
    group: 'COMING SOON',
    status: 'planned',
    badge: 'M14',
    roles: ['MANAGER', 'SUPERVISOR', 'TECHNICIAN'],
  },

  // M16: PM Schedule Management
  {
    id: 'planned-calendar',
    title: 'Maintenance Calendar',
    icon: Calendar,
    group: 'COMING SOON',
    status: 'planned',
    badge: 'M16',
    roles: ['MANAGER', 'SUPERVISOR', 'TECHNICIAN'],
  },
  {
    id: 'planned-preventive-maintenance',
    title: 'Preventive Maintenance',
    icon: CalendarDays,
    group: 'COMING SOON',
    status: 'planned',
    badge: 'M16',
    roles: ['MANAGER'],
  },

  // Optimization & Telemetry
  {
    id: 'planned-reporting',
    title: 'Reporting & Analytics',
    icon: Gauge,
    group: 'COMING SOON',
    status: 'planned',
    badge: 'Planned',
    roles: ['MANAGER'],
  },
  {
    id: 'planned-automations',
    title: 'Automations',
    icon: Zap,
    group: 'COMING SOON',
    status: 'planned',
    badge: 'Planned',
    roles: ['MANAGER'],
  },
  {
    id: 'planned-meters',
    title: 'Meters & Telemetry',
    icon: Cpu,
    group: 'COMING SOON',
    status: 'planned',
    badge: 'Planned',
    roles: ['MANAGER'],
  },
];

/**
 * Filter and group navigation items based on user roles, effective permissions,
 * and optional planned navigation configuration.
 *
 * Rules:
 * 1. Active items must satisfy backend effective permission requirements.
 * 2. Single Settings entry provides permission-aware tabs inside SettingsPage.
 * 3. Planned items are gathered into a separated 'COMING SOON' group when showPlannedModules is true.
 * 4. When showPlannedModules is false, planned items are excluded entirely from customer navigation.
 * 5. Multi-role users receive the union of permitted active items and role-relevant planned items.
 * 6. Empty groups with 0 visible items are omitted completely.
 */
function roleMatchesItem(item: NavigationItem, userRoles: string[]): boolean {
  return !item.roles || item.roles.length === 0 || item.roles.some((r) => userRoles.includes(r));
}

function isPermissionGranted(
  item: NavigationItem,
  hasPermission: (perm: string) => boolean,
): boolean {
  if (!item.requiredPermissions || item.requiredPermissions.length === 0) return true;
  return item.permissionMatch === 'all'
    ? item.requiredPermissions.every((p) => hasPermission(p))
    : item.requiredPermissions.some((p) => hasPermission(p));
}

function filterVisibleItem(
  item: NavigationItem,
  userRoles: string[],
  hasPermission: (perm: string) => boolean,
  showPlanned: boolean,
): NavigationItem | null {
  if (!roleMatchesItem(item, userRoles)) return null;

  if (item.status === 'planned') {
    return showPlanned ? item : null;
  }

  if (item.status !== 'active') return null;

  if (item.children && item.children.length > 0) {
    const visibleChildren = item.children
      .map((child) => filterVisibleItem(child, userRoles, hasPermission, showPlanned))
      .filter((child): child is NavigationItem => child !== null);

    if (visibleChildren.length === 0) return null;

    return { ...item, children: visibleChildren };
  }

  if (!isPermissionGranted(item, hasPermission)) return null;
  return item;
}

export function getVisibleNavigation(
  userRoles: string[] = [],
  hasPermission: (perm: string) => boolean,
  config: NavigationConfig = { showPlannedModules: true },
): NavigationGroup[] {
  const showPlanned = config.showPlannedModules ?? true;
  const visibleItems: NavigationItem[] = [];
  const seenIds = new Set<string>();

  for (const item of NAVIGATION_REGISTRY) {
    if (seenIds.has(item.id)) continue;

    const visible = filterVisibleItem(item, userRoles, hasPermission, showPlanned);
    if (!visible) continue;

    visibleItems.push(visible);
    seenIds.add(item.id);
  }

  // Canonical Taxonomy Group Order
  const groupOrder: string[] = [
    'DASHBOARD',
    'PEOPLE & ACCESS',
    'RESOURCES',
    'TEAM',
    'SETTINGS',
    'COMING SOON',
  ];

  const groupedMap = new Map<string, NavigationItem[]>();

  for (const item of visibleItems) {
    if (!groupedMap.has(item.group)) {
      groupedMap.set(item.group, []);
    }
    groupedMap.get(item.group)!.push(item);
  }

  const result: NavigationGroup[] = [];

  for (const groupName of groupOrder) {
    const items = groupedMap.get(groupName);
    if (items && items.length > 0) {
      result.push({ group: groupName, items });
    }
  }

  // Any custom groups not in explicit list
  for (const [groupName, items] of groupedMap.entries()) {
    if (!groupOrder.includes(groupName) && items.length > 0) {
      result.push({ group: groupName, items });
    }
  }

  return result;
}

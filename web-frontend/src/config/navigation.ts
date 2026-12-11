import type { ComponentType } from 'react';
import {
  Activity,
  Barcode,
  Building2,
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
  QrCode,
  ShieldCheck,
  Sliders,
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
  // ── 1. DASHBOARD (ALL ROLES) ────────────────────────────────────────────────
  {
    id: 'dashboard-overview',
    title: 'Dashboard',
    icon: Layers,
    group: 'DASHBOARD',
    path: '/',
    exact: true,
    status: 'active',
  },

  // ── 2. ASSETS ───────────────────────────────────────────────────────────────
  {
    id: 'assets-root',
    title: 'Assets',
    icon: Wrench,
    group: 'ASSETS',
    status: 'active',
    children: [
      {
        id: 'resources-asset-master',
        title: 'Assets Master',
        icon: Wrench,
        group: 'ASSETS',
        path: '/assets',
        exact: true,
        requiredPermissions: ['assets.read'],
        status: 'active',
      },
      {
        id: 'resources-asset-qr',
        title: 'Assets QR',
        icon: QrCode,
        group: 'ASSETS',
        path: '/assets/qr',
        requiredPermissions: ['assets.read'],
        status: 'active',
      },
    ],
  },

  // ── 2B. PREVENTIVE MAINTENANCE (PHASE 6A STAGE A: CHECKLIST) ───────────────
  {
    id: 'pm-root',
    title: 'Preventive Maintenance',
    icon: CalendarDays,
    group: 'PREVENTIVE MAINTENANCE',
    status: 'active',
    children: [
      {
        id: 'pm-checklist-library',
        title: 'Checklist',
        icon: CheckSquare,
        group: 'PREVENTIVE MAINTENANCE',
        path: '/pm/checklists',
        requiredPermissions: ['checklists.templates.view'],
        status: 'active',
      },
      {
        id: 'pm-assignments',
        title: 'PM Assignments',
        icon: CalendarDays,
        group: 'PREVENTIVE MAINTENANCE',
        path: '/pm/assignments',
        requiredPermissions: ['pm.assignments.view', 'pm.occurrences.view'],
        permissionMatch: 'any',
        status: 'active',
      },
      {
        id: 'pm-submissions',
        title: 'Submission History',
        icon: ClipboardCheck,
        group: 'PREVENTIVE MAINTENANCE',
        path: '/pm/submissions',
        requiredPermissions: ['work_orders.read'],
        status: 'active',
      },
    ],
  },

  // ── 2B. WORK ORDERS ────────────────────────────────────────────────────────
  {
    id: 'work-orders',
    title: 'Work Orders',
    icon: ClipboardList,
    group: 'CORE OPERATIONS',
    status: 'active',
    children: [
      {
        id: 'work-orders-register',
        title: 'All Work Orders',
        icon: ClipboardList,
        group: 'CORE OPERATIONS',
        path: '/work-orders',
        requiredPermissions: ['work_orders.read'],
        status: 'active',
      },
    ],
  },

  // ── 3. TEAMS ────────────────────────────────────────────────────────────────
  {
    id: 'teams-root',
    title: 'Teams',
    icon: Users,
    group: 'TEAMS',
    status: 'active',
    children: [
      {
        id: 'admin-users-invitations',
        title: 'Users',
        icon: User,
        group: 'TEAMS',
        path: '/users',
        requiredPermissions: ['users.read', 'users.invite'],
        permissionMatch: 'any',
        status: 'active',
        roles: ['ADMIN'],
      },
      {
        id: 'teams-members',
        title: 'Teams & Members',
        icon: Users,
        group: 'TEAMS',
        path: '/teams',
        requiredPermissions: ['teams.read'],
        status: 'active',
      },
    ],
  },

  // ── 4. DOCUMENT (MAIN MENU) ─────────────────────────────────────────────────
  {
    id: 'resources-documents',
    title: 'Document',
    icon: FileText,
    group: 'DOCUMENT',
    path: '/documents',
    requiredPermissions: ['documents.read'],
    status: 'active',
    roles: ['ADMIN', 'MANAGER'],
  },

  // ── 5. CONFIGURATION ────────────────────────────────────────────────────────
  {
    id: 'configuration-root',
    title: 'Configuration',
    icon: Sliders,
    group: 'CONFIGURATION',
    status: 'active',
    children: [
      {
        id: 'settings-roles-permissions',
        title: 'Roles & Permissions',
        icon: ShieldCheck,
        group: 'CONFIGURATION',
        path: '/settings/roles',
        requiredPermissions: ['rbac.roles.manage'],
        status: 'active',
      },
      {
        id: 'resources-locations-sites',
        title: 'Location',
        icon: MapPin,
        group: 'CONFIGURATION',
        path: '/locations',
        requiredPermissions: ['locations.read'],
        status: 'active',
        roles: ['ADMIN', 'MANAGER'],
      },
      {
        id: 'resources-parts-inventory',
        title: 'Inventory',
        icon: Package,
        group: 'CONFIGURATION',
        path: '/inventory',
        requiredPermissions: ['inventory.materials.view', 'inventory.stock.view'],
        permissionMatch: 'any',
        status: 'active',
      },
      {
        id: 'configuration-vendors',
        title: 'Vendors',
        icon: Building2,
        group: 'CONFIGURATION',
        path: '/vendors',
        requiredPermissions: ['vendors.read', 'vendors.create'],
        permissionMatch: 'any',
        status: 'active',
      },
    ],
  },

  // ── 6. PLANNED ROADMAP MODULES (V1.3 MILESTONE ALIGNMENT) ───────────────────
  // M11: Procedures Library (Checklists active under Preventive Maintenance)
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

  // M16: PM Schedule Management (Assignments & Submission History pending Stages B/C & Phase 6B)
  {
    id: 'planned-pm-assignments',
    title: 'PM Assignments',
    icon: Calendar,
    group: 'COMING SOON',
    status: 'planned',
    badge: '6A-B',
    roles: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'TECHNICIAN'],
  },
  {
    id: 'planned-pm-submission-history',
    title: 'Submission History',
    icon: ClipboardCheck,
    group: 'COMING SOON',
    status: 'planned',
    badge: '6B',
    roles: ['ADMIN', 'MANAGER', 'SUPERVISOR'],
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
  config: NavigationConfig = { showPlannedModules: false },
): NavigationGroup[] {
  const showPlanned = config.showPlannedModules ?? false;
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
    'ASSETS',
    'PREVENTIVE MAINTENANCE',
    'CORE OPERATIONS',
    'TEAMS',
    'DOCUMENT',
    'CONFIGURATION',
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

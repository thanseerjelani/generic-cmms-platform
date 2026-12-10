import { NAVIGATION_REGISTRY } from '@/config/navigation';
import { formatRoleName } from '@/lib/utils';

const FALLBACK_TITLES: Record<string, string> = {
  profile: 'My Profile',
  notifications: 'Notifications',
  'access-denied': 'Access Restricted',
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolve the navbar page title from the current pathname,
 * preferring the matching sidebar navigation item label.
 */
export function resolvePageTitle(pathname: string): string {
  const normalized = pathname.replace(/\/+$/, '') || '/';

  if (normalized === '/') {
    return 'Dashboard';
  }
  if (normalized === '/assets/new') {
    return 'Create Asset';
  }
  if (normalized === '/assets/import') {
    return 'Bulk Asset Upload';
  }
  if (/^\/assets\/[^/]+\/edit$/.test(normalized)) {
    return 'Edit Asset';
  }
  if (/^\/assets\/[^/]+$/.test(normalized)) {
    return 'Asset Details';
  }
  if (normalized === '/locations/3d' || /^\/locations\/[^/]+\/3d$/.test(normalized)) {
    return '3D Location Floor';
  }
  if (normalized === '/pm/checklists') {
    return 'Checklist Library';
  }
  if (normalized === '/pm/checklists/new') {
    return 'Create Checklist Template';
  }
  if (/^\/pm\/checklists\/[^/]+\/versions\/[^/]+\/edit$/.test(normalized)) {
    return 'Draft Checklist Builder';
  }
  if (/^\/pm\/checklists\/[^/]+\/versions\/[^/]+\/preview$/.test(normalized)) {
    return 'Checklist Preview';
  }
  if (/^\/pm\/checklists\/[^/]+\/compare$/.test(normalized)) {
    return 'Compare Checklist Versions';
  }
  if (/^\/pm\/checklists\/[^/]+$/.test(normalized)) {
    return 'Checklist Template';
  }
  if (normalized === '/pm/submissions' || normalized === '/work-orders/submissions') {
    return 'Submission History';
  }
  if (/^\/work-orders\/[^/]+\/execute$/.test(normalized)) {
    return 'Execute Work Order';
  }
  if (/^\/work-orders\/[^/]+$/.test(normalized)) {
    return 'Work Order Details';
  }
  if (normalized === '/locations/isometric' || /^\/locations\/[^/]+\/isometric$/.test(normalized)) {
    return 'Isometric Floor View';
  }

  const flattenNav = (items: typeof NAVIGATION_REGISTRY) => {
    const flat: typeof NAVIGATION_REGISTRY = [];
    for (const item of items) {
      if (item.children?.length) {
        flat.push(...flattenNav(item.children));
      }
      if (item.path) flat.push(item);
    }
    return flat;
  };

  const activeItems = flattenNav(NAVIGATION_REGISTRY)
    .filter((item) => item.status === 'active' && item.path)
    .sort((a, b) => (b.path?.length ?? 0) - (a.path?.length ?? 0));

  for (const item of activeItems) {
    const path = item.path!;
    if (item.exact) {
      if (normalized === path) {
        return item.title === 'Overview' ? 'Dashboard' : item.title;
      }
      continue;
    }

    if (normalized === path || normalized.startsWith(`${path}/`)) {
      return item.title;
    }
  }

  const segments = normalized.split('/').filter(Boolean);
  const leaf = segments[segments.length - 1] ?? '';

  if (FALLBACK_TITLES[leaf.toLowerCase()]) {
    return FALLBACK_TITLES[leaf.toLowerCase()];
  }

  if (UUID_REGEX.test(leaf)) {
    const parent = segments[segments.length - 2] ?? '';
    if (parent === 'roles') return 'Role Details';
    if (parent === 'users') return 'User Details';
    return 'Details';
  }

  return formatRoleName(leaf) || leaf.charAt(0).toUpperCase() + leaf.slice(1);
}

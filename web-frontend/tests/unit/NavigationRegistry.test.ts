import { describe, expect, it } from 'vitest';
import { getVisibleNavigation } from '@/config/navigation';

describe('Navigation Registry & Role Taxonomies', () => {
  it('renders ADMIN taxonomy with system governance and active locations resources', () => {
    const adminPermissions = [
      'organization.profile.read',
      'organization.settings.manage',
      'rbac.permissions.read',
      'users.read',
      'users.invite',
      'departments.read',
      'shifts.read',
      'locations.read',
    ];
    const hasPerm = (p: string) => adminPermissions.includes(p);

    const groups = getVisibleNavigation(['ADMIN'], hasPerm);
    const groupTitles = groups.map((g) => g.group);

    expect(groupTitles).toContain('DASHBOARD');
    expect(groupTitles).toContain('PEOPLE & ACCESS');
    expect(groupTitles).toContain('RESOURCES');
    expect(groupTitles).toContain('SETTINGS');

    // Single settings entry
    const settingsGroup = groups.find((g) => g.group === 'SETTINGS');
    expect(settingsGroup?.items).toHaveLength(1);
    expect(settingsGroup?.items[0].title).toBe('Settings');
    expect(settingsGroup?.items[0].path).toBe('/settings');

    // Locations & Sites is active under RESOURCES (M9 activation)
    const resGroup = groups.find((g) => g.group === 'RESOURCES');
    const locItem = resGroup?.items.find((i) => i.title === 'Locations & Sites');
    expect(locItem).toBeDefined();
    expect(locItem?.status).toBe('active');
    expect(locItem?.path).toBe('/locations');

    // M9 Locations & Sites is no longer in COMING SOON
    const comingSoon = groups.find((g) => g.group === 'COMING SOON');
    const plannedLoc = comingSoon?.items.find((i) => i.title === 'Locations & Sites');
    expect(plannedLoc).toBeUndefined();
  });

  it('renders MANAGER taxonomy with active resources and V1.3 milestone badges', () => {
    const managerPermissions = [
      'organization.profile.read',
      'teams.read',
      'departments.read',
      'shifts.read',
      'locations.read',
    ];
    const hasPerm = (p: string) => managerPermissions.includes(p);

    const groups = getVisibleNavigation(['MANAGER'], hasPerm);
    const groupTitles = groups.map((g) => g.group);

    expect(groupTitles).toContain('DASHBOARD');
    expect(groupTitles).toContain('RESOURCES');
    expect(groupTitles).toContain('SETTINGS');
    expect(groupTitles).toContain('COMING SOON');

    // Resources group contains Team submenu, Departments, and activated Locations & Sites
    const resGroup = groups.find((g) => g.group === 'RESOURCES');
    const teamParent = resGroup?.items.find((i) => i.title === 'Team' && i.status === 'active');
    expect(teamParent).toBeDefined();
    expect(teamParent?.children?.some((i) => i.title === 'Teams & Members')).toBe(true);
    expect(resGroup?.items.some((i) => i.title === 'Locations & Sites' && i.status === 'active')).toBe(true);

    // V1.3 Milestone Badges in Coming Soon
    const comingSoon = groups.find((g) => g.group === 'COMING SOON');
    const woItem = comingSoon?.items.find((i) => i.title === 'Work Orders');
    expect(woItem?.status).toBe('planned');
    expect(woItem?.badge).toBe('M13'); // V1.3 Core Work Order Engine

    const pmItem = comingSoon?.items.find((i) => i.title === 'Preventive Maintenance');
    expect(pmItem?.badge).toBe('M16'); // V1.3 PM Schedule Management

    // Parts Inventory is activated under RESOURCES (no longer in COMING SOON)
    const partsPlanned = comingSoon?.items.find((i) => i.title === 'Parts Inventory');
    expect(partsPlanned).toBeUndefined();

    // Locations & Sites is no longer in COMING SOON
    const locPlanned = comingSoon?.items.find((i) => i.title === 'Locations & Sites');
    expect(locPlanned).toBeUndefined();
  });

  it('renders SUPERVISOR taxonomy with team management and coming soon items', () => {
    const supervisorPermissions = ['teams.read', 'departments.read', 'shifts.read'];
    const hasPerm = (p: string) => supervisorPermissions.includes(p);

    const groups = getVisibleNavigation(['SUPERVISOR'], hasPerm);
    const groupTitles = groups.map((g) => g.group);

    expect(groupTitles).toContain('DASHBOARD');
    expect(groupTitles).toContain('TEAM');
    expect(groupTitles).toContain('SETTINGS');
    expect(groupTitles).toContain('COMING SOON');

    const comingSoon = groups.find((g) => g.group === 'COMING SOON');
    expect(comingSoon?.items.some((i) => i.title === 'Reviews / Approvals')).toBe(true);
  });

  it('renders TECHNICIAN taxonomy with team directory and planned workstation entries', () => {
    const operatorPermissions = ['teams.read'];
    const hasPerm = (p: string) => operatorPermissions.includes(p);

    const groups = getVisibleNavigation(['TECHNICIAN'], hasPerm);
    const groupTitles = groups.map((g) => g.group);

    expect(groupTitles).toContain('DASHBOARD');
    expect(groupTitles).toContain('TEAM');
    expect(groupTitles).toContain('SETTINGS');
    expect(groupTitles).toContain('COMING SOON');

    const comingSoon = groups.find((g) => g.group === 'COMING SOON');
    const wo = comingSoon?.items.find((i) => i.title === 'Work Orders');
    expect(wo?.badge).toBe('M13');
  });

  it('does not grant active built-in role navigation for deprecated OPERATOR_TECHNICIAN role code', () => {
    const hasPerm = (p: string) => ['teams.read'].includes(p);
    const groups = getVisibleNavigation(['OPERATOR_TECHNICIAN'], hasPerm);
    const comingSoon = groups.find((g) => g.group === 'COMING SOON');
    // Deprecated role code should not match any TECHNICIAN-scoped planned modules
    expect(comingSoon).toBeUndefined();
  });

  it('hides planned entries when showPlannedModules config flag is false', () => {
    const managerPermissions = ['teams.read', 'departments.read', 'shifts.read'];
    const hasPerm = (p: string) => managerPermissions.includes(p);

    // Turn off planned modules
    const groups = getVisibleNavigation(['MANAGER'], hasPerm, { showPlannedModules: false });
    const groupTitles = groups.map((g) => g.group);

    expect(groupTitles).toContain('DASHBOARD');
    expect(groupTitles).toContain('RESOURCES');
    expect(groupTitles).toContain('SETTINGS');
    expect(groupTitles).not.toContain('COMING SOON');

    // No planned items anywhere in the navigation
    const allItems = groups.flatMap((g) => g.items);
    expect(allItems.every((i) => i.status === 'active')).toBe(true);
  });

  it('hides active items when caller lacks required permissions', () => {
    const hasPerm = (p: string) => p === 'teams.read';

    const groups = getVisibleNavigation(['MANAGER'], hasPerm, { showPlannedModules: false });
    const resGroup = groups.find((g) => g.group === 'RESOURCES');

    const teamParent = resGroup?.items.find((i) => i.title === 'Team');
    expect(teamParent?.children?.some((i) => i.title === 'Teams & Members')).toBe(true);
    expect(resGroup?.items.some((i) => i.title === 'Departments & Shifts')).toBe(false);
  });

  it('renders the union of active navigation entries for multi-role users', () => {
    const multiRolePermissions = [
      'organization.profile.read',
      'organization.settings.manage',
      'teams.read',
      'departments.read',
      'users.read',
    ];
    const hasPerm = (p: string) => multiRolePermissions.includes(p);

    // User is both ADMIN and MANAGER
    const groups = getVisibleNavigation(['ADMIN', 'MANAGER'], hasPerm);
    const groupTitles = groups.map((g) => g.group);

    // Multi-role users
    expect(groupTitles).toContain('PEOPLE & ACCESS');
    expect(groupTitles).toContain('RESOURCES');
    expect(groupTitles).toContain('SETTINGS');
  });

  it('activates Assets / Asset Master under RESOURCES for callers with assets.read and removes it from COMING SOON', () => {
    const hasPerm = (p: string) => p === 'assets.read';

    const groups = getVisibleNavigation(['TECHNICIAN'], hasPerm);
    const resGroup = groups.find((g) => g.group === 'RESOURCES');
    const assetItem = resGroup?.items.find((i) => i.title === 'Assets / Asset Master');

    expect(assetItem).toBeDefined();
    expect(assetItem?.status).toBe('active');
    expect(assetItem?.path).toBe('/assets');

    const comingSoon = groups.find((g) => g.group === 'COMING SOON');
    expect(
      comingSoon?.items.find((i) => i.title === 'Assets / Asset Master'),
    ).toBeUndefined();

    // Without assets.read, Assets / Asset Master is hidden
    const deniedGroups = getVisibleNavigation(['MANAGER'], () => false);
    const deniedRes = deniedGroups.find((g) => g.group === 'RESOURCES');
    expect(
      deniedRes?.items.find((i) => i.title === 'Assets / Asset Master'),
    ).toBeUndefined();
  });

  it('activates Parts Inventory under RESOURCES for both ADMIN and MANAGER via explicit permissions', () => {
    const hasInventoryPerm = (p: string) =>
      ['inventory.materials.view', 'inventory.stock.view'].includes(p);

    for (const role of ['ADMIN', 'MANAGER']) {
      const groups = getVisibleNavigation([role], hasInventoryPerm);
      const resGroup = groups.find((g) => g.group === 'RESOURCES');
      const invItem = resGroup?.items.find((i) => i.title === 'Parts Inventory');

      expect(invItem).toBeDefined();
      expect(invItem?.status).toBe('active');
      expect(invItem?.path).toBe('/inventory');

      const comingSoon = groups.find((g) => g.group === 'COMING SOON');
      expect(comingSoon?.items.find((i) => i.title === 'Parts Inventory')).toBeUndefined();
    }

    // Without explicit Inventory permissions, Parts Inventory is hidden even for ADMIN/MANAGER
    for (const role of ['ADMIN', 'MANAGER', 'SUPERVISOR', 'TECHNICIAN']) {
      const deniedGroups = getVisibleNavigation([role], () => false);
      const deniedRes = deniedGroups.find((g) => g.group === 'RESOURCES');
      expect(deniedRes?.items.find((i) => i.title === 'Parts Inventory')).toBeUndefined();
    }

    // Manager restrictions on RBAC management remain preserved
    const managerGroups = getVisibleNavigation(['MANAGER'], hasInventoryPerm);
    const settingsGroup = managerGroups.find((g) => g.group === 'SETTINGS');
    expect(settingsGroup?.items.find((i) => i.title === 'Roles & Permissions')).toBeUndefined();
  });

  it('omits groups that contain zero visible items', () => {
    const groups = getVisibleNavigation([], () => false, { showPlannedModules: false });
    const groupTitles = groups.map((g) => g.group);

    expect(groupTitles).toEqual(['DASHBOARD', 'SETTINGS']);
    expect(groupTitles).not.toContain('PEOPLE & ACCESS');
    expect(groupTitles).not.toContain('RESOURCES');
    expect(groupTitles).not.toContain('COMING SOON');
  });
});

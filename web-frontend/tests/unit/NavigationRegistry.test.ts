import { describe, expect, it } from 'vitest';
import { getVisibleNavigation } from '@/config/navigation';

describe('Navigation Registry & Role Taxonomies', () => {
  it('renders ADMIN sidebar in exact order: Dashboard, Assets, Teams, Document, Configuration', () => {
    const adminPermissions = [
      'assets.read',
      'users.read',
      'users.invite',
      'teams.read',
      'rbac.roles.manage',
      'locations.read',
      'location_types.manage',
      'inventory.materials.view',
      'documents.read',
    ];
    const hasPerm = (p: string) => adminPermissions.includes(p);

    const groups = getVisibleNavigation(['ADMIN'], hasPerm, { showPlannedModules: false });
    expect(groups.map((g) => g.group)).toEqual([
      'DASHBOARD',
      'ASSETS',
      'TEAMS',
      'DOCUMENT',
      'CONFIGURATION',
    ]);

    const dashboard = groups[0].items[0];
    expect(dashboard.title).toBe('Dashboard');
    expect(dashboard.path).toBe('/');

    const assets = groups[1].items[0];
    expect(assets.title).toBe('Assets');
    expect(assets.children?.map((c) => c.title)).toEqual(['Assets Master', 'Assets QR']);
    expect(assets.children?.map((c) => c.path)).toEqual(['/assets', '/assets/qr']);

    const teams = groups[2].items[0];
    expect(teams.title).toBe('Teams');
    expect(teams.children?.map((c) => c.title)).toEqual(['Users', 'Teams & Members']);
    expect(teams.children?.map((c) => c.path)).toEqual(['/users', '/teams']);

    const doc = groups[3].items[0];
    expect(doc.title).toBe('Document');
    expect(doc.path).toBe('/documents');
    expect(doc.children).toBeUndefined();

    const configuration = groups[4].items[0];
    expect(configuration.title).toBe('Configuration');
    expect(configuration.children?.map((c) => c.title)).toEqual([
      'Roles & Permissions',
      'Location',
      'Inventory',
    ]);
    expect(configuration.children?.map((c) => c.path)).toEqual([
      '/settings/roles',
      '/locations',
      '/inventory',
    ]);
  });

  it('renders MANAGER taxonomy with Document as main item, Teams & Members, and Configuration items', () => {
    const managerPermissions = [
      'assets.read',
      'teams.read',
      'locations.read',
      'inventory.stock.view',
      'documents.read',
    ];
    const hasPerm = (p: string) => managerPermissions.includes(p);

    const groups = getVisibleNavigation(['MANAGER'], hasPerm);
    const groupTitles = groups.map((g) => g.group);

    expect(groupTitles).toEqual([
      'DASHBOARD',
      'ASSETS',
      'TEAMS',
      'DOCUMENT',
      'CONFIGURATION',
      'COMING SOON',
    ]);

    const teamsParent = groups.find((g) => g.group === 'TEAMS')?.items[0];
    expect(teamsParent?.children?.map((c) => c.title)).toEqual(['Teams & Members']);

    const configParent = groups.find((g) => g.group === 'CONFIGURATION')?.items[0];
    expect(configParent?.children?.map((c) => c.title)).toEqual(['Location', 'Inventory']);
  });

  it('hides planned entries when showPlannedModules config flag is false', () => {
    const hasPerm = (p: string) => p === 'teams.read';
    const groups = getVisibleNavigation(['MANAGER'], hasPerm, { showPlannedModules: false });
    expect(groups.map((g) => g.group)).not.toContain('COMING SOON');
  });

  it('omits groups that contain zero visible items', () => {
    const groups = getVisibleNavigation([], () => false, { showPlannedModules: false });
    expect(groups.map((g) => g.group)).toEqual(['DASHBOARD']);
  });

  it('places Submission History under Preventive Maintenance and not under Work Orders', () => {
    const perms = [
      'checklists.templates.view',
      'pm.occurrences.view',
      'work_orders.read',
    ];
    const groups = getVisibleNavigation(['TECHNICIAN'], (p) => perms.includes(p), {
      showPlannedModules: false,
    });
    const pmRoot = groups.find((g) => g.group === 'PREVENTIVE MAINTENANCE')?.items[0];
    expect(pmRoot?.children?.map((c) => c.path)).toEqual([
      '/pm/checklists',
      '/pm/assignments',
      '/pm/submissions',
    ]);

    const woRoot = groups.find((g) => g.group === 'CORE OPERATIONS')?.items[0];
    expect(woRoot?.children?.map((c) => c.path)).toEqual(['/work-orders']);
  });

  it('shows Technician the Inventory menu when catalogue view is granted', () => {
    const groups = getVisibleNavigation(
      ['TECHNICIAN'],
      (p) => ['inventory.materials.view', 'inventory.requests.create'].includes(p),
      { showPlannedModules: false }
    );
    const inventory = groups.find((g) => g.group === 'INVENTORY')?.items[0];
    expect(inventory?.title).toBe('Inventory');
    expect(inventory?.path).toBe('/inventory');
    expect(groups.map((g) => g.group)).not.toContain('CONFIGURATION');
  });

  it('shows Technician the Document menu when documents.read is granted', () => {
    const groups = getVisibleNavigation(
      ['TECHNICIAN'],
      (p) => ['teams.read', 'documents.read', 'work_orders.read'].includes(p),
      { showPlannedModules: false }
    );
    const doc = groups.find((g) => g.group === 'DOCUMENT')?.items[0];
    expect(doc?.title).toBe('Document');
    expect(doc?.path).toBe('/documents');
  });

  it('shows Admin the same PM trio: Checklist, Assignments, Submission History', () => {
    const perms = [
      'checklists.templates.view',
      'pm.assignments.view',
      'pm.occurrences.view',
      'work_orders.read',
      'assets.read',
      'documents.read',
    ];
    const groups = getVisibleNavigation(['ADMIN'], (p) => perms.includes(p), {
      showPlannedModules: true,
    });
    const pmRoot = groups.find((g) => g.group === 'PREVENTIVE MAINTENANCE')?.items[0];
    expect(pmRoot?.children?.map((c) => c.title)).toEqual([
      'Checklist',
      'PM Assignments',
      'Submission History',
    ]);
    const comingSoon = groups.find((g) => g.group === 'COMING SOON');
    expect(comingSoon?.items.map((i) => i.title) ?? []).not.toContain('Submission History');
    expect(comingSoon?.items.map((i) => i.title) ?? []).not.toContain('PM Assignments');
  });
});

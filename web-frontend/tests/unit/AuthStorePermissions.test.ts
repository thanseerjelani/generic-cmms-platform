import { beforeEach, describe, expect, it } from 'vitest';

import { useAuthStore } from '@/store/auth.store';
import type { CurrentUser } from '@/types/api';

describe('Auth Store — RBAC Authority & Effective Permission Evaluation', () => {
  beforeEach(() => {
    useAuthStore.getState().clearSession();
  });

  it('an ADMIN with a permission in effective_permissions receives access', () => {
    const adminUser: CurrentUser = {
      id: 'usr-admin',
      user_code: 'ADM-001',
      organization_id: 'org-1',
      email: 'admin@plant.com',
      full_name: 'Admin User',
      status: 'ACTIVE',
      roles: ['ADMIN'],
      effective_permissions: ['organization.profile.read', 'users.invite', 'teams.manage_members'],
    };

    useAuthStore.getState().setSession(adminUser, 'admin-token', adminUser.effective_permissions);

    expect(useAuthStore.getState().hasPermission('organization.profile.read')).toBe(true);
    expect(useAuthStore.getState().hasPermission('users.invite')).toBe(true);
    expect(useAuthStore.getState().hasPermission('teams.manage_members')).toBe(true);
  });

  it('an ADMIN without a permission does NOT receive access merely because of the role name', () => {
    // Admin user without work order execution or organizational settings manage
    const adminUser: CurrentUser = {
      id: 'usr-admin',
      user_code: 'ADM-001',
      organization_id: 'org-1',
      email: 'admin@plant.com',
      full_name: 'Admin User',
      status: 'ACTIVE',
      roles: ['ADMIN'],
      effective_permissions: ['users.read', 'users.invite'],
    };

    useAuthStore.getState().setSession(adminUser, 'admin-token', adminUser.effective_permissions);

    // Previously hardcoded admin permissions that are NOT in effective_permissions must return false
    expect(useAuthStore.getState().hasPermission('organization.settings.manage')).toBe(false);
    expect(useAuthStore.getState().hasPermission('rbac.roles.manage')).toBe(false);
    expect(useAuthStore.getState().hasPermission('users.deactivate')).toBe(false);
    expect(useAuthStore.getState().hasPermission('departments.manage')).toBe(false);
    expect(useAuthStore.getState().hasPermission('shifts.manage')).toBe(false);

    // Operational permissions must also return false
    expect(useAuthStore.getState().hasPermission('work_orders.execute')).toBe(false);
    expect(useAuthStore.getState().hasPermission('inventory.consume')).toBe(false);
  });

  it('a user with multiple roles receives the union supplied by the backend', () => {
    // User holding both SUPERVISOR and TECHNICIAN
    const multiRoleUser: CurrentUser = {
      id: 'usr-dual',
      user_code: 'DUAL-001',
      organization_id: 'org-1',
      email: 'dual@plant.com',
      full_name: 'Dual Role Specialist',
      status: 'ACTIVE',
      roles: ['SUPERVISOR', 'TECHNICIAN'],
      effective_permissions: [
        'work_orders.read',
        'work_orders.execute',
        'work_orders.assign',
        'work_orders.close',
        'assets.read',
        'inventory.read',
        'inventory.consume',
      ],
    };

    useAuthStore.getState().setSession(multiRoleUser, 'dual-token', multiRoleUser.effective_permissions);

    // Operator-specific
    expect(useAuthStore.getState().hasPermission('work_orders.execute')).toBe(true);
    // Supervisor-specific
    expect(useAuthStore.getState().hasPermission('work_orders.assign')).toBe(true);
    expect(useAuthStore.getState().hasPermission('work_orders.close')).toBe(true);
    // Shared
    expect(useAuthStore.getState().hasPermission('work_orders.read')).toBe(true);
    expect(useAuthStore.getState().hasPermission('inventory.consume')).toBe(true);

    // Neither has invite or role management
    expect(useAuthStore.getState().hasPermission('users.invite')).toBe(false);
    expect(useAuthStore.getState().hasPermission('users.assign_roles')).toBe(false);
  });

  it('a revoked permission is not treated as authorized by frontend role-name shortcuts', () => {
    const managerUser: CurrentUser = {
      id: 'usr-mgr',
      user_code: 'MGR-001',
      organization_id: 'org-1',
      email: 'mgr@plant.com',
      full_name: 'Operations Manager',
      status: 'ACTIVE',
      roles: ['MANAGER'],
      effective_permissions: ['teams.read', 'teams.create', 'users.read', 'users.assign_roles'],
    };

    useAuthStore.getState().setSession(managerUser, 'mgr-token', managerUser.effective_permissions);

    // In migration 0004, users.invite was revoked from Manager
    expect(useAuthStore.getState().hasPermission('users.invite')).toBe(false);

    // When permissions are updated (e.g. after revocation of users.assign_roles)
    useAuthStore.getState().setPermissions(['teams.read', 'teams.create', 'users.read']);

    expect(useAuthStore.getState().hasPermission('users.assign_roles')).toBe(false);
    expect(useAuthStore.getState().hasPermission('users.read')).toBe(true);
  });
});

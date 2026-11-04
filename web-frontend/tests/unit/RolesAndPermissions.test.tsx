import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Breadcrumbs } from '@/components/navigation/Breadcrumbs';
import { getVisibleNavigation } from '@/config/navigation';
import { CreateRoleModal } from '@/features/roles/components/CreateRoleModal';
import { DeactivateRoleDialog } from '@/features/roles/components/DeactivateRoleDialog';
import { PermissionMatrix } from '@/features/roles/components/PermissionMatrix';
import { RoleDetailPage } from '@/features/roles/pages/RoleDetailPage';
import { RolesPage } from '@/features/roles/pages/RolesPage';
import { sortRoles } from '@/features/roles/utils/role-sorting';
import { rolesApi } from '@/lib/api/roles.api';
import { formatRoleName } from '@/lib/utils';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { useAuthStore } from '@/store/auth.store';
import type { Permission, Role, RoleDetail } from '@/types/api';

vi.mock('@/lib/api/roles.api', () => ({
  rolesApi: {
    listRoles: vi.fn(),
    getRole: vi.fn(),
    createRole: vi.fn(),
    updateRole: vi.fn(),
    deactivateRole: vi.fn(),
    listPermissions: vi.fn(),
  },
}));

describe('Stage B: Admin Roles & Permissions UI Suite', () => {
  const mockPermissions: Permission[] = [
    {
      id: 'p1',
      code: 'work_orders.read',
      module_code: 'WORK_ORDERS',
      resource_code: 'work_orders',
      action_code: 'read',
      description: 'View maintenance work orders',
      assignable_to_custom_roles: true,
    },
    {
      id: 'p2',
      code: 'work_orders.create',
      module_code: 'WORK_ORDERS',
      resource_code: 'work_orders',
      action_code: 'create',
      description: 'Create maintenance work orders',
      assignable_to_custom_roles: true,
    },
    {
      id: 'p3',
      code: 'rbac.roles.manage',
      module_code: 'RBAC',
      resource_code: 'roles',
      action_code: 'manage',
      description: 'Create and update custom roles',
      assignable_to_custom_roles: false, // RESTRICTED
    },
    {
      id: 'p4',
      code: 'organization.profile.read',
      module_code: 'ORGANIZATION',
      resource_code: 'profile',
      action_code: 'read',
      description: 'View organization details',
      assignable_to_custom_roles: false, // RESTRICTED
    },
  ];

  const mockBuiltInRoles: Role[] = [
    {
      id: 'r-admin',
      code: 'ADMIN',
      name: 'Administrator',
      description: 'Complete system control',
      is_system: true,
      is_active: true,
    },
    {
      id: 'r-supervisor',
      code: 'SUPERVISOR',
      name: 'Maintenance Supervisor',
      description: 'Oversees operations',
      is_system: true,
      is_active: true,
    },
  ];

  const mockCustomRoles: Role[] = [
    {
      id: 'r-custom-1',
      code: 'RELIABILITY_SPECIALIST',
      name: 'Reliability Specialist',
      description: 'Vibration analysis and lubrication',
      is_system: false,
      is_active: true,
      organization_id: 'org-1',
    },
  ];

  const allRoles = [...mockBuiltInRoles, ...mockCustomRoles];

  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearSession();

    // Default API mocks
    vi.mocked(rolesApi.listRoles).mockResolvedValue(allRoles);
    vi.mocked(rolesApi.listPermissions).mockResolvedValue(mockPermissions);
    vi.mocked(rolesApi.getRole).mockResolvedValue({
      id: 'r-supervisor',
      code: 'SUPERVISOR',
      name: 'Maintenance Supervisor',
      description: 'Oversees operations',
      is_system: true,
      permission_codes: ['work_orders.read', 'work_orders.create'],
    });
  });

  // ── 1. Navigation & Access Control ──────────────────────────────────────────
  describe('1. Navigation & Access Control', () => {
    it('user with rbac.roles.manage sees the navigation item', () => {
      const hasPerm = (p: string) => p === 'rbac.roles.manage';
      const groups = getVisibleNavigation(['ADMIN'], hasPerm);
      const settingsGroup = groups.find((g) => g.group === 'SETTINGS');

      const roleNavItem = settingsGroup?.items.find((i) => i.path === '/settings/roles');
      expect(roleNavItem).toBeDefined();
      expect(roleNavItem?.title).toBe('Roles & Permissions');
    });

    it('user without rbac.roles.manage does NOT see the navigation item', () => {
      const hasPerm = (p: string) => p === 'users.read' || p === 'work_orders.read';
      const groups = getVisibleNavigation(['MANAGER'], hasPerm);
      const settingsGroup = groups.find((g) => g.group === 'SETTINGS');

      const roleNavItem = settingsGroup?.items.find((i) => i.path === '/settings/roles');
      expect(roleNavItem).toBeUndefined();
    });

    it('ADMIN user without rbac.roles.manage does NOT see the navigation item (no role shortcut)', () => {
      const hasPerm = (p: string) => p === 'users.read'; // Lacks rbac.roles.manage
      const groups = getVisibleNavigation(['ADMIN'], hasPerm);
      const settingsGroup = groups.find((g) => g.group === 'SETTINGS');

      const roleNavItem = settingsGroup?.items.find((i) => i.path === '/settings/roles');
      expect(roleNavItem).toBeUndefined();
    });

    it('settings navigation item has exact: true so it does not match /settings/roles', () => {
      const hasPerm = (p: string) => p === 'rbac.roles.manage';
      const groups = getVisibleNavigation(['ADMIN'], hasPerm);
      const settingsGroup = groups.find((g) => g.group === 'SETTINGS');

      const settingsItem = settingsGroup?.items.find((i) => i.path === '/settings');
      expect(settingsItem?.exact).toBe(true);
    });

    it('direct route access is blocked by ProtectedRoute when permission is missing', () => {
      useAuthStore.getState().setSession(
        {
          id: 'usr-1',
          user_code: 'USR-01',
          organization_id: 'org-1',
          email: 'test@plant.com',
          full_name: 'Test Tech',
          status: 'ACTIVE',
          roles: ['TECHNICIAN'],
          effective_permissions: ['work_orders.read'],
        },
        'token-1',
        ['work_orders.read'],
      );

      render(
        <MemoryRouter initialEntries={['/settings/roles']}>
          <Routes>
            <Route element={<ProtectedRoute requiredPermission="rbac.roles.manage" />}>
              <Route path="/settings/roles" element={<div>Roles Management Page Content</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      expect(screen.queryByText('Roles Management Page Content')).not.toBeInTheDocument();
      expect(screen.getByText(/Access Restricted/i)).toBeInTheDocument();
    });
  });

  // ── 2. Role Directory Overview ─────────────────────────────────────────────
  describe('2. Role Directory Overview (RolesPage)', () => {
    it('renders built-in and custom roles with correct classification badges', async () => {
      render(
        <MemoryRouter>
          <RolesPage />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Administrator')).toBeInTheDocument();
        expect(screen.getByText('Maintenance Supervisor')).toBeInTheDocument();
        expect(screen.getByText('Reliability Specialist')).toBeInTheDocument();
      });

      // System vs Custom Badges
      expect(screen.getAllByText('System Role').length).toBe(2);
      expect(screen.getByText('Custom Role')).toBeInTheDocument();

      // Custom role has Edit and Deactivate buttons
      expect(screen.getByTestId('edit-role-RELIABILITY_SPECIALIST')).toBeInTheDocument();
      expect(screen.getByTestId('deactivate-role-RELIABILITY_SPECIALIST')).toBeInTheDocument();

      // Built-in roles must NEVER have Edit or Deactivate buttons
      expect(screen.queryByTestId('edit-role-ADMIN')).not.toBeInTheDocument();
      expect(screen.queryByTestId('deactivate-role-ADMIN')).not.toBeInTheDocument();
      expect(screen.queryByTestId('edit-role-SUPERVISOR')).not.toBeInTheDocument();
      expect(screen.queryByTestId('deactivate-role-SUPERVISOR')).not.toBeInTheDocument();
    });

    it('filters roles using tabs: Built-in and Custom Roles', async () => {
      render(
        <MemoryRouter>
          <RolesPage />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Administrator')).toBeInTheDocument();
      });

      // Click "Custom Roles" filter tab
      fireEvent.click(screen.getByRole('button', { name: /custom roles/i }));
      expect(screen.getByText('Reliability Specialist')).toBeInTheDocument();
      expect(screen.queryByText('Administrator')).not.toBeInTheDocument();

      // Click "Built-in" filter tab
      fireEvent.click(screen.getByRole('button', { name: /built-in/i }));
      expect(screen.getByText('Administrator')).toBeInTheDocument();
      expect(screen.getByText('Maintenance Supervisor')).toBeInTheDocument();
      expect(screen.queryByText('Reliability Specialist')).not.toBeInTheDocument();
    });

    it('searches roles by name and code', async () => {
      render(
        <MemoryRouter>
          <RolesPage />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Administrator')).toBeInTheDocument();
      });

      const searchInput = screen.getByTestId('search-roles-input');
      fireEvent.change(searchInput, { target: { value: 'RELIABILITY' } });

      expect(screen.getByText('Reliability Specialist')).toBeInTheDocument();
      expect(screen.queryByText('Administrator')).not.toBeInTheDocument();
    });

    it('orders roles deterministically: Admin -> Manager -> Supervisor -> Technician -> custom roles', () => {
      const unorderedRoles: Role[] = [
        { id: '1', code: 'TECHNICIAN', name: 'Technician', is_system: true, description: null },
        { id: '2', code: 'CUSTOM_Z', name: 'Zebra Specialist', is_system: false, description: null },
        { id: '3', code: 'ADMIN', name: 'Administrator', is_system: true, description: null },
        { id: '4', code: 'CUSTOM_A', name: 'Alpha Inspector', is_system: false, description: null },
        { id: '5', code: 'SUPERVISOR', name: 'Maintenance Supervisor', is_system: true, description: null },
        { id: '6', code: 'MANAGER', name: 'Maintenance Manager', is_system: true, description: null },
      ];

      const sorted = sortRoles(unorderedRoles);
      expect(sorted.map((r) => r.code)).toEqual([
        'ADMIN',
        'MANAGER',
        'SUPERVISOR',
        'TECHNICIAN',
        'CUSTOM_A',
        'CUSTOM_Z',
      ]);
    });

    it('does not recognize deprecated OPERATOR_TECHNICIAN as a top-4 built-in role rank', () => {
      const rolesWithDeprecated: Role[] = [
        { id: '1', code: 'OPERATOR_TECHNICIAN', name: 'Deprecated Op Tech', is_system: true, description: null },
        { id: '2', code: 'TECHNICIAN', name: 'Technician', is_system: true, description: null },
        { id: '3', code: 'ADMIN', name: 'Administrator', is_system: true, description: null },
      ];

      const sorted = sortRoles(rolesWithDeprecated);
      expect(sorted[0].code).toBe('ADMIN');
      expect(sorted[1].code).toBe('TECHNICIAN');
      expect(sorted[2].code).toBe('OPERATOR_TECHNICIAN');
    });
  });

  // ── 3. Visual Permission Matrix ────────────────────────────────────────────
  describe('3. Visual Permission Matrix', () => {
    it('groups permissions dynamically by module and locks restricted permissions', () => {
      const selected = ['work_orders.read'];
      const onChange = vi.fn();

      render(
        <PermissionMatrix
          permissions={mockPermissions}
          selectedCodes={selected}
          onChange={onChange}
          readOnly={false}
        />,
      );

      // Verify module groupings are derived dynamically
      expect(screen.getByText('Work Orders & Execution')).toBeInTheDocument();
      expect(screen.getByText(/Access Control/i)).toBeInTheDocument();
      expect(screen.getByText(/Organization Governance/i)).toBeInTheDocument();

      // Verify restricted permissions are marked Restricted and locked
      const restrictedBadges = screen.getAllByText('Restricted');
      expect(restrictedBadges.length).toBe(2); // rbac.roles.manage & organization.profile.read

      // Toggling an eligible permission triggers onChange
      const createRow = screen.getByTestId('permission-row-work_orders.create');
      fireEvent.click(createRow);
      expect(onChange).toHaveBeenCalledWith(['work_orders.read', 'work_orders.create']);

      // Attempting to toggle a restricted permission does NOTHING
      onChange.mockClear();
      const restrictedRow = screen.getByTestId('permission-row-rbac.roles.manage');
      fireEvent.click(restrictedRow);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('bulk select in a module selects ONLY eligible permissions, NEVER restricted', () => {
      const onChange = vi.fn();

      // In RBAC module, rbac.roles.manage is restricted
      render(
        <PermissionMatrix
          permissions={mockPermissions}
          selectedCodes={[]}
          onChange={onChange}
          readOnly={false}
        />,
      );

      // In WORK_ORDERS module, both are eligible
      const selectEligibleBtn = screen.getByRole('button', { name: /select eligible \(2\)/i });
      fireEvent.click(selectEligibleBtn);

      expect(onChange).toHaveBeenCalledWith(['work_orders.read', 'work_orders.create']);
      expect(onChange).not.toHaveBeenCalledWith(expect.arrayContaining(['rbac.roles.manage']));
    });

    it('renders in read-only mode for built-in roles with all checkboxes disabled', () => {
      const selected = ['work_orders.read', 'rbac.roles.manage']; // e.g. ADMIN has restricted perms
      render(
        <PermissionMatrix
          permissions={mockPermissions}
          selectedCodes={selected}
          readOnly={true}
        />,
      );

      // Checkboxes are disabled in readOnly mode
      const checkboxes = screen.getAllByRole('checkbox');
      for (const cb of checkboxes) {
        expect(cb).toBeDisabled();
      }
    });
  });

  // ── 4. Custom Role Creation (Scratch & Template) ───────────────────────────
  describe('4. Custom Role Creation (CreateRoleModal)', () => {
    it('creates custom role from scratch with eligible permissions', async () => {
      const onCreated = vi.fn();
      const onClose = vi.fn();

      vi.mocked(rolesApi.createRole).mockResolvedValue({
        id: 'new-role-id',
        code: 'MECHANICAL_LEAD',
        name: 'Mechanical Lead',
        description: 'Lead technician',
        is_system: false,
        is_active: true,
        permission_codes: ['work_orders.read', 'work_orders.create'],
        excluded_permissions: [],
      });

      render(
        <CreateRoleModal
          isOpen={true}
          onClose={onClose}
          onCreated={onCreated}
          builtInRoles={mockBuiltInRoles}
          permissions={mockPermissions}
        />,
      );

      // Switch to scratch tab (modal defaults to template mode)
      fireEvent.click(screen.getByRole('button', { name: /create from scratch/i }));

      // Fill name & description
      fireEvent.change(screen.getByLabelText(/role name/i), {
        target: { value: 'Mechanical Lead' },
      });
      fireEvent.change(screen.getByLabelText(/description/i), {
        target: { value: 'Lead technician' },
      });

      // Select eligible permission
      fireEvent.click(screen.getByTestId('permission-row-work_orders.read'));

      // Submit
      fireEvent.click(screen.getByRole('button', { name: /create custom role/i }));

      await waitFor(() => {
        expect(rolesApi.createRole).toHaveBeenCalledWith({
          name: 'Mechanical Lead',
          description: 'Lead technician',
          permission_codes: ['work_orders.read'],
        });
        expect(onCreated).toHaveBeenCalled();
        expect(onClose).toHaveBeenCalled();
      });
    });

    it('creates custom role from template snapshot and reports excluded restricted permissions', async () => {
      const onCreated = vi.fn();
      const onClose = vi.fn();

      const adminDetail: RoleDetail = {
        id: 'r-admin',
        code: 'ADMIN',
        name: 'Administrator',
        description: 'Complete system control',
        is_system: true,
        permission_codes: ['work_orders.read', 'rbac.roles.manage'], // Contains restricted
      };
      vi.mocked(rolesApi.getRole).mockResolvedValue(adminDetail);

      vi.mocked(rolesApi.createRole).mockResolvedValue({
        id: 'cloned-role-id',
        code: 'DEPUTY_ADMIN',
        name: 'Deputy Admin',
        description: 'Cloned from Admin',
        is_system: false,
        is_active: true,
        permission_codes: ['work_orders.read'],
        excluded_permissions: ['rbac.roles.manage'],
      });

      render(
        <CreateRoleModal
          isOpen={true}
          onClose={onClose}
          onCreated={onCreated}
          builtInRoles={mockBuiltInRoles}
          permissions={mockPermissions}
        />,
      );

      // Switch to template mode
      fireEvent.click(screen.getByRole('button', { name: /start from built-in template/i }));

      // Fill Name
      fireEvent.change(screen.getByLabelText(/role name/i), {
        target: { value: 'Deputy Admin' },
      });

      // Select Administrator template
      fireEvent.click(screen.getByText('Administrator'));

      await waitFor(() => {
        expect(rolesApi.getRole).toHaveBeenCalledWith('r-admin');
      });

      // Submit
      fireEvent.click(screen.getByRole('button', { name: /create custom role/i }));

      await waitFor(() => {
        expect(rolesApi.createRole).toHaveBeenCalledWith({
          name: 'Deputy Admin',
          description: null,
          template_role_code: 'ADMIN',
        });
      });

      // The creation result modal should display excluded restricted permissions
      await waitFor(() => {
        expect(screen.getByText(/Restricted Permissions Excluded/i)).toBeInTheDocument();
        expect(screen.getByText('rbac.roles.manage')).toBeInTheDocument();
      });
    });
  });

  // ── 5. Role Details & Editing (RoleDetailPage) ─────────────────────────────
  describe('5. Role Details & Editing (RoleDetailPage)', () => {
    it('built-in roles render in read-only mode with system banner and no edit button', async () => {
      const adminDetail: RoleDetail = {
        id: 'r-admin',
        code: 'ADMIN',
        name: 'Administrator',
        description: 'Complete system control',
        is_system: true,
        permission_codes: ['work_orders.read', 'rbac.roles.manage'],
      };
      vi.mocked(rolesApi.getRole).mockResolvedValue(adminDetail);

      render(
        <MemoryRouter initialEntries={['/settings/roles/r-admin']}>
          <Routes>
            <Route path="/settings/roles/:roleId" element={<RoleDetailPage />} />
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Administrator')).toBeInTheDocument();
      });

      // System role banner present
      expect(screen.getByText('System-Managed Role')).toBeInTheDocument();

      // No Edit or Deactivate buttons
      expect(screen.queryByTestId('edit-role-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('deactivate-role-detail-btn')).not.toBeInTheDocument();
    });

    it('displays human-friendly role name in breadcrumbs instead of role UUID', async () => {
      const roleId = 'a00974f1-97d2-4938-8295-bebbfb5ba200';
      const adminDetail: RoleDetail = {
        id: roleId,
        code: 'ADMIN',
        name: 'Administrator',
        description: 'Complete system control',
        is_system: true,
        permission_codes: ['work_orders.read'],
      };
      vi.mocked(rolesApi.getRole).mockResolvedValue(adminDetail);

      render(
        <MemoryRouter initialEntries={[`/settings/roles/${roleId}`]}>
          <Breadcrumbs />
          <Routes>
            <Route path="/settings/roles/:roleId" element={<RoleDetailPage />} />
          </Routes>
        </MemoryRouter>,
      );

      // Must display 'Administrator' in breadcrumbs and page
      await waitFor(() => {
        expect(screen.getAllByText('Administrator').length).toBeGreaterThanOrEqual(1);
      });

      // Must NOT display the raw UUID in breadcrumb
      expect(screen.queryByText(roleId)).not.toBeInTheDocument();
    });

    it('formatRoleName formats system role codes to human names correctly', () => {
      expect(formatRoleName('ADMIN')).toBe('Admin');
      expect(formatRoleName('MANAGER')).toBe('Manager');
      expect(formatRoleName('SUPERVISOR')).toBe('Supervisor');
      expect(formatRoleName('TECHNICIAN')).toBe('Technician');
      expect(formatRoleName('OPERATOR')).toBe('Operator');
      expect(formatRoleName('LEAD_RELIABILITY_SPECIALIST')).toBe('Lead Reliability Specialist');
    });

    it('custom role can be edited and saved transactionally', async () => {
      const customDetail: RoleDetail = {
        id: 'r-custom-1',
        code: 'RELIABILITY_SPECIALIST',
        name: 'Reliability Specialist',
        description: 'Vibration monitoring',
        is_system: false,
        permission_codes: ['work_orders.read'],
      };
      vi.mocked(rolesApi.getRole).mockResolvedValue(customDetail);
      vi.mocked(rolesApi.updateRole).mockResolvedValue({
        ...customDetail,
        name: 'Senior Reliability Specialist',
        permission_codes: ['work_orders.read', 'work_orders.create'],
      });

      render(
        <MemoryRouter initialEntries={['/settings/roles/r-custom-1']}>
          <Routes>
            <Route path="/settings/roles/:roleId" element={<RoleDetailPage />} />
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Reliability Specialist')).toBeInTheDocument();
      });

      // Click Edit Role
      fireEvent.click(screen.getByTestId('edit-role-btn'));

      // Change name
      const nameInput = screen.getByLabelText(/role display name/i);
      fireEvent.change(nameInput, { target: { value: 'Senior Reliability Specialist' } });

      // Toggle new permission
      fireEvent.click(screen.getByTestId('permission-row-work_orders.create'));

      // Save changes
      fireEvent.click(screen.getByTestId('save-role-changes-btn'));

      await waitFor(() => {
        expect(rolesApi.updateRole).toHaveBeenCalledWith('r-custom-1', {
          name: 'Senior Reliability Specialist',
          description: 'Vibration monitoring',
          permission_codes: ['work_orders.read', 'work_orders.create'],
        });
      });
    });
  });

  // ── 6. Role Deactivation (DeactivateRoleDialog) ─────────────────────────────
  describe('6. Role Deactivation (DeactivateRoleDialog)', () => {
    it('deactivates custom role successfully and closes dialog', async () => {
      const onDeactivated = vi.fn();
      const onClose = vi.fn();

      vi.mocked(rolesApi.deactivateRole).mockResolvedValue({
        message: 'Role has been successfully deactivated.',
      });

      render(
        <DeactivateRoleDialog
          role={mockCustomRoles[0]}
          isOpen={true}
          onClose={onClose}
          onDeactivated={onDeactivated}
        />,
      );

      expect(screen.getByText('Deactivate Custom Role')).toBeInTheDocument();
      expect(screen.getByText('Important Soft-Deactivation Policy:')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /^deactivate role$/i }));

      await waitFor(() => {
        expect(rolesApi.deactivateRole).toHaveBeenCalledWith('r-custom-1');
        expect(onDeactivated).toHaveBeenCalled();
        expect(onClose).toHaveBeenCalled();
      });
    });

    it('displays backend 409 conflict error when users or invitations are assigned', async () => {
      const onDeactivated = vi.fn();
      const onClose = vi.fn();

      const conflictError = {
        response: {
          data: {
            message:
              'Cannot deactivate role because it is assigned to 2 user(s) or pending invitation(s). Remove or reassign all assignments first.',
          },
        },
      };
      vi.mocked(rolesApi.deactivateRole).mockRejectedValue(conflictError);

      render(
        <DeactivateRoleDialog
          role={mockCustomRoles[0]}
          isOpen={true}
          onClose={onClose}
          onDeactivated={onDeactivated}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: /^deactivate role$/i }));

      await waitFor(() => {
        expect(screen.getByText(/assigned to 2 user\(s\)/i)).toBeInTheDocument();
        expect(onDeactivated).not.toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled(); // Stays open to show the error
      });
    });
  });
});

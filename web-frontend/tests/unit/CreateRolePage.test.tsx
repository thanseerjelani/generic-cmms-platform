import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CreateRolePage } from '@/features/roles/pages/CreateRolePage';
import { rolesApi } from '@/lib/api/roles.api';
import { useAuthStore } from '@/store/auth.store';
import type { Permission, Role, RoleCreateResponse, RoleDetail } from '@/types/api';

vi.mock('@/lib/api/roles.api', () => ({
  rolesApi: {
    listRoles: vi.fn(),
    listPermissions: vi.fn(),
    getRole: vi.fn(),
    createRole: vi.fn(),
  },
}));

describe('Stage C — Dedicated Custom Role Creation Page Suite', () => {
  const mockBuiltInRoles: Role[] = [
    {
      id: 'r-admin',
      code: 'ADMIN',
      name: 'Admin',
      description: 'System Administrator',
      is_system: true,
      is_active: true,
    },
    {
      id: 'r-sup',
      code: 'SUPERVISOR',
      name: 'Supervisor',
      description: 'Maintenance Supervisor',
      is_system: true,
      is_active: true,
    },
  ];

  const mockPermissions: Permission[] = [
    {
      id: 'p1',
      code: 'users.read',
      module_code: 'USERS',
      resource_code: 'users',
      action_code: 'read',
      description: 'Read users',
      assignable_to_custom_roles: true,
    },
    {
      id: 'p2',
      code: 'maintenance.work_orders.execute',
      module_code: 'MAINTENANCE',
      resource_code: 'work_orders',
      action_code: 'execute',
      description: 'Execute work orders',
      assignable_to_custom_roles: true,
    },
    {
      id: 'p3',
      code: 'rbac.roles.manage',
      module_code: 'ACCESS_CONTROL',
      resource_code: 'roles',
      action_code: 'manage',
      description: 'Manage roles',
      assignable_to_custom_roles: false, // Restricted
    },
  ];

  const mockSupervisorDetail: RoleDetail = {
    id: 'r-sup',
    code: 'SUPERVISOR',
    name: 'Supervisor',
    description: 'Maintenance Supervisor',
    is_system: true,
    is_active: true,
    permission_codes: ['users.read', 'maintenance.work_orders.execute', 'rbac.roles.manage'],
  };

  beforeEach(() => {
    vi.clearAllMocks();

    useAuthStore.getState().setSession(
      {
        id: 'usr-admin',
        user_code: 'ADM-01',
        organization_id: 'org-1',
        email: 'admin@plant.com',
        full_name: 'Admin Actor',
        status: 'ACTIVE',
        roles: ['ADMIN'],
        effective_permissions: ['rbac.roles.manage'],
      },
      'fake-token',
      ['rbac.roles.manage']
    );

    vi.mocked(rolesApi.listRoles).mockResolvedValue(mockBuiltInRoles);
    vi.mocked(rolesApi.listPermissions).mockResolvedValue(mockPermissions);
    vi.mocked(rolesApi.getRole).mockResolvedValue(mockSupervisorDetail);
  });

  const renderCreateRolePage = () => {
    return render(
      <MemoryRouter initialEntries={['/settings/roles/create']}>
        <Routes>
          <Route path="/settings/roles/create" element={<CreateRolePage />} />
          <Route path="/settings/roles" element={<div>Roles Directory Mock Page</div>} />
        </Routes>
      </MemoryRouter>
    );
  };

  it('renders dedicated Create Custom Role page with back button and form', async () => {
    renderCreateRolePage();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /create custom role/i })).toBeInTheDocument();
      expect(screen.getByTestId('back-to-roles-btn')).toBeInTheDocument();
      expect(screen.getByPlaceholderText(/e\.g\. Electrical Maintenance Specialist/i)).toBeInTheDocument();
      expect(screen.getByText('Start from Built-in Template')).toBeInTheDocument();
      expect(screen.getByText('Create from Scratch')).toBeInTheDocument();
    });
  });

  it('navigates back to Roles Directory on back button click', async () => {
    renderCreateRolePage();

    await waitFor(() => {
      expect(screen.getByTestId('back-to-roles-btn')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('back-to-roles-btn'));

    await waitFor(() => {
      expect(screen.getByText('Roles Directory Mock Page')).toBeInTheDocument();
    });
  });

  it('creates role from template and displays security boundary notice if restricted permissions excluded', async () => {
    const createdResponse: RoleCreateResponse = {
      id: 'custom-role-id',
      code: 'ELEC_MAINT',
      name: 'Electrical Maintenance Lead',
      description: 'Lead electrician',
      is_system: false,
      is_active: true,
      permission_codes: ['users.read', 'maintenance.work_orders.execute'],
      excluded_permissions: ['rbac.roles.manage'],
    };

    vi.mocked(rolesApi.createRole).mockResolvedValue(createdResponse);

    renderCreateRolePage();

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/e\.g\. Electrical Maintenance Specialist/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText(/e\.g\. Electrical Maintenance Specialist/i), {
      target: { value: 'Electrical Maintenance Lead' },
    });

    fireEvent.click(screen.getByTestId('submit-create-role-btn'));

    await waitFor(() => {
      expect(screen.getByText(/Custom Role 'Electrical Maintenance Lead' Created/i)).toBeInTheDocument();
      expect(screen.getByText(/Security Boundary Enforcement Notice/i)).toBeInTheDocument();
      expect(screen.getByText('rbac.roles.manage')).toBeInTheDocument();
    });
  });
});

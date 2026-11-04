import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { UserDetailsPage } from '@/features/users/pages/UserDetailsPage';
import { usersApi } from '@/lib/api/users.api';
import { departmentsApi } from '@/lib/api/departments.api';
import { teamsApi } from '@/lib/api/teams.api';
import { useAuthStore } from '@/store/auth.store';
import type { CurrentUser, UserDetail } from '@/types/api';

vi.mock('@/lib/api/users.api');
vi.mock('@/lib/api/departments.api');
vi.mock('@/lib/api/teams.api');

const mockAdminUser: CurrentUser = {
  id: 'admin-111',
  user_code: 'USR-000001',
  email: 'admin@cmms.com',
  full_name: 'John Admin',
  organization_id: 'org-111',
  status: 'ACTIVE',
  roles: ['ADMIN'],
  effective_permissions: [
    'users.read',
    'users.manage_profiles',
    'users.deactivate',
    'users.assign_roles',
    'teams.read',
    'teams.manage_members',
  ],
};

const mockSelfUserDetail: UserDetail = {
  id: 'admin-111',
  user_code: 'USR-000001',
  organization_id: 'org-111',
  full_name: 'John Admin',
  preferred_display_name: null,
  email: 'admin@cmms.com',
  mobile_number: '+1234567890',
  employee_id: 'EMP-001',
  department_id: null,
  status: 'ACTIVE',
  force_password_change: false,
  email_verified_at: '2026-01-01T00:00:00Z',
  activated_at: '2026-01-01T00:00:00Z',
  last_login_at: '2026-01-02T00:00:00Z',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  roles: [
    {
      id: 'role-admin',
      code: 'ADMIN',
      name: 'Admin',
      description: 'System Admin',
      is_system: true,
      is_active: true,
      is_assignable: false,
      organization_id: null,
    },
    {
      id: 'role-tech',
      code: 'TECHNICIAN',
      name: 'Technician',
      description: 'Field Technician',
      is_system: true,
      is_active: true,
      is_assignable: true,
      organization_id: null,
    },
  ],
};

const mockOtherAdminDetail: UserDetail = {
  ...mockSelfUserDetail,
  id: 'admin-222',
  user_code: 'USR-000002',
  email: 'other.admin@cmms.com',
  full_name: 'Other Admin',
};

describe('Enhancement 3 — Admin Account Protection & Last Active Admin Safeguards UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().setSession(
      mockAdminUser,
      'test-token',
      mockAdminUser.effective_permissions
    );

    vi.mocked(departmentsApi.listDepartments).mockResolvedValue([]);
    vi.mocked(teamsApi.listTeams).mockResolvedValue([]);
    vi.mocked(usersApi.listRoles).mockResolvedValue([]);
    vi.mocked(usersApi.getPendingEmailChange).mockResolvedValue(null);
  });

  it('protects self: hides Suspend Account button and shows Self-Suspension Protected badge', async () => {
    vi.mocked(usersApi.getUser).mockResolvedValue(mockSelfUserDetail);

    render(
      <MemoryRouter initialEntries={['/users/admin-111']}>
        <Routes>
          <Route path="/users/:userIdentifier" element={<UserDetailsPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'John Admin' })).toBeInTheDocument();
    });

    // Suspend Account button should NOT be present
    expect(screen.queryByRole('button', { name: /suspend account/i })).not.toBeInTheDocument();

    // Self-suspension protection badge must be visible
    expect(screen.getByText('Self-Suspension Protected')).toBeInTheDocument();
  });

  it('protects self: disables/hides Revoke Role for built-in ADMIN while allowing revoke for other roles', async () => {
    vi.mocked(usersApi.getUser).mockResolvedValue(mockSelfUserDetail);

    render(
      <MemoryRouter initialEntries={['/users/admin-111']}>
        <Routes>
          <Route path="/users/:userIdentifier" element={<UserDetailsPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'John Admin' })).toBeInTheDocument();
    });

    // Switch to Roles & Effective Permissions tab
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Roles & Effective Permissions/i }));

    // For built-in ADMIN role: Self-Removal Protected badge must be shown
    expect(screen.getByText('Self-Removal Protected')).toBeInTheDocument();

    // For the other role (TECHNICIAN): Revoke Role button is still present
    const revokeButtons = screen.getAllByRole('button', { name: /revoke role/i });
    expect(revokeButtons.length).toBe(1);
  });

  it('permits managing another Admin: displays Suspend Account and Revoke Role with warnings', async () => {
    vi.mocked(usersApi.getUser).mockResolvedValue(mockOtherAdminDetail);

    render(
      <MemoryRouter initialEntries={['/users/admin-222']}>
        <Routes>
          <Route path="/users/:userIdentifier" element={<UserDetailsPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Other Admin' })).toBeInTheDocument();
    });

    // When viewing another admin, Suspend Account button is available
    expect(screen.getByRole('button', { name: /suspend account/i })).toBeInTheDocument();

    // Self-suspension badge is NOT present
    expect(screen.queryByText('Self-Suspension Protected')).not.toBeInTheDocument();

    // Click Suspend Account to open modal
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /suspend account/i }));

    // Status modal must contain Last-Admin Protection explanation
    expect(screen.getByText(/Last-Admin Protection/i)).toBeInTheDocument();
  });

  it('handles backend 409 Conflict response properly in UI with authoritative message', async () => {
    vi.mocked(usersApi.getUser).mockResolvedValue(mockOtherAdminDetail);
    vi.mocked(usersApi.updateStatus).mockRejectedValue({
      response: {
        status: 409,
        data: {
          error: 'LAST_ADMIN_PROTECTION',
          message:
            'This operation cannot be completed because the organization must retain at least one active administrator.',
        },
      },
    });

    render(
      <MemoryRouter initialEntries={['/users/admin-222']}>
        <Routes>
          <Route path="/users/:userIdentifier" element={<UserDetailsPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Other Admin' })).toBeInTheDocument();
    });

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /suspend account/i }));

    // Click confirm in modal
    await user.click(screen.getByTestId('confirm-dialog-confirm'));

    // Notice alert must display the exact 409 conflict message
    await waitFor(() => {
      expect(
        screen.getByText(
          'This operation cannot be completed because the organization must retain at least one active administrator.'
        )
      ).toBeInTheDocument();
    });
  });
});

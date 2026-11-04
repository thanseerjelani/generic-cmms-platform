import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { UserDetailsPage } from '@/features/users/pages/UserDetailsPage';
import { departmentsApi } from '@/lib/api/departments.api';
import { teamsApi } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';
import { useAuthStore } from '@/store/auth.store';
import type { CurrentUser, Role, Team, UserDetail, UserEffectivePermissions } from '@/types/api';

vi.mock('@/lib/api/users.api');
vi.mock('@/lib/api/departments.api');
vi.mock('@/lib/api/teams.api');

const mockAdminUser: CurrentUser = {
  id: 'usr-admin-actor',
  user_code: 'USR-000001',
  email: 'admin.actor@cmms.com',
  full_name: 'Super Admin',
  organization_id: 'org-1',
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

const mockAdminRole: Role = {
  id: 'role-admin',
  code: 'ADMIN',
  name: 'System Administrator',
  description: 'Full administrative access',
  is_system: true,
  is_assignable: false,
};

const mockTechRole: Role = {
  id: 'role-tech',
  code: 'TECH',
  name: 'Technician',
  description: 'Field operations',
  is_system: false,
  is_assignable: true,
};

const mockTargetUser: UserDetail = {
  id: 'usr-target-id',
  user_code: 'USR-000002',
  organization_id: 'org-1',
  email: 'alex@example.com',
  full_name: 'Alex Johnson',
  preferred_display_name: 'AJ',
  mobile_number: '+12025550199',
  employee_id: 'EMP-99',
  department_id: null,
  status: 'ACTIVE',
  force_password_change: false,
  email_verified_at: '2026-01-01T00:00:00Z',
  activated_at: '2026-01-01T00:00:00Z',
  last_login_at: '2026-01-02T00:00:00Z',
  roles: [mockAdminRole, mockTechRole],
  shift: null,
  shift_resolution_status: 'NO_SHIFT',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const mockTargetTeams: Team[] = [
  {
    id: 'team-1',
    organization_id: 'org-1',
    team_code: 'HVAC-01',
    name: 'HVAC Team',
    description: 'Heating and cooling',
    department_id: null,
    team_lead_user_id: 'usr-target-id',
    status: 'ACTIVE',
    member_count: 4,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

const mockEffectivePerms: UserEffectivePermissions = {
  user_id: 'usr-target-id',
  user_code: 'USR-000002',
  roles: [mockAdminRole, mockTechRole],
  total_permissions: 2,
  modules: ['users'],
  permissions: [
    {
      id: 'p-1',
      code: 'users.read',
      name: 'View Users',
      description: 'Allows reading user profiles',
      module_code: 'users',
      assignable_to_custom_roles: true,
      granted_by_roles: [mockAdminRole],
    },
    {
      id: 'p-2',
      code: 'users.manage_profiles',
      name: 'Manage Profiles',
      description: 'Allows profile updates',
      module_code: 'users',
      assignable_to_custom_roles: true,
      granted_by_roles: [mockTechRole],
    },
  ],
};

const renderPage = (userIdentifier = 'USR-000002') => {
  return render(
    <MemoryRouter initialEntries={[`/users/${userIdentifier}`]}>
      <Routes>
        <Route path="/users/:userIdentifier" element={<UserDetailsPage />} />
      </Routes>
    </MemoryRouter>
  );
};

describe('UserDetailsPage Confirmation Workflows & ConfirmDialog Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().setSession(
      mockAdminUser,
      'test-token',
      mockAdminUser.effective_permissions
    );

    vi.mocked(usersApi.getUser).mockResolvedValue(mockTargetUser);
    vi.mocked(usersApi.getUserEffectivePermissions).mockResolvedValue(mockEffectivePerms);
    vi.mocked(usersApi.getUserTeams).mockResolvedValue(mockTargetTeams);
    vi.mocked(usersApi.listRoles).mockResolvedValue([mockAdminRole, mockTechRole]);
    vi.mocked(departmentsApi.listDepartments).mockResolvedValue([]);
    vi.mocked(teamsApi.listTeams).mockResolvedValue(mockTargetTeams);
    vi.mocked(usersApi.getPendingEmailChange).mockResolvedValue(null);
  });

  describe('1. Revoke Role Confirmation Workflow', () => {
    it('opens destructive ConfirmDialog with Last-Admin warning when revoking ADMIN role', async () => {
      renderPage();

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'AJ' })).toBeInTheDocument();
      });

      // Switch to permissions tab
      fireEvent.click(screen.getByTestId('tab-permissions'));

      await waitFor(() => {
        expect(screen.getByText('Assigned Roles (2)')).toBeInTheDocument();
      });

      // Revoke role buttons: first one is for ADMIN role
      const revokeButtons = screen.getAllByRole('button', { name: /revoke role/i });
      fireEvent.click(revokeButtons[0]);

      // ConfirmDialog must open with title, description and Last-Admin warning
      await waitFor(() => {
        expect(screen.getByTestId('revoke-role-confirm-dialog')).toBeInTheDocument();
        expect(screen.getByText(/Revoke Role 'System Administrator'\?/i)).toBeInTheDocument();
        expect(screen.getByText(/Last-Admin Protection/i)).toBeInTheDocument();
        expect(screen.getByTestId('confirm-dialog-confirm')).toHaveTextContent('Revoke Role');
      });

      // Cancel closes dialog without invoking mutation
      fireEvent.click(screen.getByTestId('confirm-dialog-cancel'));

      await waitFor(() => {
        expect(screen.queryByTestId('revoke-role-confirm-dialog')).not.toBeInTheDocument();
      });
      expect(usersApi.revokeRole).not.toHaveBeenCalled();
    });

    it('keeps dialog open and displays error feedback on failed mutation, allows retry', async () => {
      vi.mocked(usersApi.revokeRole).mockRejectedValueOnce({
        response: {
          status: 409,
          data: {
            message: 'Organization must retain at least one active administrator.',
          },
        },
      });

      renderPage();

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'AJ' })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('tab-permissions'));

      await waitFor(() => {
        expect(screen.getByText('Assigned Roles (2)')).toBeInTheDocument();
      });

      const revokeButtons = screen.getAllByRole('button', { name: /revoke role/i });
      fireEvent.click(revokeButtons[0]);

      await waitFor(() => {
        expect(screen.getByTestId('revoke-role-confirm-dialog')).toBeInTheDocument();
      });

      // Confirm revocation
      const confirmBtn = screen.getByTestId('confirm-dialog-confirm');
      fireEvent.click(confirmBtn);

      // Dialog must remain open with error message displayed
      await waitFor(() => {
        expect(usersApi.revokeRole).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId('revoke-role-confirm-dialog')).toBeInTheDocument();
        expect(
          screen.getByText('Organization must retain at least one active administrator.')
        ).toBeInTheDocument();
      });
    });

    it('closes dialog and refreshes roles on successful mutation', async () => {
      vi.mocked(usersApi.revokeRole).mockResolvedValueOnce({
        ...mockTargetUser,
        roles: [mockAdminRole],
      });

      renderPage();

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'AJ' })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('tab-permissions'));

      await waitFor(() => {
        expect(screen.getByText('Assigned Roles (2)')).toBeInTheDocument();
      });

      const revokeButtons = screen.getAllByRole('button', { name: /revoke role/i });
      fireEvent.click(revokeButtons[1]); // Tech role

      await waitFor(() => {
        expect(screen.getByTestId('revoke-role-confirm-dialog')).toBeInTheDocument();
      });

      const confirmBtn = screen.getByTestId('confirm-dialog-confirm');
      fireEvent.click(confirmBtn);

      await waitFor(() => {
        expect(usersApi.revokeRole).toHaveBeenCalledWith('usr-target-id', 'TECH');
        expect(screen.queryByTestId('revoke-role-confirm-dialog')).not.toBeInTheDocument();
      });
    });
  });

  describe('2. User Status Transition Workflow', () => {
    it('opens warning ConfirmDialog for suspension with session revocation and Last-Admin warning', async () => {
      renderPage();

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'AJ' })).toBeInTheDocument();
      });

      // Click Suspend Account button in header
      const suspendBtn = screen.getByRole('button', { name: /suspend account/i });
      fireEvent.click(suspendBtn);

      await waitFor(() => {
        expect(screen.getByTestId('status-transition-confirm-dialog')).toBeInTheDocument();
        expect(screen.getByText(/Suspend Account\?/i)).toBeInTheDocument();
        expect(screen.getByText(/immediately revoke all active sessions/i)).toBeInTheDocument();
        expect(screen.getByText(/Last-Admin Protection/i)).toBeInTheDocument();
      });

      // Cancel closes dialog
      fireEvent.click(screen.getByTestId('confirm-dialog-cancel'));

      await waitFor(() => {
        expect(screen.queryByTestId('status-transition-confirm-dialog')).not.toBeInTheDocument();
      });
      expect(usersApi.updateStatus).not.toHaveBeenCalled();
    });

    it('handles suspension failure: keeps dialog open and renders error message', async () => {
      vi.mocked(usersApi.updateStatus).mockRejectedValueOnce({
        response: {
          status: 409,
          data: {
            message: 'Cannot suspend the last active administrator.',
          },
        },
      });

      renderPage();

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'AJ' })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /suspend account/i }));

      await waitFor(() => {
        expect(screen.getByTestId('status-transition-confirm-dialog')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('confirm-dialog-confirm'));

      await waitFor(() => {
        expect(usersApi.updateStatus).toHaveBeenCalledWith('usr-target-id', 'SUSPENDED');
        expect(screen.getByTestId('status-transition-confirm-dialog')).toBeInTheDocument();
        expect(
          screen.getByText('Cannot suspend the last active administrator.')
        ).toBeInTheDocument();
      });
    });

    it('closes dialog on successful suspension', async () => {
      vi.mocked(usersApi.updateStatus).mockResolvedValueOnce({
        ...mockTargetUser,
        status: 'SUSPENDED',
      });

      renderPage();

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'AJ' })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /suspend account/i }));

      await waitFor(() => {
        expect(screen.getByTestId('status-transition-confirm-dialog')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('confirm-dialog-confirm'));

      await waitFor(() => {
        expect(usersApi.updateStatus).toHaveBeenCalledWith('usr-target-id', 'SUSPENDED');
        expect(screen.queryByTestId('status-transition-confirm-dialog')).not.toBeInTheDocument();
      });
    });

    it('opens primary ConfirmDialog for reactivation of suspended account', async () => {
      vi.mocked(usersApi.getUser).mockResolvedValueOnce({
        ...mockTargetUser,
        status: 'SUSPENDED',
      });
      vi.mocked(usersApi.updateStatus).mockResolvedValueOnce({
        ...mockTargetUser,
        status: 'ACTIVE',
      });

      renderPage();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /reactivate account/i })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /reactivate account/i }));

      await waitFor(() => {
        expect(screen.getByTestId('status-transition-confirm-dialog')).toBeInTheDocument();
        expect(screen.getByText(/Reactivate Account\?/i)).toBeInTheDocument();
        expect(screen.getByText(/restore access for Alex Johnson/i)).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('confirm-dialog-confirm'));

      await waitFor(() => {
        expect(usersApi.updateStatus).toHaveBeenCalledWith('usr-target-id', 'ACTIVE');
        expect(screen.queryByTestId('status-transition-confirm-dialog')).not.toBeInTheDocument();
      });
    });
  });

  describe('3. Team Removal Workflow', () => {
    it('opens destructive ConfirmDialog when clicking Remove on team card', async () => {
      renderPage();

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'AJ' })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('tab-teams'));

      await waitFor(() => {
        expect(screen.getByText('Operational Teams (1)')).toBeInTheDocument();
        expect(screen.getByText('HVAC Team')).toBeInTheDocument();
      });

      const removeBtn = screen.getByRole('button', { name: /remove/i });
      fireEvent.click(removeBtn);

      await waitFor(() => {
        expect(screen.getByTestId('remove-team-confirm-dialog')).toBeInTheDocument();
        expect(screen.getByText(/Remove from 'HVAC Team'\?/i)).toBeInTheDocument();
        expect(screen.getByText('Remove Member')).toBeInTheDocument();
      });

      // Cancel closes dialog
      fireEvent.click(screen.getByTestId('confirm-dialog-cancel'));

      await waitFor(() => {
        expect(screen.queryByTestId('remove-team-confirm-dialog')).not.toBeInTheDocument();
      });
      expect(teamsApi.removeMember).not.toHaveBeenCalled();
    });

    it('handles team removal failure: keeps dialog open and displays error', async () => {
      vi.mocked(teamsApi.removeMember).mockRejectedValueOnce({
        response: {
          status: 400,
          data: {
            message: 'Cannot remove the sole team lead without reassigning leadership.',
          },
        },
      });

      renderPage();

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'AJ' })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('tab-teams'));

      await waitFor(() => {
        expect(screen.getByText('Operational Teams (1)')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /remove/i }));

      await waitFor(() => {
        expect(screen.getByTestId('remove-team-confirm-dialog')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('confirm-dialog-confirm'));

      await waitFor(() => {
        expect(teamsApi.removeMember).toHaveBeenCalledWith('team-1', 'usr-target-id');
        expect(screen.getByTestId('remove-team-confirm-dialog')).toBeInTheDocument();
        expect(
          screen.getByText('Cannot remove the sole team lead without reassigning leadership.')
        ).toBeInTheDocument();
      });
    });

    it('closes dialog on successful team removal', async () => {
      vi.mocked(teamsApi.removeMember).mockResolvedValueOnce({
        message: 'Member removed successfully',
      });

      renderPage();

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'AJ' })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('tab-teams'));

      await waitFor(() => {
        expect(screen.getByText('Operational Teams (1)')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /remove/i }));

      await waitFor(() => {
        expect(screen.getByTestId('remove-team-confirm-dialog')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('confirm-dialog-confirm'));

      await waitFor(() => {
        expect(teamsApi.removeMember).toHaveBeenCalledWith('team-1', 'usr-target-id');
        expect(screen.queryByTestId('remove-team-confirm-dialog')).not.toBeInTheDocument();
      });
    });
  });

  describe('4. Loading State & Duplicate Click Prevention', () => {
    it('disables cancel and confirm buttons while async action is in flight', async () => {
      let resolvePromise: (value: UserDetail) => void = () => {};
      const pendingPromise = new Promise<UserDetail>((resolve) => {
        resolvePromise = resolve;
      });

      vi.mocked(usersApi.updateStatus).mockReturnValueOnce(pendingPromise);

      renderPage();

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'AJ' })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /suspend account/i }));

      await waitFor(() => {
        expect(screen.getByTestId('status-transition-confirm-dialog')).toBeInTheDocument();
      });

      const confirmBtn = screen.getByTestId('confirm-dialog-confirm');
      const cancelBtn = screen.getByTestId('confirm-dialog-cancel');

      expect(confirmBtn).not.toBeDisabled();
      expect(cancelBtn).not.toBeDisabled();

      fireEvent.click(confirmBtn);

      // ConfirmDialog is now submitting: buttons must be disabled
      await waitFor(() => {
        expect(confirmBtn).toBeDisabled();
        expect(cancelBtn).toBeDisabled();
      });

      // Clicking while loading does not trigger additional calls
      fireEvent.click(confirmBtn);
      expect(usersApi.updateStatus).toHaveBeenCalledTimes(1);

      // Resolve mutation
      resolvePromise({ ...mockTargetUser, status: 'SUSPENDED' });

      await waitFor(() => {
        expect(screen.queryByTestId('status-transition-confirm-dialog')).not.toBeInTheDocument();
      });
    });
  });
});

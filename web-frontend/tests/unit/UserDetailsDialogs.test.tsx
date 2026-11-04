import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AddUserToTeamModal } from '@/features/users/components/details/dialogs/AddUserToTeamModal';
import { AssignRoleModal } from '@/features/users/components/details/dialogs/AssignRoleModal';
import { ChangeUserEmailModal } from '@/features/users/components/details/dialogs/ChangeUserEmailModal';
import { EditUserProfileModal } from '@/features/users/components/details/dialogs/EditUserProfileModal';
import type { Department, Role, Team, UserDetail } from '@/types/api';

const mockUser: UserDetail = {
  id: 'usr-123',
  user_code: 'USR-000123',
  organization_id: 'org-1',
  email: 'alex@example.com',
  full_name: 'Alex Johnson',
  preferred_display_name: 'AJ',
  mobile_number: '+12025550199',
  employee_id: 'EMP-99',
  department_id: 'dept-eng',
  status: 'ACTIVE',
  force_password_change: false,
  email_verified_at: null,
  activated_at: null,
  last_login_at: null,
  roles: [],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const mockDepartments: Department[] = [
  {
    id: 'dept-eng',
    organization_id: 'org-1',
    name: 'Engineering',
    department_code: 'ENG',
    description: null,
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'dept-maint',
    organization_id: 'org-1',
    name: 'Maintenance',
    department_code: 'MNT',
    description: null,
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

const mockRoles: Role[] = [
  {
    id: 'role-mgr',
    code: 'MANAGER',
    name: 'Manager',
    description: null,
    is_system: true,
    is_assignable: true,
  },
  {
    id: 'role-tech',
    code: 'CUSTOM_TECH',
    name: 'Lead Technician',
    description: null,
    is_system: false,
    is_assignable: true,
  },
];

const mockTeams: Team[] = [
  {
    id: 'team-alpha',
    organization_id: 'org-1',
    name: 'Alpha Response',
    team_code: 'ALPHA',
    description: null,
    department_id: null,
    team_lead_user_id: null,
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    member_count: 3,
  },
];

describe('UserDetails Form and Selection Dialogs', () => {
  describe('EditUserProfileModal', () => {
    it('does not render when isOpen is false', () => {
      render(
        <EditUserProfileModal
          isOpen={false}
          onClose={vi.fn()}
          user={mockUser}
          departments={mockDepartments}
          onSubmit={vi.fn()}
        />
      );

      expect(screen.queryByText('Edit User Profile')).not.toBeInTheDocument();
    });

    it('initializes form with user current values', () => {
      render(
        <EditUserProfileModal
          isOpen={true}
          onClose={vi.fn()}
          user={mockUser}
          departments={mockDepartments}
          onSubmit={vi.fn()}
        />
      );

      expect(screen.getByDisplayValue('Alex Johnson')).toBeInTheDocument();
      expect(screen.getByDisplayValue('AJ')).toBeInTheDocument();
      expect(screen.getByDisplayValue('2025550199')).toBeInTheDocument();
      expect(screen.getByDisplayValue('EMP-99')).toBeInTheDocument();
      expect(screen.getByLabelText(/Department/i)).toHaveValue('dept-eng');
    });

    it('submits valid form and closes on success', async () => {
      const onSubmit = vi.fn().mockResolvedValue(true);
      const onClose = vi.fn();

      render(
        <EditUserProfileModal
          isOpen={true}
          onClose={onClose}
          user={mockUser}
          departments={mockDepartments}
          onSubmit={onSubmit}
        />
      );

      const nameInput = screen.getByLabelText(/Full Legal Name/i);
      fireEvent.change(nameInput, { target: { value: 'Alexandre Johnson' } });

      fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalledWith(
          expect.objectContaining({
            full_name: 'Alexandre Johnson',
          })
        );
        expect(onClose).toHaveBeenCalled();
      });
    });

    it('keeps modal open if submission fails', async () => {
      const onSubmit = vi.fn().mockResolvedValue(false);
      const onClose = vi.fn();

      render(
        <EditUserProfileModal
          isOpen={true}
          onClose={onClose}
          user={mockUser}
          departments={mockDepartments}
          onSubmit={onSubmit}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
      });
    });

    it('disables controls while submitting', () => {
      render(
        <EditUserProfileModal
          isOpen={true}
          onClose={vi.fn()}
          user={mockUser}
          departments={mockDepartments}
          isSubmitting={true}
          onSubmit={vi.fn()}
        />
      );

      expect(screen.getByLabelText(/Full Legal Name/i)).toBeDisabled();
      expect(screen.getByRole('button', { name: /Save Changes/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Cancel/i })).toBeDisabled();
    });
  });

  describe('ChangeUserEmailModal', () => {
    it('does not render when isOpen is false', () => {
      render(
        <ChangeUserEmailModal
          isOpen={false}
          onClose={vi.fn()}
          user={mockUser}
          onSubmit={vi.fn()}
        />
      );

      expect(screen.queryByText('Initiate Email Change')).not.toBeInTheDocument();
    });

    it('renders current email and empty new email input', () => {
      render(
        <ChangeUserEmailModal
          isOpen={true}
          onClose={vi.fn()}
          user={mockUser}
          onSubmit={vi.fn()}
        />
      );

      expect(screen.getByText('alex@example.com')).toBeInTheDocument();
      expect(screen.getByLabelText(/New Corporate Email Address/i)).toHaveValue('');
    });

    it('submits valid email and closes on success', async () => {
      const onSubmit = vi.fn().mockResolvedValue(true);
      const onClose = vi.fn();

      render(
        <ChangeUserEmailModal
          isOpen={true}
          onClose={onClose}
          user={mockUser}
          onSubmit={onSubmit}
        />
      );

      const emailInput = screen.getByLabelText(/New Corporate Email Address/i);
      fireEvent.change(emailInput, { target: { value: 'alex.new@example.com' } });
      fireEvent.click(screen.getByRole('button', { name: /Send Verification Link/i }));

      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalledWith({ new_email: 'alex.new@example.com' });
        expect(onClose).toHaveBeenCalled();
      });
    });

    it('does not close if email submission fails', async () => {
      const onSubmit = vi.fn().mockResolvedValue(false);
      const onClose = vi.fn();

      render(
        <ChangeUserEmailModal
          isOpen={true}
          onClose={onClose}
          user={mockUser}
          onSubmit={onSubmit}
        />
      );

      const emailInput = screen.getByLabelText(/New Corporate Email Address/i);
      fireEvent.change(emailInput, { target: { value: 'alex.fail@example.com' } });
      fireEvent.click(screen.getByRole('button', { name: /Send Verification Link/i }));

      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
      });
    });
  });

  describe('AssignRoleModal', () => {
    it('does not render when isOpen is false', () => {
      render(
        <AssignRoleModal
          isOpen={false}
          onClose={vi.fn()}
          user={mockUser}
          assignableRoles={mockRoles}
          onSubmit={vi.fn()}
        />
      );

      expect(screen.queryByText(/Assign Role to/i)).not.toBeInTheDocument();
    });

    it('renders assignable roles in dropdown and disables submit when none selected', () => {
      render(
        <AssignRoleModal
          isOpen={true}
          onClose={vi.fn()}
          user={mockUser}
          assignableRoles={mockRoles}
          onSubmit={vi.fn()}
        />
      );

      expect(screen.getByRole('button', { name: 'Assign Role' })).toBeDisabled();
      const select = screen.getByTestId('assign-role-select');
      expect(select).toHaveTextContent('Manager (MANAGER) — Built-in');
      expect(select).toHaveTextContent('Lead Technician (CUSTOM_TECH) — Custom');
    });

    it('shows empty warning when no roles are assignable', () => {
      render(
        <AssignRoleModal
          isOpen={true}
          onClose={vi.fn()}
          user={mockUser}
          assignableRoles={[]}
          onSubmit={vi.fn()}
        />
      );

      expect(
        screen.getByText(/All available roles in your authority scope are already assigned/i)
      ).toBeInTheDocument();
    });

    it('submits selected role and closes on success', async () => {
      const onSubmit = vi.fn().mockResolvedValue(true);
      const onClose = vi.fn();

      render(
        <AssignRoleModal
          isOpen={true}
          onClose={onClose}
          user={mockUser}
          assignableRoles={mockRoles}
          onSubmit={onSubmit}
        />
      );

      const select = screen.getByTestId('assign-role-select');
      fireEvent.change(select, { target: { value: 'MANAGER' } });

      const submitBtn = screen.getByRole('button', { name: 'Assign Role' });
      expect(submitBtn).not.toBeDisabled();
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalledWith('MANAGER');
        expect(onClose).toHaveBeenCalled();
      });
    });
  });

  describe('AddUserToTeamModal', () => {
    it('does not render when isOpen is false', () => {
      render(
        <AddUserToTeamModal
          isOpen={false}
          onClose={vi.fn()}
          user={mockUser}
          assignableTeams={mockTeams}
          onSubmit={vi.fn()}
        />
      );

      expect(screen.queryByText('Add to Operational Team')).not.toBeInTheDocument();
    });

    it('renders assignable teams and empty state', () => {
      const { rerender } = render(
        <AddUserToTeamModal
          isOpen={true}
          onClose={vi.fn()}
          user={mockUser}
          assignableTeams={mockTeams}
          onSubmit={vi.fn()}
        />
      );

      expect(screen.getByTestId('add-team-select')).toHaveTextContent('Alpha Response (ALPHA)');
      expect(screen.getByRole('button', { name: 'Add Member' })).toBeDisabled();

      rerender(
        <AddUserToTeamModal
          isOpen={true}
          onClose={vi.fn()}
          user={mockUser}
          assignableTeams={[]}
          onSubmit={vi.fn()}
        />
      );

      expect(
        screen.getByText(/User is already a member of all active teams/i)
      ).toBeInTheDocument();
    });

    it('submits selected team and closes on success', async () => {
      const onSubmit = vi.fn().mockResolvedValue(true);
      const onClose = vi.fn();

      render(
        <AddUserToTeamModal
          isOpen={true}
          onClose={onClose}
          user={mockUser}
          assignableTeams={mockTeams}
          onSubmit={onSubmit}
        />
      );

      const select = screen.getByTestId('add-team-select');
      fireEvent.change(select, { target: { value: 'team-alpha' } });

      const submitBtn = screen.getByRole('button', { name: 'Add Member' });
      expect(submitBtn).not.toBeDisabled();
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalledWith('team-alpha');
        expect(onClose).toHaveBeenCalled();
      });
    });
  });
});

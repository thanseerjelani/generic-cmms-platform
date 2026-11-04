import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { UserDetailsHeader } from '@/features/users/components/details/UserDetailsHeader';
import { UserDetailsTabs } from '@/features/users/components/details/UserDetailsTabs';
import { UserOverviewTab } from '@/features/users/components/details/UserOverviewTab';
import { UserPermissionsTab } from '@/features/users/components/details/UserPermissionsTab';
import { UserTeamsTab } from '@/features/users/components/details/UserTeamsTab';
import type {
  Department,
  EmailChangeVerification,
  Team,
  UserDetail,
  UserEffectivePermissions,
} from '@/types/api';

const baseUser: UserDetail = {
  id: 'usr-100',
  user_code: 'USR-000100',
  organization_id: 'org-1',
  email: 'test@example.com',
  full_name: 'Jordan Smith',
  preferred_display_name: 'Jordi',
  mobile_number: '+12025550144',
  employee_id: 'EMP-001',
  department_id: 'dept-eng',
  status: 'ACTIVE',
  force_password_change: false,
  email_verified_at: '2026-01-02T00:00:00Z',
  activated_at: '2026-01-01T00:00:00Z',
  last_login_at: '2026-01-03T00:00:00Z',
  roles: [
    {
      id: 'role-admin',
      code: 'ADMIN',
      name: 'System Administrator',
      description: 'Full administrative access',
      is_system: true,
      is_assignable: true,
    },
    {
      id: 'role-tech',
      code: 'TECH',
      name: 'Technician',
      description: 'Field operations',
      is_system: false,
      is_assignable: true,
    },
  ],
  shift: {
    id: 'shift-1',
    shift_code: 'DAY-A',
    name: 'Day Shift Alpha',
    start_time: '08:00:00',
    end_time: '16:00:00',
    crosses_midnight: false,
    working_days: [1, 2, 3, 4, 5],
  },
  shift_resolution_status: 'DEPARTMENT_SHIFT',
  created_at: '2026-01-01T10:00:00Z',
  updated_at: '2026-01-01T10:00:00Z',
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
];

const mockTeams: Team[] = [
  {
    id: 'team-1',
    organization_id: 'org-1',
    team_code: 'HVAC-01',
    name: 'HVAC Specialists',
    description: 'Heating and cooling division',
    department_id: 'dept-eng',
    team_lead_user_id: 'usr-100', // Jordan is lead
    status: 'ACTIVE',
    member_count: 5,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'team-2',
    organization_id: 'org-1',
    team_code: 'ELEC-02',
    name: 'Electrical Team',
    description: 'Power distribution',
    department_id: 'dept-eng',
    team_lead_user_id: 'usr-999',
    status: 'ACTIVE',
    member_count: 3,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

const mockEffectivePerms: UserEffectivePermissions = {
  user_id: 'usr-100',
  user_code: 'USR-000100',
  roles: baseUser.roles,
  total_permissions: 3,
  modules: ['users', 'assets'],
  permissions: [
    {
      id: 'p-users-read',
      code: 'users.read',
      name: 'View Users',
      description: 'Allows reading user profiles',
      module_code: 'users',
      assignable_to_custom_roles: true,
      granted_by_roles: [
        {
          id: 'role-admin',
          code: 'ADMIN',
          name: 'System Administrator',
          description: null,
          is_system: true,
        },
      ],
    },
    {
      id: 'p-users-create',
      code: 'users.create',
      name: 'Create User',
      description: 'Allows user creation',
      module_code: 'users',
      assignable_to_custom_roles: false,
      granted_by_roles: [
        {
          id: 'role-admin',
          code: 'ADMIN',
          name: 'System Administrator',
          description: null,
          is_system: true,
        },
      ],
    },
    {
      id: 'p-assets-view',
      code: 'assets.view',
      name: 'View Assets',
      description: 'Allows asset inspection',
      module_code: 'assets',
      assignable_to_custom_roles: true,
      granted_by_roles: [
        {
          id: 'role-tech',
          code: 'TECH',
          name: 'Technician',
          description: null,
          is_system: false,
        },
      ],
    },
  ],
};

describe('UserDetailsHeader Component', () => {
  it('renders user identity, tags, codes, and roles', () => {
    render(
      <MemoryRouter>
        <UserDetailsHeader
          user={baseUser}
          isSelf={false}
          canUpdate={true}
          canDeactivate={true}
          onEditProfile={vi.fn()}
          onChangeEmail={vi.fn()}
          onSuspend={vi.fn()}
          onReactivate={vi.fn()}
        />
      </MemoryRouter>
    );

    expect(screen.getByText('Jordi')).toBeInTheDocument();
    expect(screen.getByText('Jordan Smith')).toBeInTheDocument();
    expect(screen.getByText('USR-000100')).toBeInTheDocument();
    expect(screen.getByText('ACTIVE')).toBeInTheDocument();
    expect(screen.getByText('System Administrator')).toBeInTheDocument();
    expect(screen.getByText('Technician')).toBeInTheDocument();
  });

  it('renders Self-Suspension Protected badge when user is current user and active', () => {
    render(
      <MemoryRouter>
        <UserDetailsHeader
          user={baseUser}
          isSelf={true}
          canUpdate={true}
          canDeactivate={true}
          onEditProfile={vi.fn()}
          onChangeEmail={vi.fn()}
          onSuspend={vi.fn()}
          onReactivate={vi.fn()}
        />
      </MemoryRouter>
    );

    expect(screen.getByText(/Self-Suspension Protected/i)).toBeInTheDocument();
    expect(screen.queryByText(/Suspend Account/i)).not.toBeInTheDocument();
  });

  it('renders Suspend Account button for active non-self user and triggers onSuspend', () => {
    const handleSuspend = vi.fn();
    render(
      <MemoryRouter>
        <UserDetailsHeader
          user={baseUser}
          isSelf={false}
          canUpdate={true}
          canDeactivate={true}
          onEditProfile={vi.fn()}
          onChangeEmail={vi.fn()}
          onSuspend={handleSuspend}
          onReactivate={vi.fn()}
        />
      </MemoryRouter>
    );

    const suspendBtn = screen.getByRole('button', { name: /Suspend Account/i });
    expect(suspendBtn).toBeInTheDocument();
    fireEvent.click(suspendBtn);
    expect(handleSuspend).toHaveBeenCalledTimes(1);
  });

  it('renders Reactivate Account button for suspended user and triggers onReactivate', () => {
    const handleReactivate = vi.fn();
    const suspendedUser: UserDetail = { ...baseUser, status: 'SUSPENDED' };

    render(
      <MemoryRouter>
        <UserDetailsHeader
          user={suspendedUser}
          isSelf={false}
          canUpdate={true}
          canDeactivate={true}
          onEditProfile={vi.fn()}
          onChangeEmail={vi.fn()}
          onSuspend={vi.fn()}
          onReactivate={handleReactivate}
        />
      </MemoryRouter>
    );

    const reactivateBtn = screen.getByRole('button', { name: /Reactivate Account/i });
    expect(reactivateBtn).toBeInTheDocument();
    fireEvent.click(reactivateBtn);
    expect(handleReactivate).toHaveBeenCalledTimes(1);
  });
});

describe('UserDetailsTabs Component', () => {
  it('renders all 3 tabs with badges and highlights active tab', () => {
    const handleTabChange = vi.fn();
    render(
      <UserDetailsTabs
        activeTab="overview"
        onTabChange={handleTabChange}
        effectivePermissionCount={42}
        teamCount={3}
      />
    );

    const overviewTab = screen.getByTestId('tab-overview');
    const permissionsTab = screen.getByTestId('tab-permissions');
    const teamsTab = screen.getByTestId('tab-teams');

    expect(overviewTab).toBeInTheDocument();
    expect(permissionsTab).toHaveTextContent('42');
    expect(teamsTab).toHaveTextContent('Team Memberships (3)');

    fireEvent.click(permissionsTab);
    expect(handleTabChange).toHaveBeenCalledWith('permissions');

    fireEvent.click(teamsTab);
    expect(handleTabChange).toHaveBeenCalledWith('teams');
  });
});

describe('UserOverviewTab Component', () => {
  it('renders employee and personal details with operational shift info', () => {
    render(
      <UserOverviewTab
        user={baseUser}
        departments={mockDepartments}
        pendingEmailChange={null}
        canUpdate={true}
        onOpenEmailChangeModal={vi.fn()}
        onResendEmailChange={vi.fn()}
        onCancelEmailChange={vi.fn()}
      />
    );

    expect(screen.getByText('Employee & Personal Info')).toBeInTheDocument();
    expect(screen.getByText('Engineering')).toBeInTheDocument();
    expect(screen.getByText('Day Shift Alpha')).toBeInTheDocument();
    expect(screen.getByText('DAY-A')).toBeInTheDocument();
    expect(screen.getByText('Department Shift')).toBeInTheDocument();
    expect(screen.getByText('Security & Lifecycle State')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
  });

  it('renders pending email verification banner when active', () => {
    const pendingVerification: EmailChangeVerification = {
      id: 'ver-1',
      user_id: 'usr-100',
      new_email: 'newemail@example.com',
      status: 'PENDING',
      expires_at: '2026-01-05T00:00:00Z',
      dev_verification_url: 'http://localhost:3000/verify-email?token=xyz',
      created_at: '2026-01-01T00:00:00Z',
    };

    const handleResend = vi.fn();
    const handleCancel = vi.fn();

    render(
      <UserOverviewTab
        user={baseUser}
        departments={mockDepartments}
        pendingEmailChange={pendingVerification}
        canUpdate={true}
        onOpenEmailChangeModal={vi.fn()}
        onResendEmailChange={handleResend}
        onCancelEmailChange={handleCancel}
      />
    );

    expect(screen.getByText(/Pending Email Change Verification/i)).toBeInTheDocument();
    expect(screen.getByText('newemail@example.com')).toBeInTheDocument();

    const resendBtn = screen.getByRole('button', { name: /Resend Link/i });
    fireEvent.click(resendBtn);
    expect(handleResend).toHaveBeenCalledTimes(1);

    const cancelBtn = screen.getByRole('button', { name: /Cancel Request/i });
    fireEvent.click(cancelBtn);
    expect(handleCancel).toHaveBeenCalledTimes(1);
  });

  it('renders ambiguous shift fallback message when resolution is AMBIGUOUS_DEPARTMENT', () => {
    const ambiguousUser: UserDetail = {
      ...baseUser,
      shift: null,
      shift_resolution_status: 'AMBIGUOUS_DEPARTMENT',
    };

    render(
      <UserOverviewTab
        user={ambiguousUser}
        departments={mockDepartments}
        pendingEmailChange={null}
        canUpdate={true}
        onOpenEmailChangeModal={vi.fn()}
        onResendEmailChange={vi.fn()}
        onCancelEmailChange={vi.fn()}
      />
    );

    expect(
      screen.getByText(/Multiple active shifts are configured for your department/i)
    ).toBeInTheDocument();
  });
});

describe('UserPermissionsTab Component', () => {
  it('renders assigned roles, metrics, and effective permissions provenance matrix', () => {
    const handleAssign = vi.fn();
    const handleRevoke = vi.fn();
    const handleRefresh = vi.fn();

    render(
      <UserPermissionsTab
        user={baseUser}
        effectivePerms={mockEffectivePerms}
        isLoadingPerms={false}
        canAssignRoles={true}
        isSelf={false}
        onOpenAssignRole={handleAssign}
        onOpenRevokeRole={handleRevoke}
        onRefreshMatrix={handleRefresh}
      />
    );

    expect(screen.getByText('Assigned Roles (2)')).toBeInTheDocument();
    expect(screen.getByTestId('assign-role-btn')).toBeInTheDocument();

    // Provenance metrics
    expect(screen.getByText('Total Effective Permissions')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument(); // total_permissions

    // Permissions listed
    expect(screen.getByText('users.read')).toBeInTheDocument();
    expect(screen.getByText('users.create')).toBeInTheDocument();
    expect(screen.getByText('assets.view')).toBeInTheDocument();

    // Revoke button
    const revokeBtns = screen.getAllByRole('button', { name: /Revoke Role/i });
    expect(revokeBtns.length).toBeGreaterThan(0);
    fireEvent.click(revokeBtns[0]);
    expect(handleRevoke).toHaveBeenCalled();

    // Refresh Matrix
    const refreshBtn = screen.getByRole('button', { name: /Refresh Matrix/i });
    fireEvent.click(refreshBtn);
    expect(handleRefresh).toHaveBeenCalledTimes(1);
  });

  it('protects self administrator from revoking built-in ADMIN role', () => {
    render(
      <UserPermissionsTab
        user={baseUser}
        effectivePerms={mockEffectivePerms}
        isLoadingPerms={false}
        canAssignRoles={true}
        isSelf={true}
        onOpenAssignRole={vi.fn()}
        onOpenRevokeRole={vi.fn()}
        onRefreshMatrix={vi.fn()}
      />
    );

    expect(screen.getByText(/Self-Removal Protected/i)).toBeInTheDocument();
  });

  it('filters permissions by search query and module dropdown', () => {
    render(
      <UserPermissionsTab
        user={baseUser}
        effectivePerms={mockEffectivePerms}
        isLoadingPerms={false}
        canAssignRoles={true}
        isSelf={false}
        onOpenAssignRole={vi.fn()}
        onOpenRevokeRole={vi.fn()}
        onRefreshMatrix={vi.fn()}
      />
    );

    const searchInput = screen.getByPlaceholderText(/Filter permissions by code/i);
    fireEvent.change(searchInput, { target: { value: 'assets' } });

    expect(screen.getByText('assets.view')).toBeInTheDocument();
    expect(screen.queryByText('users.read')).not.toBeInTheDocument();
    expect(screen.queryByText('users.create')).not.toBeInTheDocument();
  });
});

describe('UserTeamsTab Component', () => {
  it('renders user teams with Team Lead badge and remove button', () => {
    const handleAddTeam = vi.fn();
    const handleRemoveTeam = vi.fn();

    render(
      <UserTeamsTab
        user={baseUser}
        userTeams={mockTeams}
        isLoadingTeams={false}
        canManageMembers={true}
        onOpenAddTeam={handleAddTeam}
        onOpenRemoveTeam={handleRemoveTeam}
      />
    );

    expect(screen.getByText('Operational Teams (2)')).toBeInTheDocument();
    expect(screen.getByText('HVAC Specialists')).toBeInTheDocument();
    expect(screen.getByText('Team Lead')).toBeInTheDocument(); // Jordan is lead on HVAC-01
    expect(screen.getByText('Electrical Team')).toBeInTheDocument();

    const removeBtns = screen.getAllByRole('button', { name: /Remove/i });
    fireEvent.click(removeBtns[0]);
    expect(handleRemoveTeam).toHaveBeenCalledWith(mockTeams[0]);

    const addTeamBtn = screen.getByRole('button', { name: /Add to Team/i });
    fireEvent.click(addTeamBtn);
    expect(handleAddTeam).toHaveBeenCalledTimes(1);
  });

  it('renders empty message when user has no teams', () => {
    render(
      <UserTeamsTab
        user={baseUser}
        userTeams={[]}
        isLoadingTeams={false}
        canManageMembers={true}
        onOpenAddTeam={vi.fn()}
        onOpenRemoveTeam={vi.fn()}
      />
    );

    expect(
      screen.getByText(/This user is not currently assigned to any operational teams/i)
    ).toBeInTheDocument();
  });
});

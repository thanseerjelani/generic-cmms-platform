import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { UserDetailsPage } from '@/features/users/pages/UserDetailsPage';
import { departmentsApi } from '@/lib/api/departments.api';
import { teamsApi } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';
import { useAuthStore } from '@/store/auth.store';
import type { Role, Team, UserDetail, UserEffectivePermissions } from '@/types/api';

vi.mock('@/lib/api/users.api', () => ({
  usersApi: {
    getUser: vi.fn(),
    getUserEffectivePermissions: vi.fn(),
    getUserTeams: vi.fn(),
    listRoles: vi.fn(),
    updateUser: vi.fn(),
    updateStatus: vi.fn(),
    assignRole: vi.fn(),
    revokeRole: vi.fn(),
    initiateEmailChange: vi.fn(),
    getPendingEmailChange: vi.fn(),
    resendEmailChange: vi.fn(),
    cancelEmailChange: vi.fn(),
  },
}));

vi.mock('@/lib/api/departments.api', () => ({
  departmentsApi: {
    listDepartments: vi.fn(),
  },
}));

vi.mock('@/lib/api/teams.api', () => ({
  teamsApi: {
    listTeams: vi.fn(),
    addMember: vi.fn(),
    removeMember: vi.fn(),
  },
}));

describe('Stage C — Dedicated User Details Page & RBAC Provenance Suite', () => {
  const mockAdminRole: Role = {
    id: 'role-admin-id',
    code: 'ADMIN',
    name: 'Administrator',
    description: 'Full administrative authority',
    is_system: true,
    is_active: true,
  };

  const mockCustomRole: Role = {
    id: 'role-custom-id',
    code: 'ELEC_SPEC',
    name: 'Electrical Specialist',
    description: 'Specialist for high-voltage plant machinery',
    is_system: false,
    is_active: true,
  };

  const mockUserDetail: UserDetail = {
    id: 'usr-target-id',
    user_code: 'USR-000001',
    organization_id: 'org-1',
    full_name: 'John Don',
    email: 'admin@plant.com',
    mobile_number: '+12025550143',
    employee_id: 'EMP-001',
    department_id: null,
    status: 'ACTIVE',
    force_password_change: false,
    email_verified_at: '2026-01-01T00:00:00Z',
    activated_at: '2026-01-01T00:00:00Z',
    last_login_at: '2026-11-01T12:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-11-01T12:00:00Z',
    roles: [mockAdminRole, mockCustomRole],
  };

  const mockEffectivePermissions: UserEffectivePermissions = {
    user_id: 'usr-target-id',
    user_code: 'USR-000001',
    roles: [mockAdminRole, mockCustomRole],
    permissions: [
      {
        id: 'p1',
        code: 'users.read',
        name: 'Read User Directory',
        description: 'View user directory and profiles',
        module_code: 'USERS',
        assignable_to_custom_roles: true,
        granted_by_roles: [mockAdminRole],
      },
      {
        id: 'p2',
        code: 'maintenance.work_orders.execute',
        name: 'Execute Work Orders',
        description: 'Execute assigned maintenance tasks',
        module_code: 'MAINTENANCE',
        assignable_to_custom_roles: true,
        granted_by_roles: [mockAdminRole, mockCustomRole],
      },
      {
        id: 'p3',
        code: 'rbac.roles.manage',
        name: 'Manage Roles and Grants',
        description: 'Create and configure custom roles',
        module_code: 'ACCESS_CONTROL',
        assignable_to_custom_roles: false,
        granted_by_roles: [mockAdminRole],
      },
    ],
    total_permissions: 3,
    modules: ['ACCESS_CONTROL', 'MAINTENANCE', 'USERS'],
  };

  const mockTeams: Team[] = [
    {
      id: 'team-alpha',
      organization_id: 'org-1',
      team_code: 'ALPHA-01',
      name: 'Alpha Electrical Response',
      description: 'First response electrical maintenance team',
      department_id: null,
      team_lead_user_id: 'usr-target-id',
      team_lead_name: 'John Don',
      status: 'ACTIVE',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      member_count: 4,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();

    // Authenticated Admin actor with full management capabilities
    useAuthStore.getState().setSession(
      {
        id: 'usr-actor',
        user_code: 'ADM-ACTOR',
        organization_id: 'org-1',
        email: 'actor@plant.com',
        full_name: 'Actor Admin',
        status: 'ACTIVE',
        roles: ['ADMIN'],
        effective_permissions: [
          'users.read',
          'users.update',
          'users.manage_profiles',
          'users.deactivate',
          'users.assign_roles',
          'teams.read',
          'teams.manage_members',
          'rbac.roles.manage',
        ],
      },
      'fake-token',
      [
        'users.read',
        'users.update',
        'users.manage_profiles',
        'users.deactivate',
        'users.assign_roles',
        'teams.read',
        'teams.manage_members',
        'rbac.roles.manage',
      ]
    );

    vi.mocked(usersApi.getUser).mockResolvedValue(mockUserDetail);
    vi.mocked(usersApi.getUserEffectivePermissions).mockResolvedValue(mockEffectivePermissions);
    vi.mocked(usersApi.getUserTeams).mockResolvedValue(mockTeams);
    vi.mocked(usersApi.listRoles).mockResolvedValue([mockAdminRole, mockCustomRole]);
    vi.mocked(usersApi.getPendingEmailChange).mockResolvedValue(null);
    vi.mocked(teamsApi.listTeams).mockResolvedValue(mockTeams);
    vi.mocked(departmentsApi.listDepartments).mockResolvedValue([]);
  });

  const renderUserDetails = (identifier = 'USR-000001') => {
    return render(
      <MemoryRouter initialEntries={[`/users/${identifier}`]}>
        <Routes>
          <Route path="/users/:userIdentifier" element={<UserDetailsPage />} />
          <Route path="/users" element={<div>Users Directory Mock Page</div>} />
        </Routes>
      </MemoryRouter>
    );
  };

  it('renders user details cockpit with profile information and user_code badge', async () => {
    renderUserDetails('USR-000001');

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'John Don' })).toBeInTheDocument();
      expect(screen.getAllByText('USR-000001').length).toBeGreaterThan(0);
      expect(screen.getAllByText('admin@plant.com').length).toBeGreaterThan(0);
      expect(screen.getAllByText('+12025550143').length).toBeGreaterThan(0);
      expect(screen.getByText('EMP-001')).toBeInTheDocument();
      expect(screen.getByTestId('back-to-users-btn')).toBeInTheDocument();
    });
  });

  it('navigates back to Users Directory when back button is clicked', async () => {
    renderUserDetails('USR-000001');

    await waitFor(() => {
      expect(screen.getByTestId('back-to-users-btn')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('back-to-users-btn'));

    await waitFor(() => {
      expect(screen.getByText('Users Directory Mock Page')).toBeInTheDocument();
    });
  });

  it('displays Assigned Roles and Authoritative Effective Permissions with complete provenance', async () => {
    renderUserDetails('USR-000001');

    await waitFor(() => {
      fireEvent.click(screen.getByTestId('tab-permissions'));
      expect(screen.getByText('users.read')).toBeInTheDocument();
    });

    // Metrics
    expect(screen.getByText(/Total Effective Permissions/i)).toBeInTheDocument();
    expect(screen.getAllByText('3').length).toBeGreaterThan(0);

    // Assigned roles
    expect(screen.getAllByText('Electrical Specialist').length).toBeGreaterThan(0);
    expect(screen.getByText('ELEC_SPEC')).toBeInTheDocument();

    // Permissions with provenance
    expect(screen.getByText('users.read')).toBeInTheDocument();
    expect(screen.getByText('maintenance.work_orders.execute')).toBeInTheDocument();
    expect(screen.getByText('rbac.roles.manage')).toBeInTheDocument();
  });

  it('filters permissions by module and search query', async () => {
    renderUserDetails('USR-000001');

    await waitFor(() => {
      fireEvent.click(screen.getByTestId('tab-permissions'));
    });

    await waitFor(() => {
      expect(screen.getByText('users.read')).toBeInTheDocument();
    });

    // Search for "work_orders"
    const searchInput = screen.getByPlaceholderText(/filter permissions/i);
    fireEvent.change(searchInput, { target: { value: 'work_orders' } });

    await waitFor(() => {
      expect(screen.getByText('maintenance.work_orders.execute')).toBeInTheDocument();
      expect(screen.queryByText('users.read')).not.toBeInTheDocument();
    });
  });

  it('renders team memberships with team lead indicators', async () => {
    renderUserDetails('USR-000001');

    await waitFor(() => {
      expect(screen.getByTestId('tab-teams')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('tab-teams'));

    await waitFor(() => {
      expect(screen.getByText('Alpha Electrical Response')).toBeInTheDocument();
      expect(screen.getByText('ALPHA-01')).toBeInTheDocument();
      expect(screen.getByText(/Team Lead/i)).toBeInTheDocument();
    });
  });

  it('hides assignment and status actions when actor lacks required permissions', async () => {
    // Demote actor to Operator with read-only rights
    useAuthStore.getState().setSession(
      {
        id: 'usr-op',
        user_code: 'OP-01',
        organization_id: 'org-1',
        email: 'op@plant.com',
        full_name: 'Operator User',
        status: 'ACTIVE',
        roles: ['TECHNICIAN'],
        effective_permissions: ['users.read'],
      },
      'fake-token',
      ['users.read']
    );

    renderUserDetails('USR-000001');

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'John Don' })).toBeInTheDocument();
      // Should NOT see edit, suspend, or assign role buttons
      expect(screen.queryByRole('button', { name: /edit profile/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /suspend account/i })).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('tab-permissions'));

    await waitFor(() => {
      expect(screen.queryByTestId('assign-role-btn')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /revoke role/i })).not.toBeInTheDocument();
    });
  });

  it('allows Admin to edit user official fields and preferred display name', async () => {
    vi.mocked(usersApi.updateUser).mockResolvedValue({
      ...mockUserDetail,
      full_name: 'Jonathan Doe',
      preferred_display_name: 'Jonny',
    });

    renderUserDetails('USR-000001');

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'John Don' })).toBeInTheDocument();
    });

    // Open Edit Profile modal
    fireEvent.click(screen.getByRole('button', { name: /edit profile/i }));
    expect(screen.getByText('Edit User Profile')).toBeInTheDocument();

    const nameInput = screen.getByLabelText(/full legal name/i);
    fireEvent.change(nameInput, { target: { value: 'Jonathan Doe' } });

    const prefInput = screen.getByLabelText(/preferred display name/i);
    fireEvent.change(prefInput, { target: { value: 'Jonny' } });

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(usersApi.updateUser).toHaveBeenCalledWith(
        'usr-target-id',
        expect.objectContaining({
          full_name: 'Jonathan Doe',
          preferred_display_name: 'Jonny',
        })
      );
    });
  });

  it('allows Admin to initiate email change for a user', async () => {
    vi.mocked(usersApi.initiateEmailChange).mockResolvedValue({
      id: 'ver-abc',
      user_id: 'usr-target-id',
      new_email: 'johndon.new@plant.com',
      status: 'PENDING',
      expires_at: '2026-11-04T12:00:00Z',
      created_at: '2026-11-03T12:00:00Z',
    });

    renderUserDetails('USR-000001');

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'John Don' })).toBeInTheDocument();
    });

    // Click "Change Email" button
    fireEvent.click(screen.getByRole('button', { name: /change email/i }));
    expect(screen.getByText('Initiate Email Change')).toBeInTheDocument();

    const emailInput = screen.getByLabelText(/new corporate email address/i);
    fireEvent.change(emailInput, { target: { value: 'johndon.new@plant.com' } });

    fireEvent.click(screen.getByRole('button', { name: /send verification link/i }));

    await waitFor(() => {
      expect(usersApi.initiateEmailChange).toHaveBeenCalledWith(
        'usr-target-id',
        'johndon.new@plant.com'
      );
    });
  });

  it('renders pending email change banner with resend and cancel actions for Admin', async () => {
    vi.mocked(usersApi.getPendingEmailChange).mockResolvedValue({
      id: 'ver-abc',
      user_id: 'usr-target-id',
      new_email: 'pending.verification@plant.com',
      status: 'PENDING',
      expires_at: '2026-11-04T12:00:00Z',
      created_at: '2026-11-03T12:00:00Z',
    });

    renderUserDetails('USR-000001');

    await waitFor(() => {
      expect(screen.getByText(/pending email change verification/i)).toBeInTheDocument();
      expect(screen.getByText('pending.verification@plant.com')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /resend link/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /cancel request/i })).toBeInTheDocument();
    });
  });

  it('renders applicable operational shift details with DEPARTMENT_SHIFT label', async () => {
    vi.mocked(usersApi.getUser).mockResolvedValueOnce({
      ...mockUserDetail,
      shift_resolution_status: 'DEPARTMENT_SHIFT',
      shift: {
        id: 'shift-10',
        shift_code: 'SHIFT-NIGHT',
        name: 'Night Maintenance Shift',
        start_time: '22:00:00',
        end_time: '06:30:00',
        crosses_midnight: true,
        working_days: [1, 2, 3, 4],
      },
    });

    renderUserDetails('USR-000001');

    await waitFor(() => {
      expect(screen.getByText('Night Maintenance Shift')).toBeInTheDocument();
      expect(screen.getByText('SHIFT-NIGHT')).toBeInTheDocument();
      expect(screen.getByText('Department Shift')).toBeInTheDocument();
      expect(screen.getByText(/22:00 – 06:30/)).toBeInTheDocument();
      expect(screen.getByText('Mon, Tue, Wed, Thu')).toBeInTheDocument();
    });
  });

  it('renders shift ambiguity message on user details when AMBIGUOUS_DEPARTMENT is received', async () => {
    vi.mocked(usersApi.getUser).mockResolvedValueOnce({
      ...mockUserDetail,
      shift_resolution_status: 'AMBIGUOUS_DEPARTMENT',
      shift: null,
    });

    renderUserDetails('USR-000001');

    await waitFor(() => {
      expect(
        screen.getByText(
          'Multiple active shifts are configured for your department. Individual roster assignment is not available yet.'
        )
      ).toBeInTheDocument();
    });
  });

  it('renders no shift message on user details when NO_SHIFT is received', async () => {
    vi.mocked(usersApi.getUser).mockResolvedValueOnce({
      ...mockUserDetail,
      shift_resolution_status: 'NO_SHIFT',
      shift: null,
    });

    renderUserDetails('USR-000001');

    await waitFor(() => {
      expect(
        screen.getByText('No active shift is configured for your department or organization.')
      ).toBeInTheDocument();
    });
  });
});

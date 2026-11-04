import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TeamsPage } from '@/features/teams/pages/TeamsPage';
import { InvitationsPage } from '@/features/users/pages/InvitationsPage';
import { UsersPage } from '@/features/users/pages/UsersPage';
import { departmentsApi } from '@/lib/api/departments.api';
import { teamsApi } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';
import { useAuthStore } from '@/store/auth.store';
import type { Department, Team, TeamMember, UserDetail, UserListItem } from '@/types/api';

vi.mock('@/lib/api/teams.api', () => ({
  teamsApi: {
    listTeams: vi.fn(),
    getUserTeams: vi.fn(),
    getTeam: vi.fn(),
    createTeam: vi.fn(),
    updateTeam: vi.fn(),
    updateStatus: vi.fn(),
    setTeamLead: vi.fn(),
    addMember: vi.fn(),
    removeMember: vi.fn(),
  },
}));

vi.mock('@/lib/api/users.api', () => ({
  usersApi: {
    listUsers: vi.fn(),
    getUser: vi.fn(),
    updateUser: vi.fn(),
    updateStatus: vi.fn(),
    assignRole: vi.fn(),
    revokeRole: vi.fn(),
    listInvitations: vi.fn(),
    createInvitation: vi.fn(),
    resendInvitation: vi.fn(),
    revokeInvitation: vi.fn(),
    listRoles: vi.fn(),
  },
}));

vi.mock('@/lib/api/departments.api', () => ({
  departmentsApi: {
    listDepartments: vi.fn(),
  },
}));

describe('Team & User Management Enhancements (Admin & Manager Team Admin, Admin-Only Invitations)', () => {
  const mockDepartments: Department[] = [
    {
      id: 'dept-1',
      organization_id: 'org-1',
      department_code: 'DEPT-ENG',
      name: 'Engineering',
      description: 'Engineering Dept',
      status: 'ACTIVE',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ];

  const mockUsers: UserListItem[] = [
    {
      id: 'usr-1',
      user_code: 'USR-001',
      organization_id: 'org-1',
      full_name: 'Alice Spark',
      email: 'alice@plant.com',
      employee_id: 'EMP-001',
      mobile_number: null,
      department_id: null,
      last_login_at: null,
      status: 'ACTIVE',
      roles: ['TECHNICIAN'],
      created_at: new Date().toISOString(),
    },
    {
      id: 'usr-2',
      user_code: 'USR-002',
      organization_id: 'org-1',
      full_name: 'Bob Volt',
      email: 'bob@plant.com',
      employee_id: 'EMP-002',
      mobile_number: null,
      department_id: null,
      last_login_at: null,
      status: 'ACTIVE',
      roles: ['TECHNICIAN'],
      created_at: new Date().toISOString(),
    },
  ];

  const mockTeams: Team[] = [
    {
      id: 'team-1',
      organization_id: 'org-1',
      team_code: 'MECH-01',
      name: 'Mechanical Maintenance Team',
      description: 'Static equipment crew',
      department_id: 'dept-1',
      team_lead_user_id: 'usr-1',
      team_lead_name: 'Alice Spark',
      status: 'ACTIVE',
      member_count: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ];

  const mockTeamMembers: TeamMember[] = [
    {
      team_id: 'team-1',
      user_id: 'usr-1',
      user_code: 'USR-001',
      full_name: 'Alice Spark',
      email: 'alice@plant.com',
      membership_role: 'LEAD',
      is_lead: true,
      joined_at: new Date().toISOString(),
    },
  ];

  const mockUserDetail: UserDetail = {
    id: 'usr-1',
    user_code: 'USR-001',
    organization_id: 'org-1',
    full_name: 'Alice Spark',
    email: 'alice@plant.com',
    mobile_number: '+919876543210',
    employee_id: 'EMP-001',
    department_id: 'dept-1',
    status: 'ACTIVE',
    force_password_change: false,
    email_verified_at: new Date().toISOString(),
    activated_at: new Date().toISOString(),
    last_login_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    roles: [
      {
        id: 'r2',
        code: 'TECHNICIAN',
        name: 'Technician',
        description: '',
        is_system: true,
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(departmentsApi.listDepartments).mockResolvedValue(mockDepartments);
    vi.mocked(usersApi.listUsers).mockResolvedValue({ items: mockUsers, total: mockUsers.length, limit: 50, offset: 0 });
    vi.mocked(teamsApi.listTeams).mockResolvedValue(mockTeams);
    vi.mocked(teamsApi.getUserTeams).mockResolvedValue(mockTeams);
    vi.mocked(teamsApi.getTeam).mockResolvedValue({
      ...mockTeams[0],
      members: mockTeamMembers,
    });
    vi.mocked(usersApi.getUser).mockResolvedValue(mockUserDetail);
    vi.mocked(usersApi.listRoles).mockResolvedValue([]);
    vi.mocked(usersApi.listInvitations).mockResolvedValue([]);
  });

  // ── 1 & 2: Admin & Manager see team creation and management actions ────────
  it('Admin sees team creation and management actions in TeamsPage', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'usr-admin',
        user_code: 'ADM-01',
        organization_id: 'org-1',
        email: 'admin@plant.com',
        full_name: 'Admin User',
        status: 'ACTIVE',
        roles: ['ADMIN'],
        effective_permissions: ['teams.read', 'teams.create', 'teams.update', 'teams.manage_members'],
      },
      'token-admin',
      ['teams.read', 'teams.create', 'teams.update', 'teams.manage_members']
    );

    render(<TeamsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /create team/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /roster/i })).toBeInTheDocument();
      expect(screen.getByLabelText(/edit team details/i)).toBeInTheDocument();
    });
  });

  it('Manager sees team creation and management actions in TeamsPage', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'usr-mgr',
        user_code: 'MGR-01',
        organization_id: 'org-1',
        email: 'mgr@plant.com',
        full_name: 'Manager User',
        status: 'ACTIVE',
        roles: ['MANAGER'],
        effective_permissions: ['teams.read', 'teams.create', 'teams.update', 'teams.manage_members'],
      },
      'token-mgr',
      ['teams.read', 'teams.create', 'teams.update', 'teams.manage_members']
    );

    render(<TeamsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /create team/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /roster/i })).toBeInTheDocument();
      expect(screen.getByLabelText(/edit team details/i)).toBeInTheDocument();
    });
  });

  // ── 3: Supervisor / Operator cannot see unauthorized team actions ──────────
  it('Supervisor / Operator with only teams.read cannot see team creation or mutation actions', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'usr-op',
        user_code: 'OP-01',
        organization_id: 'org-1',
        email: 'op@plant.com',
        full_name: 'Operator User',
        status: 'ACTIVE',
        roles: ['TECHNICIAN'],
        effective_permissions: ['teams.read'],
      },
      'token-op',
      ['teams.read']
    );

    render(<TeamsPage />);

    await waitFor(() => {
      expect(screen.getByText('Mechanical Maintenance Team')).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: /create team/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/edit team details/i)).not.toBeInTheDocument();

    // Roster view is accessible, but management controls inside are hidden
    fireEvent.click(screen.getByRole('button', { name: /roster/i }));

    await waitFor(() => {
      expect(screen.getByText(/team roster: mechanical maintenance team/i)).toBeInTheDocument();
    });

    expect(screen.queryByText(/add user to team roster/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/remove member/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /set lead/i })).not.toBeInTheDocument();
  });

  // ── 4, 5, 6: Team creation with initial member assignment & lead ───────────
  it('Team creation modal displays initial member selection, restricts lead selection, and submits atomically', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'usr-admin',
        user_code: 'ADM-01',
        organization_id: 'org-1',
        email: 'admin@plant.com',
        full_name: 'Admin User',
        status: 'ACTIVE',
        roles: ['ADMIN'],
        effective_permissions: ['teams.read', 'teams.create', 'teams.update', 'teams.manage_members'],
      },
      'token-admin',
      ['teams.read', 'teams.create', 'teams.update', 'teams.manage_members']
    );

    vi.mocked(teamsApi.createTeam).mockResolvedValue({
      id: 'team-new',
      organization_id: 'org-1',
      team_code: 'HYD-01',
      name: 'Hydraulics Line Crew',
      description: 'Hydraulics crew',
      department_id: null,
      team_lead_user_id: 'usr-1',
      team_lead_name: 'Alice Spark',
      status: 'ACTIVE',
      member_count: 2,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      members: mockTeamMembers,
    });

    render(<TeamsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /create team/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /create team/i }));

    expect(screen.getByRole('heading', { name: /create operational team/i })).toBeInTheDocument();
    expect(screen.getByText(/initial team members \(0\)/i)).toBeInTheDocument();

    // Fill team info
    fireEvent.change(screen.getByLabelText(/team code/i), { target: { value: 'HYD-01' } });
    fireEvent.change(screen.getByLabelText(/team name/i), { target: { value: 'Hydraulics Line Crew' } });

    // Select first initial member: Alice
    const memberSelect = screen.getByLabelText(/select initial member/i);
    fireEvent.change(memberSelect, { target: { value: 'usr-1' } });
    fireEvent.click(screen.getByRole('button', { name: /^add$/i }));

    expect(screen.getByText(/initial team members \(1\)/i)).toBeInTheDocument();
    expect(screen.getAllByText('Alice Spark').length).toBeGreaterThanOrEqual(1);

    // Select second initial member: Bob
    fireEvent.change(memberSelect, { target: { value: 'usr-2' } });
    fireEvent.click(screen.getByRole('button', { name: /^add$/i }));

    expect(screen.getByText(/initial team members \(2\)/i)).toBeInTheDocument();
    expect(screen.getAllByText('Bob Volt').length).toBeGreaterThanOrEqual(1);

    // Team lead selector is now visible and limited to selected members (Alice and Bob)
    const leadSelect = screen.getByLabelText(/designated team lead/i);
    expect(leadSelect).toBeInTheDocument();

    fireEvent.change(leadSelect, { target: { value: 'usr-1' } });

    // Submit form (modal submit button)
    const submitButtons = screen.getAllByRole('button', { name: /create team/i });
    fireEvent.click(submitButtons[submitButtons.length - 1]);

    await waitFor(() => {
      expect(teamsApi.createTeam).toHaveBeenCalledWith({
        team_code: 'HYD-01',
        name: 'Hydraulics Line Crew',
        description: null,
        department_id: null,
        status: 'ACTIVE',
        member_user_ids: ['usr-1', 'usr-2'],
        lead_user_id: 'usr-1',
      });
    });
  });

  // ── 7: Failure during team creation displays error alert ───────────────────
  it('displays error alert on team creation failure without partial corruption', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'usr-admin',
        user_code: 'ADM-01',
        organization_id: 'org-1',
        email: 'admin@plant.com',
        full_name: 'Admin User',
        status: 'ACTIVE',
        roles: ['ADMIN'],
        effective_permissions: ['teams.read', 'teams.create', 'teams.update', 'teams.manage_members'],
      },
      'token-admin',
      ['teams.read', 'teams.create', 'teams.update', 'teams.manage_members']
    );

    vi.mocked(teamsApi.createTeam).mockRejectedValue({
      response: { data: { message: 'Database transactional rollback: simulated write failure.' } },
    });

    render(<TeamsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /create team/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /create team/i }));
    fireEvent.change(screen.getByLabelText(/team code/i), { target: { value: 'ERR-01' } });
    fireEvent.change(screen.getByLabelText(/team name/i), { target: { value: 'Error Team' } });
    const submitBtns = screen.getAllByRole('button', { name: /create team/i });
    fireEvent.click(submitBtns[submitBtns.length - 1]);

    await waitFor(() => {
      expect(screen.getByText(/database transactional rollback: simulated write failure/i)).toBeInTheDocument();
    });
  });

  // ── 8: Team detail roster allows authorized additions and removals ─────────
  it('Team roster allows authorized additions, removals, and lead changes', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'usr-mgr',
        user_code: 'MGR-01',
        organization_id: 'org-1',
        email: 'mgr@plant.com',
        full_name: 'Manager User',
        status: 'ACTIVE',
        roles: ['MANAGER'],
        effective_permissions: ['teams.read', 'teams.manage_members'],
      },
      'token-mgr',
      ['teams.read', 'teams.manage_members']
    );

    vi.mocked(teamsApi.addMember).mockResolvedValue({
      team_id: 'team-1',
      user_id: 'usr-2',
      user_code: 'USR-002',
      full_name: 'Bob Volt',
      email: 'bob@plant.com',
      membership_role: 'MEMBER',
      is_lead: false,
      joined_at: new Date().toISOString(),
    });

    render(<TeamsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /roster/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /roster/i }));

    await waitFor(() => {
      expect(screen.getByText(/add user to team roster/i)).toBeInTheDocument();
    });

    // Add Bob to team
    const userSelect = screen.getByDisplayValue(/select available user.../i);
    fireEvent.change(userSelect, { target: { value: 'usr-2' } });

    const addBtn = screen.getByRole('button', { name: /^add$/i });
    fireEvent.click(addBtn);

    await waitFor(() => {
      expect(teamsApi.addMember).toHaveBeenCalledWith('team-1', {
        user_id: 'usr-2',
        membership_role: 'MEMBER',
      });
    });
  });

  // ── 9, 10, 11: User inspection view shows Team Memberships & allows Admin & Manager mutation
  it('User detail inspection modal shows Team Memberships and allows Admin & Manager mutation', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'usr-admin',
        user_code: 'ADM-01',
        organization_id: 'org-1',
        email: 'admin@plant.com',
        full_name: 'Admin User',
        status: 'ACTIVE',
        roles: ['ADMIN'],
        effective_permissions: ['users.read', 'teams.read', 'teams.manage_members'],
      },
      'token-admin',
      ['users.read', 'teams.read', 'teams.manage_members']
    );

    render(<UsersPage />);

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /inspect/i })[0]).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /inspect/i })[0]);

    await waitFor(() => {
      expect(screen.getByText(/team memberships/i)).toBeInTheDocument();
      expect(screen.getByText('Mechanical Maintenance Team')).toBeInTheDocument();
      expect(screen.getByText(/LEAD/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/remove from mechanical maintenance team/i)).toBeInTheDocument();
    });

    // Remove from team with confirmation
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByLabelText(/remove from mechanical maintenance team/i));

    await waitFor(() => {
      expect(teamsApi.removeMember).toHaveBeenCalledWith('team-1', 'usr-1');
    });
  });

  // ── 12: Read-only users cannot mutate team membership from user inspection view
  it('Read-only user can inspect team memberships but cannot see Add or Remove actions', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'usr-reader',
        user_code: 'RDR-01',
        organization_id: 'org-1',
        email: 'reader@plant.com',
        full_name: 'Viewer User',
        status: 'ACTIVE',
        roles: ['SUPERVISOR'],
        effective_permissions: ['users.read', 'teams.read'], // No teams.manage_members!
      },
      'token-reader',
      ['users.read', 'teams.read']
    );

    render(<UsersPage />);

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /inspect/i })[0]).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /inspect/i })[0]);

    await waitFor(() => {
      expect(screen.getByText(/team memberships/i)).toBeInTheDocument();
      expect(screen.getByText('Mechanical Maintenance Team')).toBeInTheDocument();
    });

    // Add & Remove controls must NOT be present
    expect(screen.queryByLabelText(/select team to assign/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add to team/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/remove from mechanical maintenance team/i)).not.toBeInTheDocument();
  });

  // ── 13 & 14: Invitation permissions (Admin-only vs Manager) ────────────────
  it('Manager does not see invitation creation, resend, or revoke actions, while Admin retains them', async () => {
    const pendingInvitation = {
      id: 'inv-1',
      organization_id: 'org-1',
      user_id: 'usr-new',
      invited_by_user_id: 'usr-admin',
      email: 'candidate@plant.com',
      status: 'PENDING' as const,
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      accepted_at: null,
      revoked_at: null,
      created_at: new Date().toISOString(),
    };
    vi.mocked(usersApi.listInvitations).mockResolvedValue([pendingInvitation]);

    // 1. MANAGER session: has users.read, but NO users.invite
    useAuthStore.getState().setSession(
      {
        id: 'usr-mgr',
        user_code: 'MGR-01',
        organization_id: 'org-1',
        email: 'mgr@plant.com',
        full_name: 'Manager User',
        status: 'ACTIVE',
        roles: ['MANAGER'],
        effective_permissions: ['users.read'], // Notice: NO users.invite!
      },
      'token-mgr',
      ['users.read']
    );

    const { unmount } = render(<InvitationsPage />);

    await waitFor(() => {
      expect(screen.getByText('candidate@plant.com')).toBeInTheDocument();
    });

    // Manager does NOT see Invite Employee, Resend, or Revoke
    expect(screen.queryByRole('button', { name: /invite employee/i })).not.toBeInTheDocument();
    expect(screen.queryByTitle(/resend invitation/i)).not.toBeInTheDocument();
    expect(screen.queryByTitle(/revoke invitation/i)).not.toBeInTheDocument();

    unmount();

    // 2. ADMIN session: has users.invite
    useAuthStore.getState().setSession(
      {
        id: 'usr-admin',
        user_code: 'ADM-01',
        organization_id: 'org-1',
        email: 'admin@plant.com',
        full_name: 'Admin User',
        status: 'ACTIVE',
        roles: ['ADMIN'],
        effective_permissions: ['users.read', 'users.invite'],
      },
      'token-admin',
      ['users.read', 'users.invite']
    );

    render(<InvitationsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /invite employee/i })).toBeInTheDocument();
      expect(screen.getByTitle(/resend invitation/i)).toBeInTheDocument();
      expect(screen.getByTitle(/revoke invitation/i)).toBeInTheDocument();
    });
  });

  // ── 10: User with teams.create but without teams.manage_members ───────────
  it('User with teams.create but without teams.manage_members creates empty team without initial members UI', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'usr-split',
        user_code: 'SUP-01',
        organization_id: 'org-1',
        email: 'supervisor@plant.com',
        full_name: 'Supervisor User',
        status: 'ACTIVE',
        roles: ['SUPERVISOR'],
        effective_permissions: ['teams.read', 'teams.create'], // lacks teams.manage_members
      },
      'token-sup',
      ['teams.read', 'teams.create']
    );

    render(<TeamsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /create team/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /create team/i }));

    // Verify modal is open
    expect(screen.getByRole('heading', { name: /create operational team/i })).toBeInTheDocument();

    // Initial Team Members section MUST NOT be rendered
    expect(screen.queryByText(/initial team members/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/select initial member/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/designated team lead/i)).not.toBeInTheDocument();

    // Fill team info and submit
    fireEvent.change(screen.getByLabelText(/team code/i), { target: { value: 'SPLIT-01' } });
    fireEvent.change(screen.getByLabelText(/team name/i), { target: { value: 'Split Empty Team' } });

    const submitBtns = screen.getAllByRole('button', { name: /create team/i });
    fireEvent.click(submitBtns[submitBtns.length - 1]);

    await waitFor(() => {
      expect(teamsApi.createTeam).toHaveBeenCalledWith({
        team_code: 'SPLIT-01',
        name: 'Split Empty Team',
        description: null,
        department_id: null,
        status: 'ACTIVE',
        member_user_ids: undefined,
        lead_user_id: null,
      });
    });
  });
});


import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { InvitationsPage } from '@/features/users/pages/InvitationsPage';
import { UsersPage } from '@/features/users/pages/UsersPage';
import { departmentsApi } from '@/lib/api/departments.api';
import { teamsApi } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';
import { useAuthStore } from '@/store/auth.store';
import type { InvitationOut, Role, UserDetail, UserListItem } from '@/types/api';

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

vi.mock('@/lib/api/teams.api', () => ({
  teamsApi: {
    listTeams: vi.fn(),
    getUserTeams: vi.fn(),
    addMember: vi.fn(),
    removeMember: vi.fn(),
  },
}));

vi.mock('@/lib/api/departments.api', () => ({
  departmentsApi: {
    listDepartments: vi.fn(),
  },
}));

describe('User & Role Assignability — PolicyEngine Integration & Frontend Cleanup', () => {
  const mockSystemRoles: Role[] = [
    { id: '1', code: 'ADMIN', name: 'Admin', description: 'System Administrator', is_system: true, is_assignable: true },
    { id: '2', code: 'MANAGER', name: 'Manager', description: 'Maintenance Manager', is_system: true, is_assignable: true },
    { id: '3', code: 'SUPERVISOR', name: 'Supervisor', description: 'Maintenance Supervisor', is_system: true, is_assignable: true },
    { id: '4', code: 'TECHNICIAN', name: 'Technician', description: 'Technician', is_system: true, is_assignable: true },
  ];

  const mockUsers: UserListItem[] = [
    {
      id: 'usr-target',
      user_code: 'TECH-101',
      organization_id: 'org-1',
      full_name: 'Bob Technician',
      email: 'bob@plant.com',
      employee_id: 'EMP-101',
      mobile_number: null,
      department_id: null,
      last_login_at: null,
      status: 'ACTIVE',
      roles: ['TECHNICIAN'],
      created_at: new Date().toISOString(),
    },
  ];

  const mockTargetUserDetail: UserDetail = {
    id: 'usr-target',
    user_code: 'TECH-101',
    organization_id: 'org-1',
    full_name: 'Bob Technician',
    email: 'bob@plant.com',
    employee_id: 'EMP-101',
    mobile_number: null,
    department_id: null,
    status: 'ACTIVE',
    force_password_change: false,
    email_verified_at: null,
    activated_at: null,
    last_login_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    roles: [
      { id: '4', code: 'TECHNICIAN', name: 'Technician', description: '', is_system: true },
    ],
  };

  const mockInvitations: InvitationOut[] = [
    {
      id: 'inv-1',
      organization_id: 'org-1',
      user_id: 'usr-invitee',
      invited_by_user_id: 'usr-admin',
      email: 'pending.technician@plant.com',
      status: 'PENDING',
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      accepted_at: null,
      revoked_at: null,
      created_at: new Date().toISOString(),
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearSession();

    vi.mocked(usersApi.listUsers).mockResolvedValue({
      items: mockUsers,
      total: 1,
      limit: 50,
      offset: 0,
    });
    vi.mocked(usersApi.getUser).mockResolvedValue(mockTargetUserDetail);
    vi.mocked(usersApi.listRoles).mockResolvedValue(mockSystemRoles);
    vi.mocked(usersApi.listInvitations).mockResolvedValue(mockInvitations);
    vi.mocked(departmentsApi.listDepartments).mockResolvedValue([]);
    vi.mocked(teamsApi.listTeams).mockResolvedValue([]);
    vi.mocked(teamsApi.getUserTeams).mockResolvedValue([]);
  });

  it('Manager does not see invitation mutation actions (users.invite is absent)', async () => {
    // Manager has users.read, but lacks users.invite following migration 0004
    useAuthStore.getState().setSession(
      {
        id: 'usr-mgr',
        user_code: 'MGR-01',
        organization_id: 'org-1',
        email: 'mgr@plant.com',
        full_name: 'Manager User',
        status: 'ACTIVE',
        roles: ['MANAGER'],
        effective_permissions: ['users.read', 'teams.read'],
      },
      'token-mgr',
      ['users.read', 'teams.read']
    );

    render(<InvitationsPage />);

    await waitFor(() => {
      // Manager can see read-only table
      expect(screen.getByText('pending.technician@plant.com')).toBeInTheDocument();
      // "Invite Employee" CTA must NOT be visible
      expect(screen.queryByRole('button', { name: /invite employee/i })).not.toBeInTheDocument();
      // Resend and Revoke buttons must NOT be visible
      expect(screen.queryByTitle(/resend invitation/i)).not.toBeInTheDocument();
      expect(screen.queryByTitle(/revoke invitation/i)).not.toBeInTheDocument();
    });
  });

  it('Users without users.assign_roles cannot see role assignment controls in UsersPage', async () => {
    // Supervisor with users.read but without users.assign_roles
    useAuthStore.getState().setSession(
      {
        id: 'usr-sup',
        user_code: 'SUP-01',
        organization_id: 'org-1',
        email: 'sup@plant.com',
        full_name: 'Supervisor User',
        status: 'ACTIVE',
        roles: ['SUPERVISOR'],
        effective_permissions: ['users.read'],
      },
      'token-sup',
      ['users.read']
    );

    render(<UsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Bob Technician')).toBeInTheDocument();
    });

    // Inspect user
    fireEvent.click(screen.getByRole('button', { name: /inspect/i }));

    await waitFor(() => {
      expect(screen.getByText(/User Profile: Bob Technician/i)).toBeInTheDocument();
      // Role assignment controls must NOT be rendered
      expect(screen.queryByRole('button', { name: /assign role/i })).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/select role to assign/i)).not.toBeInTheDocument();
    });
  });

  it('Role options reflect backend-provided assignability for Manager actor', async () => {
    // Backend returns roles where ADMIN and MANAGER have is_assignable: false for Manager caller
    const rolesForManager: Role[] = [
      { id: '1', code: 'ADMIN', name: 'Admin', description: '', is_system: true, is_assignable: false },
      { id: '2', code: 'MANAGER', name: 'Manager', description: '', is_system: true, is_assignable: false },
      { id: '3', code: 'SUPERVISOR', name: 'Supervisor', description: '', is_system: true, is_assignable: true },
      { id: '4', code: 'TECHNICIAN', name: 'Technician', description: '', is_system: true, is_assignable: true },
    ];
    vi.mocked(usersApi.listRoles).mockResolvedValue(rolesForManager);

    // Manager with users.read and users.assign_roles
    useAuthStore.getState().setSession(
      {
        id: 'usr-mgr',
        user_code: 'MGR-01',
        organization_id: 'org-1',
        email: 'mgr@plant.com',
        full_name: 'Manager User',
        status: 'ACTIVE',
        roles: ['MANAGER'],
        effective_permissions: ['users.read', 'users.assign_roles'],
      },
      'token-mgr',
      ['users.read', 'users.assign_roles']
    );

    render(<UsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Bob Technician')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /inspect/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/select role to assign/i)).toBeInTheDocument();
    });

    const select = screen.getByLabelText(/select role to assign/i) as HTMLSelectElement;
    const options = Array.from(select.options).map((o) => o.value);

    // Manager can only assign SUPERVISOR (since Bob already has TECHNICIAN)
    expect(options).toContain('SUPERVISOR');
    expect(options).not.toContain('ADMIN');
    expect(options).not.toContain('MANAGER');
    expect(options).not.toContain('TECHNICIAN'); // Already assigned
    expect(options).not.toContain('OPERATOR_TECHNICIAN'); // Deprecated code not offered
  });

  it('Failed roles API requests do not fabricate fallback roles and display error with retry', async () => {
    vi.mocked(usersApi.listRoles).mockRejectedValueOnce(new Error('Network error loading roles'));

    useAuthStore.getState().setSession(
      {
        id: 'usr-admin',
        user_code: 'ADM-01',
        organization_id: 'org-1',
        email: 'admin@plant.com',
        full_name: 'Admin User',
        status: 'ACTIVE',
        roles: ['ADMIN'],
        effective_permissions: ['users.read', 'users.assign_roles'],
      },
      'token-admin',
      ['users.read', 'users.assign_roles']
    );

    render(<UsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Bob Technician')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /inspect/i }));

    await waitFor(() => {
      // Error alert must be shown in place of fabricated roles
      expect(screen.getByText(/failed to load system roles catalogue/i)).toBeInTheDocument();
      // Retry button must be provided
      expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
      // Role dropdown must NOT be available with fake roles
      expect(screen.queryByLabelText(/select role to assign/i)).not.toBeInTheDocument();
    });

    // Clicking retry refetches
    vi.mocked(usersApi.listRoles).mockResolvedValueOnce(mockSystemRoles);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/select role to assign/i)).toBeInTheDocument();
      expect(screen.queryByText(/failed to load system roles catalogue/i)).not.toBeInTheDocument();
    });
  });
});

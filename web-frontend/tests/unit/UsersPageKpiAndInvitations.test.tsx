import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { UsersPage } from '@/features/users/pages/UsersPage';
import { usersApi } from '@/lib/api/users.api';
import { useAuthStore } from '@/store/auth.store';
import type { InvitationOut, UserListItem } from '@/types/api';

vi.mock('@/lib/api/users.api', () => ({
  usersApi: {
    listUsers: vi.fn(),
    listInvitations: vi.fn(),
    listRoles: vi.fn(),
    resendInvitation: vi.fn(),
    revokeInvitation: vi.fn(),
  },
}));

vi.mock('@/lib/api/teams.api', () => ({
  teamsApi: {
    listTeams: vi.fn(),
    getUserTeams: vi.fn(),
  },
}));

const users: UserListItem[] = [
  {
    id: 'usr-active',
    user_code: 'USR-001',
    organization_id: 'org-1',
    full_name: 'Active Tech',
    email: 'active@plant.com',
    employee_id: 'EMP-001',
    mobile_number: null,
    last_login_at: null,
    status: 'ACTIVE',
    roles: ['TECHNICIAN'],
    created_at: new Date().toISOString(),
  },
  {
    id: 'usr-suspended',
    user_code: 'USR-002',
    organization_id: 'org-1',
    full_name: 'Suspended Tech',
    email: 'suspended@plant.com',
    employee_id: 'EMP-002',
    mobile_number: null,
    last_login_at: null,
    status: 'SUSPENDED',
    roles: ['TECHNICIAN'],
    created_at: new Date().toISOString(),
  },
  {
    id: 'usr-invited',
    user_code: 'USR-003',
    organization_id: 'org-1',
    full_name: 'Invited Tech',
    email: 'invited@plant.com',
    employee_id: 'EMP-003',
    mobile_number: null,
    last_login_at: null,
    status: 'INVITED',
    roles: ['TECHNICIAN'],
    created_at: new Date().toISOString(),
  },
];

const invitations: InvitationOut[] = [
  {
    id: 'inv-pending',
    organization_id: 'org-1',
    user_id: 'usr-invited',
    invited_by_user_id: 'usr-admin',
    email: 'invited@plant.com',
    full_name: 'Invited Tech',
    roles: ['TECHNICIAN'],
    status: 'PENDING',
    expires_at: new Date(Date.now() + 86400000).toISOString(),
    accepted_at: null,
    revoked_at: null,
    created_at: new Date().toISOString(),
  },
  {
    id: 'inv-resent',
    organization_id: 'org-1',
    user_id: 'usr-invited',
    invited_by_user_id: 'usr-admin',
    email: 'invited@plant.com',
    full_name: 'Invited Tech',
    roles: ['TECHNICIAN'],
    status: 'RESENT',
    expires_at: new Date(Date.now() + 86400000).toISOString(),
    accepted_at: null,
    revoked_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
  },
];

describe('Users page KPI cards and invitation statuses', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(usersApi.listUsers).mockResolvedValue({
      items: users,
      total: users.length,
      limit: 100,
      offset: 0,
    });
    vi.mocked(usersApi.listInvitations).mockResolvedValue(invitations);
    vi.mocked(usersApi.listRoles).mockResolvedValue([]);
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
  });

  it('counts suspended users as inactive and invited users as pending invitations', async () => {
    render(
      <MemoryRouter>
        <UsersPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Active Tech')).toBeInTheDocument();
    });

    const inactiveCard = screen.getByRole('button', { name: /inactive users/i });
    const pendingCard = screen.getByRole('button', { name: /pending invitations/i });
    expect(inactiveCard).toHaveTextContent('1');
    expect(pendingCard).toHaveTextContent('1');

    fireEvent.click(inactiveCard);
    expect(screen.getByText('Suspended Tech')).toBeInTheDocument();
    expect(screen.queryByText('Invited Tech')).not.toBeInTheDocument();
    expect(screen.queryByText('Active Tech')).not.toBeInTheDocument();

    fireEvent.click(pendingCard);
    expect(screen.getByText('Invited Tech')).toBeInTheDocument();
    expect(screen.queryByText('Suspended Tech')).not.toBeInTheDocument();
    expect(screen.queryByText('Active Tech')).not.toBeInTheDocument();
  });

  it('shows RESENT on superseded invitation rows', async () => {
    render(
      <MemoryRouter>
        <UsersPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Active Tech')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: /invitations/i }));
    expect(screen.getByText('RESENT')).toBeInTheDocument();
    expect(screen.getByText('PENDING')).toBeInTheDocument();
  });
});

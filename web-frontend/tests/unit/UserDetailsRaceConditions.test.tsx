import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { UserDetailsPage } from '@/features/users/pages/UserDetailsPage';
import { departmentsApi } from '@/lib/api/departments.api';
import { teamsApi } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';
import { useAuthStore } from '@/store/auth.store';
import { useUIStore } from '@/store/ui.store';
import type { CurrentUser, Team, UserDetail, UserEffectivePermissions } from '@/types/api';

vi.mock('@/lib/api/users.api');
vi.mock('@/lib/api/departments.api');
vi.mock('@/lib/api/teams.api');

function TestNavigationHarness() {
  const navigate = useNavigate();
  return (
    <div>
      <button type="button" onClick={() => navigate('/users')}>
        Nav to Users List
      </button>
      <button type="button" onClick={() => navigate('/users/USR-000001')}>
        Nav to User 1
      </button>
      <button type="button" onClick={() => navigate('/users/USR-000002')}>
        Nav to User 2
      </button>
      <Routes>
        <Route path="/users" element={<div>Users Directory List</div>} />
        <Route path="/users/:userIdentifier" element={<UserDetailsPage />} />
      </Routes>
    </div>
  );
}

const mockAdminUser: CurrentUser = {
  id: 'usr-admin',
  user_code: 'USR-ADMIN',
  email: 'admin@cmms.com',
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

const userOne: UserDetail = {
  id: 'usr-1',
  user_code: 'USR-000001',
  organization_id: 'org-1',
  email: 'user1@example.com',
  full_name: 'Alice First',
  preferred_display_name: 'Alice',
  mobile_number: null,
  employee_id: 'EMP-01',
  department_id: null,
  status: 'ACTIVE',
  force_password_change: false,
  email_verified_at: '2026-01-01T00:00:00Z',
  activated_at: '2026-01-01T00:00:00Z',
  last_login_at: null,
  roles: [],
  shift: null,
  shift_resolution_status: 'NO_SHIFT',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const userTwo: UserDetail = {
  id: 'usr-2',
  user_code: 'USR-000002',
  organization_id: 'org-1',
  email: 'user2@example.com',
  full_name: 'Bob Second',
  preferred_display_name: 'Bob',
  mobile_number: null,
  employee_id: 'EMP-02',
  department_id: null,
  status: 'ACTIVE',
  force_password_change: false,
  email_verified_at: '2026-01-01T00:00:00Z',
  activated_at: '2026-01-01T00:00:00Z',
  last_login_at: null,
  roles: [],
  shift: null,
  shift_resolution_status: 'NO_SHIFT',
  created_at: '2026-01-02T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
};

const userOneTeams: Team[] = [
  {
    id: 'team-alpha',
    organization_id: 'org-1',
    team_code: 'ALPHA',
    name: 'Team Alpha (User 1)',
    description: null,
    department_id: null,
    team_lead_user_id: null,
    status: 'ACTIVE',
    member_count: 2,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

const userTwoTeams: Team[] = [
  {
    id: 'team-beta',
    organization_id: 'org-1',
    team_code: 'BETA',
    name: 'Team Beta (User 2)',
    description: null,
    department_id: null,
    team_lead_user_id: null,
    status: 'ACTIVE',
    member_count: 5,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

const userOnePerms: UserEffectivePermissions = {
  user_id: 'usr-1',
  user_code: 'USR-000001',
  roles: [],
  total_permissions: 1,
  modules: ['users'],
  permissions: [
    {
      id: 'p-1',
      code: 'users.read',
      name: 'User 1 Specific Permission',
      description: null,
      module_code: 'users',
      assignable_to_custom_roles: true,
      granted_by_roles: [],
    },
  ],
};

const userTwoPerms: UserEffectivePermissions = {
  user_id: 'usr-2',
  user_code: 'USR-000002',
  roles: [],
  total_permissions: 1,
  modules: ['assets'],
  permissions: [
    {
      id: 'p-2',
      code: 'assets.read',
      name: 'User 2 Specific Permission',
      description: null,
      module_code: 'assets',
      assignable_to_custom_roles: true,
      granted_by_roles: [],
    },
  ],
};

describe('Targeted Audit — Request Race Conditions & Stale Overwrite Protection', () => {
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

  it('Scenario 1: loads user data successfully on initial page load under React StrictMode replay', async () => {
    vi.mocked(usersApi.getUser).mockResolvedValue(userOne);
    vi.mocked(usersApi.getUserEffectivePermissions).mockResolvedValue(userOnePerms);
    vi.mocked(usersApi.getUserTeams).mockResolvedValue(userOneTeams);

    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/users/USR-000001']}>
          <TestNavigationHarness />
        </MemoryRouter>
      </StrictMode>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Alice' })).toBeInTheDocument();
      expect(screen.getAllByText('USR-000001').length).toBeGreaterThan(0);
    });
  });

  it('ensures an older, slow user API request cannot overwrite a newer user response when navigating', async () => {
    // 1. User 1 request will be deferred (slow network)
    let resolveUserOne: (val: UserDetail) => void = () => {};
    const userOnePromise = new Promise<UserDetail>((resolve) => {
      resolveUserOne = resolve;
    });

    vi.mocked(usersApi.getUser).mockImplementation((id: string) => {
      if (id === 'USR-000001') return userOnePromise;
      if (id === 'USR-000002') return Promise.resolve(userTwo);
      return Promise.reject(new Error('Unknown user'));
    });

    vi.mocked(usersApi.getUserEffectivePermissions).mockResolvedValue(userTwoPerms);
    vi.mocked(usersApi.getUserTeams).mockResolvedValue(userTwoTeams);

    // Initial render at /users/USR-000001
    render(
      <MemoryRouter initialEntries={['/users/USR-000001']}>
        <TestNavigationHarness />
      </MemoryRouter>
    );

    // User 1 is currently loading...
    expect(screen.getByText(/Loading user profile and authorizations/i)).toBeInTheDocument();

    // 2. User quickly navigates to /users/USR-000002
    fireEvent.click(screen.getByRole('button', { name: 'Nav to User 2' }));

    // 3. User 2 completes first
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Bob' })).toBeInTheDocument();
      expect(screen.getAllByText('USR-000002').length).toBeGreaterThan(0);
    });

    // 4. User 1's slow response finally arrives
    resolveUserOne(userOne);

    // Wait a tick for any microtasks to process
    await new Promise((r) => setTimeout(r, 50));

    // 5. Verification: Current display MUST NOT be overwritten by User 1!
    expect(screen.getByRole('heading', { level: 1, name: 'Bob' })).toBeInTheDocument();
    expect(screen.getAllByText('USR-000002').length).toBeGreaterThan(0);
    expect(screen.queryByText('Alice')).not.toBeInTheDocument();
    expect(screen.queryByText('USR-000001')).not.toBeInTheDocument();
  });

  it('ensures older permissions and team responses cannot be committed to a different user', async () => {
    let resolvePermsOne: (val: UserEffectivePermissions) => void = () => {};
    const permsOnePromise = new Promise<UserEffectivePermissions>((resolve) => {
      resolvePermsOne = resolve;
    });

    let resolveTeamsOne: (val: Team[]) => void = () => {};
    const teamsOnePromise = new Promise<Team[]>((resolve) => {
      resolveTeamsOne = resolve;
    });

    vi.mocked(usersApi.getUser).mockImplementation((id: string) => {
      if (id === 'USR-000001') return Promise.resolve(userOne);
      if (id === 'USR-000002') return Promise.resolve(userTwo);
      return Promise.reject(new Error('Unknown user'));
    });

    vi.mocked(usersApi.getUserEffectivePermissions).mockImplementation((id: string) => {
      if (id === 'USR-000001') return permsOnePromise;
      if (id === 'USR-000002') return Promise.resolve(userTwoPerms);
      return Promise.resolve({
        user_id: id,
        user_code: id,
        roles: [],
        total_permissions: 0,
        modules: [],
        permissions: [],
      });
    });

    vi.mocked(usersApi.getUserTeams).mockImplementation((id: string) => {
      if (id === 'USR-000001') return teamsOnePromise;
      if (id === 'USR-000002') return Promise.resolve(userTwoTeams);
      return Promise.resolve([]);
    });

    // Start on User 1
    render(
      <MemoryRouter initialEntries={['/users/USR-000001']}>
        <TestNavigationHarness />
      </MemoryRouter>
    );

    // Switch route to User 2 before User 1 perms and teams resolve
    fireEvent.click(screen.getByRole('button', { name: 'Nav to User 2' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Bob' })).toBeInTheDocument();
    });

    // Switch to teams tab: should display User 2's teams (Team Beta)
    fireEvent.click(screen.getByTestId('tab-teams'));
    await waitFor(() => {
      expect(screen.getByText('Team Beta (User 2)')).toBeInTheDocument();
    });

    // Now User 1's slow responses resolve
    resolvePermsOne(userOnePerms);
    resolveTeamsOne(userOneTeams);

    await new Promise((r) => setTimeout(r, 50));

    // Stale teams from User 1 must NOT overwrite User 2's teams
    expect(screen.getByText('Team Beta (User 2)')).toBeInTheDocument();
    expect(screen.queryByText('Team Alpha (User 1)')).not.toBeInTheDocument();

    // Check permissions tab
    fireEvent.click(screen.getByTestId('tab-permissions'));
    await waitFor(() => {
      expect(screen.getByText('User 2 Specific Permission')).toBeInTheDocument();
      expect(screen.queryByText('User 1 Specific Permission')).not.toBeInTheDocument();
    });
  });

  it('ensures an older failed request does not overwrite a newer successful user view with an error alert', async () => {
    let rejectUserOne: (err: unknown) => void = () => {};
    const userOnePromise = new Promise<UserDetail>((_, reject) => {
      rejectUserOne = reject;
    });

    vi.mocked(usersApi.getUser).mockImplementation((id: string) => {
      if (id === 'USR-000001') return userOnePromise;
      if (id === 'USR-000002') return Promise.resolve(userTwo);
      return Promise.reject(new Error('Not found'));
    });

    render(
      <MemoryRouter initialEntries={['/users/USR-000001']}>
        <TestNavigationHarness />
      </MemoryRouter>
    );

    // Navigate to User 2 before User 1 rejects
    fireEvent.click(screen.getByRole('button', { name: 'Nav to User 2' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Bob' })).toBeInTheDocument();
    });

    // Reject User 1's request
    rejectUserOne({
      response: { data: { message: 'User USR-000001 does not exist in database.' } },
    });

    await new Promise((r) => setTimeout(r, 50));

    // The error from User 1 must be discarded; User 2 remains displayed
    expect(screen.getByRole('heading', { level: 1, name: 'Bob' })).toBeInTheDocument();
    expect(screen.queryByText(/User Not Found/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText('User USR-000001 does not exist in database.')
    ).not.toBeInTheDocument();
  });

  it('correctly transitions loading states and updates data when navigating between public IDs', async () => {
    vi.mocked(usersApi.getUser).mockImplementation((id: string) => {
      if (id === 'USR-000001') return Promise.resolve(userOne);
      if (id === 'USR-000002') return Promise.resolve(userTwo);
      return Promise.reject(new Error('Not found'));
    });

    render(
      <MemoryRouter initialEntries={['/users/USR-000001']}>
        <TestNavigationHarness />
      </MemoryRouter>
    );

    // Initial user 1 loads
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Alice' })).toBeInTheDocument();
    });

    // Navigate to user 2
    fireEvent.click(screen.getByRole('button', { name: 'Nav to User 2' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Bob' })).toBeInTheDocument();
    });

    // Navigate back to user 1
    fireEvent.click(screen.getByRole('button', { name: 'Nav to User 1' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Alice' })).toBeInTheDocument();
    });
  });

  it('ensures unmounting while requests are pending discards all responses and prevents global breadcrumb updates', async () => {
    // Clear any prior breadcrumb labels
    useUIStore.setState({ breadcrumbLabels: {} });

    let resolveUser: (val: UserDetail) => void = () => {};
    const pendingUserPromise = new Promise<UserDetail>((resolve) => {
      resolveUser = resolve;
    });

    let resolvePerms: (val: UserEffectivePermissions) => void = () => {};
    const pendingPermsPromise = new Promise<UserEffectivePermissions>((resolve) => {
      resolvePerms = resolve;
    });

    let resolveTeams: (val: Team[]) => void = () => {};
    const pendingTeamsPromise = new Promise<Team[]>((resolve) => {
      resolveTeams = resolve;
    });

    vi.mocked(usersApi.getUser).mockReturnValueOnce(pendingUserPromise);
    vi.mocked(usersApi.getUserEffectivePermissions).mockReturnValueOnce(pendingPermsPromise);
    vi.mocked(usersApi.getUserTeams).mockReturnValueOnce(pendingTeamsPromise);

    render(
      <MemoryRouter initialEntries={['/users/USR-000001']}>
        <TestNavigationHarness />
      </MemoryRouter>
    );

    // Initial state: page is loading user
    expect(screen.getByText(/Loading user profile and authorizations/i)).toBeInTheDocument();

    // Navigate away from User Details entirely to /users
    fireEvent.click(screen.getByRole('button', { name: 'Nav to Users List' }));

    // UserDetailsPage is now unmounted
    await waitFor(() => {
      expect(screen.getByText('Users Directory List')).toBeInTheDocument();
      expect(screen.queryByTestId('user-details-page')).not.toBeInTheDocument();
    });

    // Now resolve all 3 pending requests after unmount
    resolveUser(userOne);
    resolvePerms(userOnePerms);
    resolveTeams(userOneTeams);

    await new Promise((r) => setTimeout(r, 50));

    // Assert: Global breadcrumbs MUST NOT be updated for the unmounted user
    expect(useUIStore.getState().breadcrumbLabels['USR-000001']).toBeUndefined();

    // Users Directory view remains undisturbed
    expect(screen.getByText('Users Directory List')).toBeInTheDocument();
    expect(screen.queryByText('Alice')).not.toBeInTheDocument();
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter, MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { UserProfileMenu } from '@/components/navigation/UserProfileMenu';
import { ProfilePage } from '@/features/profile/pages/ProfilePage';
import { departmentsApi } from '@/lib/api/departments.api';
import { usersApi } from '@/lib/api/users.api';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { useAuthStore } from '@/store/auth.store';
import type { CurrentUser, MyProfile, UserEffectivePermissions } from '@/types/api';

vi.mock('@/lib/api/users.api', () => ({
  usersApi: {
    getMyProfile: vi.fn(),
    getMyEffectivePermissions: vi.fn(),
    updateMyProfile: vi.fn(),
    updateUser: vi.fn(),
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

describe('Enhancement 1: Universal My Profile Page (/profile)', () => {
  const mockProfile: MyProfile = {
    id: 'usr-101',
    user_code: 'USR-000101',
    full_name: 'Marcus Vance',
    email: 'marcus.vance@plant.acme.com',
    mobile_number: '+14155552671',
    employee_id: 'EMP-9821',
    status: 'ACTIVE',
    force_password_change: false,
    email_verified_at: '2026-01-10T08:00:00Z',
    activated_at: '2026-01-10T08:00:00Z',
    last_login_at: '2026-11-03T09:30:00Z',
    created_at: '2026-01-10T08:00:00Z',
    updated_at: '2026-11-03T09:30:00Z',
    organization: {
      id: 'org-1',
      organization_code: 'ORG-ACME',
      name: 'Acme Global Manufacturing Ltd.',
    },
    department: {
      id: 'dept-1',
      department_code: 'MAINT-PLANT',
      name: 'Plant Maintenance',
    },
    teams: [
      {
        id: 'team-1',
        team_code: 'TEAM-ALPHA',
        name: 'Rapid Response Alpha',
        membership_role: 'LEAD',
        is_team_lead: true,
        joined_at: '2026-01-15T09:00:00Z',
      },
    ],
    roles: [
      {
        id: 'r-1',
        code: 'TECHNICIAN',
        name: 'Technician',
        description: 'Frontline maintenance execution',
        is_system: true,
        is_active: true,
      },
      {
        id: 'r-2',
        code: 'CALIBRATION_SPECIALIST',
        name: 'Calibration Specialist',
        description: 'Precision instrument verification',
        is_system: false,
        is_active: true,
        organization_id: 'org-1',
      },
    ],
  };

  const mockPermissions: UserEffectivePermissions = {
    user_id: 'usr-101',
    user_code: 'USR-000101',
    roles: [
      {
        id: 'r-1',
        code: 'TECHNICIAN',
        name: 'Technician',
        description: 'Frontline maintenance execution',
        is_system: true,
        is_active: true,
      },
      {
        id: 'r-2',
        code: 'CALIBRATION_SPECIALIST',
        name: 'Calibration Specialist',
        description: 'Precision instrument verification',
        is_system: false,
        is_active: true,
        organization_id: 'org-1',
      },
    ],
    permissions: [
      {
        id: 'p-1',
        code: 'work_orders.read',
        name: 'View work orders',
        description: 'Read assigned operational work orders',
        module_code: 'WORK_ORDERS',
        assignable_to_custom_roles: true,
        granted_by_roles: [
          {
            id: 'r-1',
            code: 'TECHNICIAN',
            name: 'Technician',
            description: 'Standard plant operator role',
            is_system: true,
            is_active: true,
          },
          {
            id: 'r-2',
            code: 'CALIBRATION_SPECIALIST',
            name: 'Calibration Specialist',
            description: 'Specialized calibration role',
            is_system: false,
            is_active: true,
          },
        ],
      },
      {
        id: 'p-2',
        code: 'assets.read',
        name: 'View plant assets',
        description: 'View equipment hierarchy and telemetry',
        module_code: 'ASSETS',
        assignable_to_custom_roles: true,
        granted_by_roles: [
          {
            id: 'r-2',
            code: 'CALIBRATION_SPECIALIST',
            name: 'Calibration Specialist',
            description: 'Specialized calibration role',
            is_system: false,
            is_active: true,
          },
        ],
      },
    ],
    total_permissions: 2,
    modules: ['WORK_ORDERS', 'ASSETS'],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().setSession(
      {
        id: 'usr-101',
        user_code: 'USR-000101',
        organization_id: 'org-1',
        email: 'marcus.vance@plant.acme.com',
        full_name: 'Marcus Vance',
        status: 'ACTIVE',
        roles: ['TECHNICIAN', 'CALIBRATION_SPECIALIST'],
        effective_permissions: ['work_orders.read', 'assets.read'], // No users.read or rbac.roles.manage
      },
      'token-101',
      ['work_orders.read', 'assets.read']
    );

    vi.mocked(usersApi.getMyProfile).mockResolvedValue(mockProfile);
    vi.mocked(usersApi.getMyEffectivePermissions).mockResolvedValue(mockPermissions);
    vi.mocked(usersApi.getPendingEmailChange).mockResolvedValue(null);
    vi.mocked(departmentsApi.listDepartments).mockResolvedValue([]);
  });

  it('renders My Profile without requiring users.read or administrative permissions', async () => {
    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'My Profile' })).toBeInTheDocument();
      expect(screen.getByText('Marcus Vance')).toBeInTheDocument();
      expect(screen.getAllByText('marcus.vance@plant.acme.com')[0]).toBeInTheDocument();
      expect(screen.getAllByText('+14155552671')[0]).toBeInTheDocument();
      expect(screen.getAllByText('ACTIVE')[0]).toBeInTheDocument();
    });

    // Verifies self-profile API was queried without passing any foreign user ID
    expect(usersApi.getMyProfile).toHaveBeenCalledTimes(1);
    expect(usersApi.getMyEffectivePermissions).toHaveBeenCalledTimes(1);
  });

  it('renders Organization & Work Information including department, employee ID, and team lead badge', async () => {
    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'My Profile' })).toBeInTheDocument();
      expect(screen.getByText('Marcus Vance')).toBeInTheDocument();
    });

    // Department + Employee ID live on Profile Overview
    expect(screen.getByText('Plant Maintenance')).toBeInTheDocument();
    expect(screen.getByText(/MAINT-PLANT/i)).toBeInTheDocument();
    expect(screen.getByText('EMP-9821')).toBeInTheDocument();

    // Click "Organization & Work" tab
    fireEvent.click(screen.getByRole('button', { name: /organization & work/i }));

    expect(screen.getAllByText('Acme Global Manufacturing Ltd.')[0]).toBeInTheDocument();
    expect(screen.getByText(/ORG-ACME/i)).toBeInTheDocument();

    // Team membership and Lead status
    expect(screen.getByText('Rapid Response Alpha')).toBeInTheDocument();
    expect(screen.getByText('TEAM-ALPHA')).toBeInTheDocument();
    expect(screen.getByText('Lead')).toBeInTheDocument();
  });

  it('renders Roles & Effective Permissions with dynamic module grouping and source role provenance', async () => {
    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'My Profile' })).toBeInTheDocument();
    expect(screen.getByText('Marcus Vance')).toBeInTheDocument();
    });

    // Click "Roles & Effective Permissions" tab
    fireEvent.click(screen.getByRole('button', { name: /roles & effective permissions/i }));

    // Assigned roles distinction: System vs Custom
    expect(screen.getByText('System')).toBeInTheDocument();
    expect(screen.getByText('Custom')).toBeInTheDocument();
    expect(screen.getAllByText('Calibration Specialist')[0]).toBeInTheDocument();

    // Module grouping
    expect(screen.getAllByText('WORK_ORDERS')[0]).toBeInTheDocument();
    expect(screen.getAllByText('ASSETS')[0]).toBeInTheDocument();

    // Shared permission displaying multiple granting source roles
    expect(screen.getByText('work_orders.read')).toBeInTheDocument();
    const woRow = screen.getByText('work_orders.read').closest('.hover\\:bg-muted\\/10');
    expect(woRow).toHaveTextContent('Technician');
    expect(woRow).toHaveTextContent('Calibration Specialist');

    // Single source permission
    expect(screen.getByText('assets.read')).toBeInTheDocument();
  });

  it('filters permissions dynamically by search query and module selection', async () => {
    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'My Profile' })).toBeInTheDocument();
    expect(screen.getByText('Marcus Vance')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /roles & effective permissions/i }));

    const searchInput = await screen.findByPlaceholderText(/search permissions/i);
    fireEvent.change(searchInput, { target: { value: 'assets' } });

    expect(screen.getByText('assets.read')).toBeInTheDocument();
    expect(screen.queryByText('work_orders.read')).not.toBeInTheDocument();

    // Clear search and filter by module
    fireEvent.change(searchInput, { target: { value: '' } });
    const moduleSelect = screen.getByRole('combobox');
    fireEvent.change(moduleSelect, { target: { value: 'WORK_ORDERS' } });

    expect(screen.getByText('work_orders.read')).toBeInTheDocument();
    expect(screen.queryByText('assets.read')).not.toBeInTheDocument();
  });

  it('renders Account Security without exposing password hashes or tokens', async () => {
    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'My Profile' })).toBeInTheDocument();
    expect(screen.getByText('Marcus Vance')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /account security/i }));

    expect(screen.getByText('Login Identity')).toBeInTheDocument();
    expect(screen.getAllByText('marcus.vance@plant.acme.com')[0]).toBeInTheDocument();
    expect(screen.getByText(/NIST SP 800-63B/i)).toBeInTheDocument();

    // Verify sensitive secrets are never displayed
    expect(screen.queryByText(/argon2/i)).toBeInTheDocument(); // Educational standard mention
    expect(screen.queryByText(/\$argon2id\$/i)).not.toBeInTheDocument(); // Real hash absent
    expect(screen.queryByText(/token-101/i)).not.toBeInTheDocument(); // Access token absent
  });

  it('displays clear error and retry mechanism when backend self-profile retrieval fails', async () => {
    vi.mocked(usersApi.getMyProfile).mockRejectedValueOnce(new Error('Network error'));

    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/profile unavailable/i)).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: /retry loading/i })).toBeInTheDocument();

    // Mock successful recovery
    vi.mocked(usersApi.getMyProfile).mockResolvedValueOnce(mockProfile);
    fireEvent.click(screen.getByRole('button', { name: /retry loading/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'My Profile' })).toBeInTheDocument();
    expect(screen.getByText('Marcus Vance')).toBeInTheDocument();
    });
  });

  it('UserProfileMenu displays My Profile link for all roles', () => {
    const mockUser: CurrentUser = {
      id: 'usr-tech-1',
      user_code: 'USR-000004',
      email: 'tech@plant.com',
      full_name: 'Bob Technician',
      roles: ['TECHNICIAN'],
      organization_id: 'org-1',
      status: 'ACTIVE',
    };

    render(
      <BrowserRouter>
        <UserProfileMenu user={mockUser} onLogout={vi.fn()} />
      </BrowserRouter>
    );

    // Open menu
    fireEvent.click(screen.getByLabelText(/user account menu/i));

    expect(screen.getByText('My Account')).toBeInTheDocument();
    expect(screen.getByText('tech@plant.com')).toBeInTheDocument();
    expect(screen.getByText('Technician')).toBeInTheDocument();

    const myProfileLink = screen.getByRole('menuitem', { name: /my profile/i });
    expect(myProfileLink).toBeInTheDocument();
    expect(myProfileLink).toHaveAttribute('href', '/profile');
    expect(screen.getByRole('menuitem', { name: /sign out/i })).toBeInTheDocument();
  });

  it('UserProfileMenu My Profile remains available for authorized admins', () => {
    useAuthStore.getState().setSession(
      {
        id: 'usr-admin-1',
        user_code: 'USR-000001',
        email: 'admin@plant.com',
        full_name: 'John Admin',
        roles: ['ADMIN'],
        organization_id: 'org-1',
        status: 'ACTIVE',
        effective_permissions: ['organization.profile.read'],
      },
      'token-admin',
      ['organization.profile.read']
    );

    render(
      <BrowserRouter>
        <UserProfileMenu user={useAuthStore.getState().user} onLogout={vi.fn()} />
      </BrowserRouter>
    );

    fireEvent.click(screen.getByLabelText(/user account menu/i));

    expect(screen.getByRole('menuitem', { name: /my profile/i })).toHaveAttribute(
      'href',
      '/profile',
    );
    expect(screen.getByText('Admin')).toBeInTheDocument();
  });

  it('redirects unauthenticated users attempting to access /profile to /login', () => {
    useAuthStore.getState().clearSession();

    render(
      <MemoryRouter initialEntries={['/profile']}>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route path="/profile" element={<ProfilePage />} />
          </Route>
          <Route path="/login" element={<div>Login Page Displayed</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText('Login Page Displayed')).toBeInTheDocument();
  });

  it('allows ordinary users to self-edit preferred display name', async () => {
    vi.mocked(usersApi.updateMyProfile).mockResolvedValue({
      ...mockProfile,
      preferred_display_name: 'Marc',
    });

    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'My Profile' })).toBeInTheDocument();
    expect(screen.getByText('Marcus Vance')).toBeInTheDocument();
    });

    const editBtn = screen.getByRole('button', { name: /edit profile/i });
    expect(editBtn).toBeInTheDocument();
    fireEvent.click(editBtn);

    const input = screen.getByLabelText(/preferred display name/i);
    fireEvent.change(input, { target: { value: 'Marc' } });

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(usersApi.updateMyProfile).toHaveBeenCalledWith({
        preferred_display_name: 'Marc',
      });
    });
  });

  it('prohibits ordinary users from editing official fields or initiating email changes', async () => {
    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'My Profile' })).toBeInTheDocument();
    expect(screen.getByText('Marcus Vance')).toBeInTheDocument();
    });

    // Ordinary user does NOT have users.manage_profiles
    expect(screen.queryByRole('button', { name: /initiate email change/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /change corporate email/i })).not.toBeInTheDocument();
  });

  it('renders pending email change banner when a verification is in progress', async () => {
    vi.mocked(usersApi.getPendingEmailChange).mockResolvedValue({
      id: 'ver-123',
      user_id: 'usr-101',
      new_email: 'marcus.new@plant.acme.com',
      status: 'PENDING',
      expires_at: '2026-11-04T12:00:00Z',
      created_at: '2026-11-03T12:00:00Z',
    });

    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/pending email change/i)).toBeInTheDocument();
      expect(screen.getByText('marcus.new@plant.acme.com')).toBeInTheDocument();
    });
  });

  it('renders applicable operational shift with DEPARTMENT_SHIFT badge', async () => {
    vi.mocked(usersApi.getMyProfile).mockResolvedValueOnce({
      ...mockProfile,
      shift_resolution_status: 'DEPARTMENT_SHIFT',
      shift: {
        id: 'shift-1',
        shift_code: 'SHIFT-MORNING',
        name: 'Morning Operational Shift',
        start_time: '06:00:00',
        end_time: '14:30:00',
        crosses_midnight: false,
        working_days: [1, 2, 3, 4, 5],
      },
    });

    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Morning Operational Shift')).toBeInTheDocument();
      expect(screen.getByText('SHIFT-MORNING')).toBeInTheDocument();
      expect(screen.getByText('Department Shift')).toBeInTheDocument();
      expect(screen.getByText(/06:00 – 14:30/)).toBeInTheDocument();
      expect(screen.getByText('Mon, Tue, Wed, Thu, Fri')).toBeInTheDocument();
    });

    // Switch to Organization & Work tab
    fireEvent.click(screen.getByRole('button', { name: /organization & work/i }));
    expect(screen.getAllByText('Department Shift').length).toBeGreaterThanOrEqual(1);
  });

  it('renders ORGANIZATION_DEFAULT badge for organization-level shift', async () => {
    vi.mocked(usersApi.getMyProfile).mockResolvedValueOnce({
      ...mockProfile,
      shift_resolution_status: 'ORGANIZATION_DEFAULT',
      shift: {
        id: 'shift-org',
        shift_code: 'ORG-STD',
        name: 'Standard Plant Shift',
        start_time: '08:00:00',
        end_time: '16:30:00',
        crosses_midnight: false,
        working_days: [1, 2, 3, 4, 5],
      },
    });

    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Standard Plant Shift')).toBeInTheDocument();
      expect(screen.getByText('ORG-STD')).toBeInTheDocument();
      expect(screen.getByText('Organization Default')).toBeInTheDocument();
    });
  });

  it('renders AMBIGUOUS_DEPARTMENT resolution message when multiple department shifts exist', async () => {
    vi.mocked(usersApi.getMyProfile).mockResolvedValueOnce({
      ...mockProfile,
      shift_resolution_status: 'AMBIGUOUS_DEPARTMENT',
      shift: null,
    });

    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          'Multiple active shifts are configured for your department. Individual roster assignment is not available yet.'
        )
      ).toBeInTheDocument();
    });
  });

  it('renders AMBIGUOUS_ORGANIZATION_DEFAULT message when multiple org-wide shifts exist', async () => {
    vi.mocked(usersApi.getMyProfile).mockResolvedValueOnce({
      ...mockProfile,
      shift_resolution_status: 'AMBIGUOUS_ORGANIZATION_DEFAULT',
      shift: null,
    });

    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          'Multiple organization-wide shifts are configured. Individual roster assignment is not available yet.'
        )
      ).toBeInTheDocument();
    });
  });

  it('renders NO_SHIFT message when no active shifts are configured', async () => {
    vi.mocked(usersApi.getMyProfile).mockResolvedValueOnce({
      ...mockProfile,
      shift_resolution_status: 'NO_SHIFT',
      shift: null,
    });

    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByText('No active shift is configured for your department or organization.')
      ).toBeInTheDocument();
    });
  });

  it('renders inside SubPageContainer with right-to-left slide animation', async () => {
    vi.mocked(usersApi.getMyProfile).mockResolvedValueOnce(mockProfile);

    render(
      <BrowserRouter>
        <ProfilePage />
      </BrowserRouter>
    );

    await waitFor(() => {
      const container = screen.getByTestId('profile-page');
      expect(container).toBeInTheDocument();
      expect(container).toHaveClass('animate-slide-in-right');
    });
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AcceptInvitationPage } from '@/features/auth/pages/AcceptInvitationPage';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import { OrganizationSetupPage } from '@/features/auth/pages/OrganizationSetupPage';
import { RegisterPage } from '@/features/auth/pages/RegisterPage';
import { SetupResumePage } from '@/features/auth/pages/SetupResumePage';
import { AccessDeniedPage } from '@/features/foundation/pages/AccessDeniedPage';
import { InvitationsPage } from '@/features/users/pages/InvitationsPage';
import { authApi } from '@/lib/api/auth.api';
import { departmentsApi } from '@/lib/api/departments.api';
import { setupApi } from '@/lib/api/setup.api';
import { usersApi } from '@/lib/api/users.api';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { useAuthStore } from '@/store/auth.store';
import type { CurrentUser, InvitationOut, Role } from '@/types/api';

vi.mock('@/lib/api/auth.api', () => ({
  authApi: {
    login: vi.fn(),
    refresh: vi.fn(),
    getCurrentUser: vi.fn(),
    logout: vi.fn(),
    changePassword: vi.fn(),
  },
}));

vi.mock('@/lib/api/setup.api', () => ({
  setupApi: {
    getStatus: vi.fn(),
    registerAdmin: vi.fn(),
    resume: vi.fn(),
    finalizeOrganization: vi.fn(),
  },
}));

vi.mock('@/lib/api/users.api', () => ({
  usersApi: {
    listInvitations: vi.fn(),
    createInvitation: vi.fn(),
    resendInvitation: vi.fn(),
    revokeInvitation: vi.fn(),
    listRoles: vi.fn(),
    acceptInvitation: vi.fn(),
  },
}));

vi.mock('@/lib/api/departments.api', () => ({
  departmentsApi: {
    listDepartments: vi.fn(),
  },
}));

describe('Cross-Screen Regression Suite (M7)', () => {
  const adminUser: CurrentUser = {
    id: 'usr-admin-1',
    user_code: 'USR-000001',
    organization_id: 'org-1',
    email: 'admin@plant.com',
    full_name: 'Chief Admin',
    status: 'ACTIVE',
    roles: ['ADMIN'],
    effective_permissions: [
      'organization.profile.read',
      'organization.profile.manage',
      'organization.settings.manage',
      'users.read',
      'users.invite',
      'users.assign_roles',
      'departments.read',
    ],
  };

  const technicianUser: CurrentUser = {
    id: 'usr-tech-1',
    user_code: 'USR-000002',
    organization_id: 'org-1',
    email: 'tech@plant.com',
    full_name: 'Field Technician',
    status: 'ACTIVE',
    roles: ['TECHNICIAN'],
    effective_permissions: ['teams.read'],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearSession();
    useAuthStore.getState().setInitialized(true);
    localStorage.clear();
    sessionStorage.clear();
  });

  // Flow 1: First-run Admin registration -> organization setup -> authenticated application
  it('Flow 1: First-run Admin registration -> organization setup -> authenticated application', async () => {
    vi.mocked(setupApi.getStatus).mockResolvedValueOnce({
      state: 'NOT_STARTED',
      is_completed: false,
      organization_id: null,
      admin_user_id: null,
    });

    vi.mocked(setupApi.registerAdmin).mockResolvedValueOnce({
      user_id: 'usr-admin-1',
      user_code: 'USR-000001',
      email: 'admin@plant.com',
      setup_token: 'valid-setup-token-flow1',
      setup_token_expires_at: new Date(Date.now() + 3600000).toISOString(),
    });

    vi.mocked(setupApi.finalizeOrganization).mockResolvedValueOnce({
      organization_id: 'org-1',
      organization_code: 'ORG01',
      name: 'Flow 1 Facility',
      access_token: 'flow1-access-token',
      token_type: 'bearer',
      expires_in: 900,
    });

    vi.mocked(authApi.getCurrentUser).mockResolvedValueOnce(adminUser);

    render(
      <MemoryRouter initialEntries={['/register']}>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/setup/organization" element={<OrganizationSetupPage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<div>Authenticated CMMS Dashboard</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    // 1. First-run Register Page renders
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /create your administrator account/i }),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: 'Chief Admin' },
    });
    fireEvent.change(screen.getByLabelText(/administrator email/i), {
      target: { value: 'admin@plant.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'AdminPassword123!' },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: 'AdminPassword123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /create administrator & continue/i }));

    // 2. Navigates to Organization Setup
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /set up your organization/i }),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/plant name/i), {
      target: { value: 'Flow 1 Facility' },
    });

    fireEvent.click(screen.getByRole('button', { name: /finalize setup/i }));

    // 3. Completes setup and reaches Authenticated Dashboard
    await waitFor(() => {
      expect(screen.getByText('Authenticated CMMS Dashboard')).toBeInTheDocument();
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(useAuthStore.getState().accessToken).toBe('flow1-access-token');
    });
  });

  // Flow 2: Interrupted setup -> resume -> organization finalization
  it('Flow 2: Interrupted setup -> resume -> organization finalization', async () => {
    vi.mocked(setupApi.getStatus).mockResolvedValueOnce({
      state: 'ADMIN_CREATED',
      is_completed: false,
      organization_id: null,
      admin_user_id: 'usr-admin-1',
    });

    vi.mocked(setupApi.resume).mockResolvedValueOnce({
      setup_token: 'resumed-setup-token',
    });

    vi.mocked(setupApi.finalizeOrganization).mockResolvedValueOnce({
      organization_id: 'org-2',
      organization_code: 'ORG02',
      name: 'Resumed Facility',
      access_token: 'resumed-access-token',
      token_type: 'bearer',
      expires_in: 900,
    });

    vi.mocked(authApi.getCurrentUser).mockResolvedValueOnce(adminUser);

    render(
      <MemoryRouter initialEntries={['/register']}>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/setup/resume" element={<SetupResumePage />} />
          <Route path="/setup/organization" element={<OrganizationSetupPage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<div>Authenticated App</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    // 1. Register page displays resume prompt because status is ADMIN_CREATED
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: /setup in progress/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /resume setup session/i }));

    // 2. Resume page
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: /resume setup session/i })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/administrator email/i), {
      target: { value: 'admin@plant.com' },
    });
    fireEvent.change(screen.getByLabelText(/administrator password/i), {
      target: { value: 'AdminPassword123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /resume & continue setup/i }));

    // 3. Arrives at Organization Setup with resumed setup token
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /set up your organization/i }),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/plant name/i), {
      target: { value: 'Resumed Facility' },
    });

    fireEvent.click(screen.getByRole('button', { name: /finalize setup/i }));

    await waitFor(() => {
      expect(screen.getByText('Authenticated App')).toBeInTheDocument();
    });
  });

  // Flow 3: Admin invitation creation -> invitation acceptance -> login
  it('Flow 3: Admin invitation creation -> invitation acceptance -> login', async () => {
    useAuthStore.getState().setSession(adminUser, 'admin-token', adminUser.effective_permissions);

    const mockRoles: Role[] = [
      { id: 'r1', code: 'ADMIN', name: 'Admin', description: '', is_system: true },
      { id: 'r2', code: 'TECHNICIAN', name: 'Technician', description: '', is_system: true },
    ];
    vi.mocked(usersApi.listRoles).mockResolvedValue(mockRoles);
    vi.mocked(usersApi.listInvitations).mockResolvedValue([]);
    vi.mocked(departmentsApi.listDepartments).mockResolvedValue([]);

    const createdInvitation: InvitationOut = {
      id: 'inv-flow3',
      organization_id: 'org-1',
      user_id: 'usr-new-tech',
      invited_by_user_id: 'usr-admin-1',
      email: 'newtech@plant.com',
      status: 'PENDING',
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      accepted_at: null,
      revoked_at: null,
      created_at: new Date().toISOString(),
      dev_raw_token: 'inv-raw-token-12345',
    };
    vi.mocked(usersApi.createInvitation).mockResolvedValueOnce(createdInvitation);

    vi.mocked(usersApi.acceptInvitation).mockResolvedValueOnce({
      message: 'Account activated successfully',
      user_id: 'usr-new-tech',
      email: 'newtech@plant.com',
    });

    vi.mocked(authApi.login).mockResolvedValueOnce({
      access_token: 'new-tech-access-token',
      token_type: 'bearer',
      expires_in: 900,
      user: {
        id: 'usr-new-tech',
        user_code: 'USR-000003',
        full_name: 'New Tech',
        email: 'newtech@plant.com',
        roles: ['TECHNICIAN'],
      },
    });
    vi.mocked(authApi.getCurrentUser).mockResolvedValueOnce({
      ...technicianUser,
      email: 'newtech@plant.com',
    });

    render(
      <MemoryRouter initialEntries={['/invitations']}>
        <Routes>
          <Route path="/invitations" element={<InvitationsPage />} />
          <Route path="/invitations/accept" element={<AcceptInvitationPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<div>Technician Workspace</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    // 1. Admin creates invitation
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /invite employee/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /invite employee/i }));

    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'New Tech' } });
    fireEvent.change(screen.getByLabelText(/business email/i), { target: { value: 'newtech@plant.com' } });
    fireEvent.change(screen.getByLabelText(/phone number/i), { target: { value: '9876543210' } });

    fireEvent.click(screen.getByRole('button', { name: /dispatch invitation/i }));

    await waitFor(() => {
      expect(usersApi.createInvitation).toHaveBeenCalled();
    });

    // 2. Clear admin session to simulate invited user in new browser context
    useAuthStore.getState().clearSession();

    // 3. User visits /invitations/accept with raw token
    const { unmount } = render(
      <MemoryRouter initialEntries={['/invitations/accept?token=inv-raw-token-12345']}>
        <Routes>
          <Route path="/invitations/accept" element={<AcceptInvitationPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<div>Technician Workspace</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/^create password/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/^create password/i), { target: { value: 'NewTechPass123!' } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: 'NewTechPass123!' } });

    fireEvent.click(screen.getByRole('button', { name: /activate account & proceed/i }));

    // 4. Shows account activated
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: /account activated/i })).toBeInTheDocument();
    });
    unmount();

    // 5. User signs in on LoginPage
    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<div>Technician Workspace</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'newtech@plant.com' } });
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'NewTechPass123!' } });

    fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));

    await waitFor(() => {
      expect(screen.getByText('Technician Workspace')).toBeInTheDocument();
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
    });
  });

  // Flow 4: Login -> page reload -> session refresh -> authenticated access
  it('Flow 4: Login -> page reload -> session refresh -> authenticated access', async () => {
    // Simulate page reload: uninitialized store without in-memory token
    useAuthStore.getState().setInitialized(false);

    vi.mocked(authApi.refresh).mockResolvedValueOnce({
      access_token: 'refreshed-token-after-reload',
      token_type: 'bearer',
      expires_in: 900,
    });
    vi.mocked(authApi.getCurrentUser).mockResolvedValueOnce(technicianUser);

    render(
      <MemoryRouter initialEntries={['/protected-area']}>
        <Routes>
          <Route path="/login" element={<div>Login Page</div>} />
          <Route element={<ProtectedRoute />}>
            <Route path="/protected-area" element={<div>Protected Area Content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Protected Area Content')).toBeInTheDocument();
      expect(useAuthStore.getState().isAuthenticated).toBe(true);
      expect(useAuthStore.getState().accessToken).toBe('refreshed-token-after-reload');
    });
  });

  // Flow 5: Login -> logout -> login again with an empty application form
  it('Flow 5: Login -> logout -> login again with an empty application form', async () => {
    useAuthStore.getState().setSession(adminUser, 'admin-token');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);

    // Logout
    useAuthStore.getState().clearSession();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const emailInput = screen.getByLabelText(/email address/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^password/i) as HTMLInputElement;

    expect(emailInput.value).toBe('');
    expect(passwordInput.value).toBe('');
  });

  // Flow 6: Restricted user -> direct protected URL -> AccessDeniedPage
  it('Flow 6: Restricted user -> direct protected URL -> AccessDeniedPage', async () => {
    // Technician lacking organization.settings.manage
    useAuthStore.getState().setSession(technicianUser, 'tech-token', technicianUser.effective_permissions);

    render(
      <MemoryRouter initialEntries={['/settings']}>
        <Routes>
          <Route element={<ProtectedRoute requiredPermission="organization.profile.read" />}>
            <Route path="/settings" element={<div>Organization Settings Panel</div>} />
          </Route>
          <Route path="/access-denied" element={<AccessDeniedPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('Access Restricted')).toBeInTheDocument();
    expect(screen.queryByText('Organization Settings Panel')).not.toBeInTheDocument();
  });

  // Flow 7: Password change -> existing session revocation behavior
  it('Flow 7: Password change -> existing session revocation behavior', async () => {
    useAuthStore.getState().setSession(technicianUser, 'old-session-token');

    vi.mocked(authApi.changePassword).mockResolvedValueOnce(undefined);

    // Change password succeeds
    await authApi.changePassword({
      current_password: 'OldPassword123!',
      new_password: 'NewSecurePassword123!',
      confirm_new_password: 'NewSecurePassword123!',
    });

    // Old session refresh fails
    vi.mocked(authApi.refresh).mockRejectedValueOnce(new Error('Session revoked'));

    // Simulated refresh on subsequent navigation
    try {
      await authApi.refresh();
    } catch {
      useAuthStore.getState().clearSession();
    }

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
  });

  // Flow 8: Role/status changes -> updated authorization behavior after session refresh
  it('Flow 8: Role/status changes -> updated authorization behavior after session refresh', async () => {
    // Technician initially has no departments.read permission
    useAuthStore.getState().setSession(technicianUser, 'tech-token-1', ['teams.read']);
    expect(useAuthStore.getState().hasPermission('departments.read')).toBe(false);

    // Admin promotes user or assigns departments.read role in backend; session refresh occurs:
    const promotedUser: CurrentUser = {
      ...technicianUser,
      roles: ['SUPERVISOR'],
      effective_permissions: ['teams.read', 'departments.read', 'departments.manage'],
    };

    vi.mocked(authApi.refresh).mockResolvedValueOnce({
      access_token: 'promoted-token',
      token_type: 'bearer',
      expires_in: 900,
    });
    vi.mocked(authApi.getCurrentUser).mockResolvedValueOnce(promotedUser);

    const refreshRes = await authApi.refresh();
    const me = await authApi.getCurrentUser();
    useAuthStore.getState().setSession(me, refreshRes.access_token, me.effective_permissions);

    expect(useAuthStore.getState().hasPermission('departments.read')).toBe(true);
    expect(useAuthStore.getState().hasPermission('departments.manage')).toBe(true);
  });
});

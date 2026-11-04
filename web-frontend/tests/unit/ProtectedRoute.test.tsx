import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { authApi } from '@/lib/api/auth.api';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { useAuthStore } from '@/store/auth.store';

vi.mock('@/lib/api/auth.api', () => ({
  authApi: {
    refresh: vi.fn(),
    getCurrentUser: vi.fn(),
  },
}));

describe('ProtectedRoute', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearSession();
    useAuthStore.getState().setInitialized(false);
  });

  it('redirects to /login when unauthenticated and refresh fails', async () => {
    vi.mocked(authApi.refresh).mockRejectedValueOnce(new Error('No refresh cookie'));

    render(
      <MemoryRouter initialEntries={['/protected']}>
        <Routes>
          <Route path="/login" element={<div>Login Page</div>} />
          <Route element={<ProtectedRoute />}>
            <Route path="/protected" element={<div>Protected Content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Login Page')).toBeInTheDocument();
      expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
    });
  });

  it('restores session and renders protected content when refresh succeeds', async () => {
    vi.mocked(authApi.refresh).mockResolvedValueOnce({
      access_token: 'new-access-token',
      token_type: 'bearer',
      expires_in: 900,
    });
    vi.mocked(authApi.getCurrentUser).mockResolvedValueOnce({
      id: 'usr-1',
      user_code: 'USR-0001',
      organization_id: 'org-1',
      full_name: 'Test Technician',
      email: 'tech@plant.com',
      status: 'ACTIVE',
      roles: ['TECHNICIAN'],
      effective_permissions: ['teams.read'],
    });

    render(
      <MemoryRouter initialEntries={['/protected']}>
        <Routes>
          <Route path="/login" element={<div>Login Page</div>} />
          <Route element={<ProtectedRoute />}>
            <Route path="/protected" element={<div>Protected Content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Protected Content')).toBeInTheDocument();
    });
  });

  it('renders AccessRestricted when caller lacks requiredPermission', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'usr-2',
        user_code: 'USR-0002',
        organization_id: 'org-1',
        full_name: 'Regular Tech',
        email: 'tech2@plant.com',
        status: 'ACTIVE',
        roles: ['TECHNICIAN'],
        effective_permissions: ['teams.read'],
      },
      'test-token',
      ['teams.read'],
    );

    render(
      <MemoryRouter initialEntries={['/privileged']}>
        <Routes>
          <Route element={<ProtectedRoute requiredPermission="organization.settings.manage" />}>
            <Route path="/privileged" element={<div>Admin Privileged Content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('Access Restricted')).toBeInTheDocument();
    expect(screen.queryByText('Admin Privileged Content')).not.toBeInTheDocument();
  });
});

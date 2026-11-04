import { fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppShell } from '@/layouts/AppShell';
import { authApi } from '@/lib/api/auth.api';
import { useAuthStore } from '@/store/auth.store';

vi.mock('@/lib/api/auth.api', () => ({
  authApi: {
    logout: vi.fn().mockResolvedValue({}),
  },
}));

describe('AppShell (Application Layout & Navigation)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearSession();
  });

  const renderShell = () => {
    return render(
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>,
    );
  };

  it('renders brand header, navigation links, and authenticated user details', () => {
    useAuthStore.getState().setSession(
      {
        id: 'usr-1',
        user_code: 'USR-0001',
        email: 'supervisor@plant.com',
        full_name: 'John Supervisor',
        roles: ['SUPERVISOR'],
        organization_id: 'org-1',
        status: 'ACTIVE',
      },
      'test-token',
      ['users.read', 'teams.read'],
    );

    renderShell();

    expect(screen.getAllByText('GENERIC CMMS')[0]).toBeInTheDocument();
    expect(screen.getAllByText('John Supervisor')[0]).toBeInTheDocument();
    expect(screen.getAllByText(/Supervisor/i)[0]).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /overview/i })).toBeInTheDocument();
  });

  it('filters navigation items according to effective user permissions', () => {
    useAuthStore.getState().setSession(
      {
        id: 'usr-2',
        user_code: 'USR-0002',
        email: 'tech@plant.com',
        full_name: 'Bob Tech',
        roles: ['TECHNICIAN'],
        organization_id: 'org-1',
        status: 'ACTIVE',
      },
      'test-token',
      [],
    );

    renderShell();

    // Overview is always visible
    expect(screen.getByRole('link', { name: /overview/i })).toBeInTheDocument();

    // Privileged links must be absent
    expect(screen.queryByRole('link', { name: /users/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /invitations/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /team/i })).not.toBeInTheDocument();
  });

  it('handles user logout action', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'usr-3',
        user_code: 'USR-0003',
        email: 'admin@plant.com',
        full_name: 'Chief Admin',
        roles: ['ADMIN'],
        organization_id: 'org-1',
        status: 'ACTIVE',
      },
      'test-token',
      ['users.read'],
    );

    renderShell();

    const logoutButtons = screen.getAllByRole('button', { name: /sign out/i });
    expect(logoutButtons.length).toBeGreaterThan(0);
    fireEvent.click(logoutButtons[0]);

    expect(authApi.logout).toHaveBeenCalled();
  });
});

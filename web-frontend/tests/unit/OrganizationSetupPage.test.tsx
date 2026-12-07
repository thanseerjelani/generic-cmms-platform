import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OrganizationSetupPage } from '@/features/auth/pages/OrganizationSetupPage';
import { authApi } from '@/lib/api/auth.api';
import { setupApi } from '@/lib/api/setup.api';
import { useAuthStore } from '@/store/auth.store';

vi.mock('@/lib/api/auth.api', () => ({
  authApi: {
    getCurrentUser: vi.fn(),
  },
}));

vi.mock('@/lib/api/setup.api', () => ({
  setupApi: {
    finalizeOrganization: vi.fn(),
  },
}));

describe('OrganizationSetupPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().setSetupToken('valid-scoped-setup-token');
  });

  const renderSetup = () => {
    return render(
      <BrowserRouter>
        <OrganizationSetupPage />
      </BrowserRouter>,
    );
  };

  it('renders organization parameter fields and default values', () => {
    renderSetup();

    expect(
      screen.getByRole('heading', { level: 2, name: /set up your organization/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/plant name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/industry sector/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/operating timezone/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/currency code/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/team size/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /finalize setup/i })).toBeInTheDocument();
  });

  it('validates required fields before calling setupApi.finalizeOrganization', async () => {
    renderSetup();

    fireEvent.change(screen.getByLabelText(/plant name/i), {
      target: { value: '' },
    });

    fireEvent.click(screen.getByRole('button', { name: /finalize setup/i }));

    await waitFor(() => {
      expect(screen.getByText(/organization name must be at least 2 characters/i)).toBeInTheDocument();
    });

    expect(setupApi.finalizeOrganization).not.toHaveBeenCalled();
  });

  it('calls finalizeOrganization and navigates upon successful submission', async () => {
    vi.mocked(setupApi.finalizeOrganization).mockResolvedValueOnce({
      organization_id: 'org-123',
      organization_code: 'ORG01',
      name: 'Acme Industrial Solutions Ltd.',
      access_token: 'fresh-access-token',
      token_type: 'bearer',
      expires_in: 900,
    });

    renderSetup();

    fireEvent.change(screen.getByLabelText(/plant name/i), {
      target: { value: 'Acme Heavy Industries' },
    });

    fireEvent.click(screen.getByRole('button', { name: /finalize setup/i }));

    await waitFor(() => {
      expect(setupApi.finalizeOrganization).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Acme Heavy Industries',
        }),
      );
    });
  });

  it('displays warning alert when setup token is missing', () => {
    useAuthStore.getState().setSetupToken(null);
    renderSetup();

    expect(screen.getByText(/setup session required/i)).toBeInTheDocument();
  });

  it('displays error alert on finalization failure and allows user to retry', async () => {
    vi.mocked(setupApi.finalizeOrganization)
      .mockRejectedValueOnce({
        response: { data: { message: 'Failed to commit organization parameters.' } },
      })
      .mockResolvedValueOnce({
        organization_id: 'org-123',
        organization_code: 'ORG01',
        name: 'Retry Success Org',
        access_token: 'retry-token',
        token_type: 'bearer',
        expires_in: 900,
      });

    renderSetup();

    fireEvent.change(screen.getByLabelText(/plant name/i), {
      target: { value: 'Retry Success Org' },
    });

    // First attempt fails
    fireEvent.click(screen.getByRole('button', { name: /finalize setup/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/failed to commit organization parameters/i),
      ).toBeInTheDocument();
    });

    // User retries submission
    fireEvent.click(screen.getByRole('button', { name: /finalize setup/i }));

    await waitFor(() => {
      expect(setupApi.finalizeOrganization).toHaveBeenCalledTimes(2);
    });
  });

  it('configures Working Days inside Additional Details and submits selected working_days', async () => {
    vi.mocked(setupApi.finalizeOrganization).mockResolvedValueOnce({
      organization_id: 'org-123',
      organization_code: 'ORG01',
      name: 'Acme Heavy Industries',
      access_token: 'fresh-access-token',
      token_type: 'bearer',
      expires_in: 900,
    });
    vi.mocked(authApi.getCurrentUser).mockResolvedValueOnce({
      id: 'usr-1',
      user_code: 'USR-001',
      organization_id: 'org-123',
      email: 'admin@acme.com',
      full_name: 'Admin User',
      status: 'ACTIVE',
      roles: ['ADMIN'],
      effective_permissions: ['organization.profile.read'],
    });

    renderSetup();

    fireEvent.change(screen.getByLabelText(/organization name/i), {
      target: { value: 'Acme Heavy Industries' },
    });
    fireEvent.click(screen.getByRole('button', { name: /next step/i }));

    await waitFor(() => {
      expect(screen.getByTestId('org-working-days-card')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('org-working-day-sat'));
    expect(screen.getByTestId('org-working-day-sat')).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('button', { name: /create organization/i }));

    await waitFor(() => {
      expect(setupApi.finalizeOrganization).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Acme Heavy Industries',
          working_days: [1, 2, 3, 4, 5, 6],
        }),
      );
    });
  });
});


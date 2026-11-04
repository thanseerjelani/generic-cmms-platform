import { render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RegisterPage } from '@/features/auth/pages/RegisterPage';
import { setupApi } from '@/lib/api/setup.api';

vi.mock('@/lib/api/setup.api', () => ({
  setupApi: {
    getStatus: vi.fn(),
    registerAdmin: vi.fn(),
  },
}));

describe('RegisterPage (First-Run Admin Registration)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const renderRegister = () => {
    return render(
      <BrowserRouter>
        <RegisterPage />
      </BrowserRouter>,
    );
  };

  it('renders registration form when installation setup state is NOT_STARTED', async () => {
    vi.mocked(setupApi.getStatus).mockResolvedValueOnce({
      state: 'NOT_STARTED',
      is_completed: false,
      organization_id: null,
      admin_user_id: null,
    });

    renderRegister();

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /create your administrator account/i }),
      ).toBeInTheDocument();
      expect(screen.getByLabelText(/full name/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/administrator email/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/^password/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /create administrator & continue/i }),
      ).toBeInTheDocument();
    });
  });

  it('shows completed banner directing to login when setup state is COMPLETED', async () => {
    vi.mocked(setupApi.getStatus).mockResolvedValueOnce({
      state: 'COMPLETED',
      is_completed: true,
      organization_id: 'org-1',
      admin_user_id: 'adm-1',
    });

    renderRegister();

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /installation completed/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/bootstrap registration closed/i),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /proceed to login/i }),
      ).toBeInTheDocument();
    });
  });

  it('shows setup resumption prompt when admin is created but organization is pending', async () => {
    vi.mocked(setupApi.getStatus).mockResolvedValueOnce({
      state: 'ADMIN_CREATED',
      is_completed: false,
      organization_id: null,
      admin_user_id: 'adm-1',
    });

    renderRegister();

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /setup in progress/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /resume setup session/i }),
      ).toBeInTheDocument();
    });
  });
});

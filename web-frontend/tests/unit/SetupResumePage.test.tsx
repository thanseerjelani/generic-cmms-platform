import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SetupResumePage } from '@/features/auth/pages/SetupResumePage';
import { setupApi } from '@/lib/api/setup.api';
import { useAuthStore } from '@/store/auth.store';

vi.mock('@/lib/api/setup.api', () => ({
  setupApi: {
    resume: vi.fn(),
  },
}));

describe('SetupResumePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearSession();
  });

  const renderResume = () => {
    return render(
      <BrowserRouter>
        <SetupResumePage />
      </BrowserRouter>,
    );
  };

  it('renders resume setup form with email, password fields and action button', () => {
    renderResume();

    expect(
      screen.getByRole('heading', { level: 2, name: /resume setup session/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/administrator email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/administrator password/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /resume & continue setup/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /go to sign in/i })).toBeInTheDocument();
  });

  it('validates required email and password fields on submit', async () => {
    renderResume();

    fireEvent.click(screen.getByRole('button', { name: /resume & continue setup/i }));

    await waitFor(() => {
      expect(screen.getByText(/please enter a valid email address/i)).toBeInTheDocument();
      expect(screen.getByText(/password is required/i)).toBeInTheDocument();
    });

    expect(setupApi.resume).not.toHaveBeenCalled();
  });

  it('displays error alert when resume fails with invalid credentials', async () => {
    vi.mocked(setupApi.resume).mockRejectedValueOnce({
      response: {
        data: { message: 'Invalid credentials for setup resumption.' },
      },
    });

    renderResume();

    fireEvent.change(screen.getByLabelText(/administrator email/i), {
      target: { value: 'admin@plant.com' },
    });
    fireEvent.change(screen.getByLabelText(/administrator password/i), {
      target: { value: 'WrongPassword123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /resume & continue setup/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/invalid credentials for setup resumption/i),
      ).toBeInTheDocument();
    });

    expect(useAuthStore.getState().setupToken).toBeNull();
  });

  it('stores setup token and navigates upon successful resumption', async () => {
    vi.mocked(setupApi.resume).mockResolvedValueOnce({
      setup_token: 'new-valid-setup-token-xyz',
    });

    renderResume();

    fireEvent.change(screen.getByLabelText(/administrator email/i), {
      target: { value: 'admin@plant.com' },
    });
    fireEvent.change(screen.getByLabelText(/administrator password/i), {
      target: { value: 'ValidAdminPass123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /resume & continue setup/i }));

    await waitFor(() => {
      expect(setupApi.resume).toHaveBeenCalledWith({
        email: 'admin@plant.com',
        password: 'ValidAdminPass123!',
      });
      expect(useAuthStore.getState().setupToken).toBe('new-valid-setup-token-xyz');
    });
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VerifyEmailPage } from '@/features/auth/pages/VerifyEmailPage';
import { usersApi } from '@/lib/api/users.api';

vi.mock('@/lib/api/users.api', () => ({
  usersApi: {
    verifyEmailChange: vi.fn(),
  },
}));

describe('VerifyEmailPage (/verify-email)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const renderVerifyEmailPage = (token?: string) => {
    const route = token ? `/verify-email?token=${token}` : '/verify-email';
    return render(
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/login" element={<div>Login Page Target</div>} />
        </Routes>
      </MemoryRouter>
    );
  };

  it('renders prompt when no token is present in the query string', () => {
    renderVerifyEmailPage();

    expect(screen.getByText('Ready to verify your new email address.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /back to sign in/i })).toBeInTheDocument();
  });

  it('automatically verifies email token on mount and displays success message', async () => {
    vi.mocked(usersApi.verifyEmailChange).mockResolvedValue({
      message: 'Email address updated successfully.',
    });

    renderVerifyEmailPage('valid-sample-token-123');

    await waitFor(() => {
      expect(usersApi.verifyEmailChange).toHaveBeenCalledWith('valid-sample-token-123');
      expect(screen.getByText('Email Address Verified')).toBeInTheDocument();
      expect(screen.getByText('Email address updated successfully.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /continue to sign in/i })).toBeInTheDocument();
    });
  });

  it('displays error alert and retry button when verification fails', async () => {
    vi.mocked(usersApi.verifyEmailChange).mockRejectedValue({
      response: {
        data: {
          message: 'Verification token is invalid or has expired.',
        },
      },
    });

    renderVerifyEmailPage('expired-token');

    await waitFor(() => {
      expect(screen.getByText('Verification Unsuccessful')).toBeInTheDocument();
      expect(screen.getByText('Verification token is invalid or has expired.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /retry verification/i })).toBeInTheDocument();
    });

    // Retry button triggers verification again
    vi.mocked(usersApi.verifyEmailChange).mockResolvedValueOnce({
      message: 'Email address updated successfully.',
    });
    fireEvent.click(screen.getByRole('button', { name: /retry verification/i }));

    await waitFor(() => {
      expect(usersApi.verifyEmailChange).toHaveBeenCalledTimes(2);
    });
  });
});

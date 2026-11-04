import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AcceptInvitationPage } from '@/features/auth/pages/AcceptInvitationPage';
import { usersApi } from '@/lib/api/users.api';

vi.mock('@/lib/api/users.api', () => ({
  usersApi: {
    acceptInvitation: vi.fn(),
  },
}));

describe('AcceptInvitationPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const renderAccept = (initialEntries = ['/invitations/accept?token=invite-token-123456789']) => {
    return render(
      <MemoryRouter initialEntries={initialEntries}>
        <AcceptInvitationPage />
      </MemoryRouter>,
    );
  };

  it('prefills token from query params and renders password fields', () => {
    renderAccept();

    expect(
      screen.getByRole('heading', { level: 2, name: /accept invitation/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/invitation token/i)).toHaveValue('invite-token-123456789');
    expect(screen.getByLabelText(/^create password/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /activate account & proceed/i }),
    ).toBeInTheDocument();
  });

  it('rejects passwords that do not match', async () => {
    renderAccept();

    fireEvent.change(screen.getByLabelText(/^create password/i), {
      target: { value: 'password123' },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: 'password456' },
    });

    fireEvent.click(screen.getByRole('button', { name: /activate account & proceed/i }));

    await waitFor(() => {
      expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument();
    });

    expect(usersApi.acceptInvitation).not.toHaveBeenCalled();
  });

  it('displays error alert when backend rejects token as expired or invalid', async () => {
    vi.mocked(usersApi.acceptInvitation).mockRejectedValueOnce({
      response: {
        data: { message: 'Invitation token has expired.' },
      },
    });

    renderAccept();

    fireEvent.change(screen.getByLabelText(/^create password/i), {
      target: { value: 'securePass123' },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: 'securePass123' },
    });

    fireEvent.click(screen.getByRole('button', { name: /activate account & proceed/i }));

    await waitFor(() => {
      expect(screen.getByText(/invitation token has expired/i)).toBeInTheDocument();
    });
  });

  it('displays activation success state upon successful invitation acceptance', async () => {
    vi.mocked(usersApi.acceptInvitation).mockResolvedValueOnce({
      message: 'Account activated successfully',
      user_id: 'user-123',
      email: 'alex@industrial.example.com',
    });

    renderAccept();

    fireEvent.change(screen.getByLabelText(/^create password/i), {
      target: { value: 'validPassword1' },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: 'validPassword1' },
    });

    fireEvent.click(screen.getByRole('button', { name: /activate account & proceed/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /account activated/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: /sign in with your credentials/i }),
      ).toBeInTheDocument();
    });
  });

  it('displays error alert when invitation token has been revoked', async () => {
    vi.mocked(usersApi.acceptInvitation).mockRejectedValueOnce({
      response: {
        data: { message: 'Invitation has been revoked.' },
      },
    });

    renderAccept();

    fireEvent.change(screen.getByLabelText(/^create password/i), {
      target: { value: 'validPassword1' },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: 'validPassword1' },
    });

    fireEvent.click(screen.getByRole('button', { name: /activate account & proceed/i }));

    await waitFor(() => {
      expect(screen.getByText(/invitation has been revoked/i)).toBeInTheDocument();
    });
  });

  it('displays error alert when invitation has already been accepted (reuse attempt)', async () => {
    vi.mocked(usersApi.acceptInvitation).mockRejectedValueOnce({
      response: {
        data: { message: 'Invitation has already been accepted.' },
      },
    });

    renderAccept();

    fireEvent.change(screen.getByLabelText(/^create password/i), {
      target: { value: 'validPassword1' },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: 'validPassword1' },
    });

    fireEvent.click(screen.getByRole('button', { name: /activate account & proceed/i }));

    await waitFor(() => {
      expect(screen.getByText(/invitation has already been accepted/i)).toBeInTheDocument();
    });
  });
});

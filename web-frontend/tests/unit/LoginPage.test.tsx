import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LoginPage } from '@/features/auth/pages/LoginPage';
import { authApi } from '@/lib/api/auth.api';

vi.mock('@/lib/api/auth.api', () => ({
  authApi: {
    login: vi.fn(),
  },
}));

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const renderLogin = () => {
    return render(
      <BrowserRouter>
        <LoginPage />
      </BrowserRouter>,
    );
  };

  it('renders sign in heading, email and password fields, and submit button', () => {
    renderLogin();

    expect(screen.getByRole('heading', { level: 2, name: /sign in to your account/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^password/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^sign in$/i })).toBeInTheDocument();
  });

  it('initializes email and password fields with empty strings', () => {
    renderLogin();

    const emailInput = screen.getByLabelText(/email address/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^password/i) as HTMLInputElement;

    expect(emailInput.value).toBe('');
    expect(passwordInput.value).toBe('');
  });

  it('configures autoComplete="off" on form and credential inputs as best-effort instruction', () => {
    const { container } = renderLogin();

    const form = container.querySelector('form');
    expect(form).toHaveAttribute('autoComplete', 'off');

    const emailInput = screen.getByLabelText(/email address/i);
    const passwordInput = screen.getByLabelText(/^password/i);

    expect(emailInput).toHaveAttribute('autoComplete', 'off');
    expect(passwordInput).toHaveAttribute('autoComplete', 'off');
  });

  it('defaults password visibility to hidden and toggles on button click', () => {
    renderLogin();

    const passwordInput = screen.getByLabelText(/^password/i) as HTMLInputElement;
    expect(passwordInput.type).toBe('password');

    const toggleBtn = screen.getByRole('button', { name: /show password/i });
    fireEvent.click(toggleBtn);
    expect(passwordInput.type).toBe('text');

    const hideBtn = screen.getByRole('button', { name: /hide password/i });
    fireEvent.click(hideBtn);
    expect(passwordInput.type).toBe('password');
  });

  it('validates required email and password fields on submit without new-password policy guidance', async () => {
    renderLogin();

    const submitBtn = screen.getByRole('button', { name: /^sign in$/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText(/please enter a valid email address/i)).toBeInTheDocument();
      expect(screen.getByText(/password is required/i)).toBeInTheDocument();
    });

    // Ensure login does not display new-password policy guidance
    expect(screen.queryByText(/at least 8 characters/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/whitespace/i)).not.toBeInTheDocument();
    expect(authApi.login).not.toHaveBeenCalled();
  });

  it('allows short passwords and whitespace during login without blocking at client validation', async () => {
    vi.mocked(authApi.login).mockRejectedValueOnce({
      response: { data: { message: 'Invalid credentials.' } },
    });

    renderLogin();

    const emailInput = screen.getByLabelText(/email address/i);
    const passwordInput = screen.getByLabelText(/^password/i);

    fireEvent.change(emailInput, { target: { value: 'admin@plant.com' } });
    fireEvent.change(passwordInput, { target: { value: 'pass 12' } });

    fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));

    await waitFor(() => {
      expect(authApi.login).toHaveBeenCalledWith({
        email: 'admin@plant.com',
        password: 'pass 12',
      });
    });

    // Credentials must not be cleared on failed attempt
    expect((emailInput as HTMLInputElement).value).toBe('admin@plant.com');
    expect((passwordInput as HTMLInputElement).value).toBe('pass 12');
  });

  it('displays backend error message when account is suspended or disabled', async () => {
    vi.mocked(authApi.login).mockRejectedValueOnce({
      response: {
        data: { message: 'Your account is suspended. Please contact your administrator.' },
      },
    });

    renderLogin();

    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'suspended@plant.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'ValidPassword123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/your account is suspended\. please contact your administrator\./i),
      ).toBeInTheDocument();
    });
  });

  it('displays safe fallback error message without leaking internal details when network or unhandled failure occurs', async () => {
    vi.mocked(authApi.login).mockRejectedValueOnce(new Error('Network Error with internal stack dump'));

    renderLogin();

    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'tech@plant.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password/i), {
      target: { value: 'ValidPassword123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/unable to sign in\. please verify your credentials or network connection\./i),
      ).toBeInTheDocument();
      // Ensure no raw stack dump is shown
      expect(screen.queryByText(/internal stack dump/i)).not.toBeInTheDocument();
    });
  });
});

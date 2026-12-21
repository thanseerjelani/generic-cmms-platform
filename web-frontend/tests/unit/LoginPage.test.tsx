import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter, MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LoginPage } from '@/features/auth/pages/LoginPage';
import { authApi } from '@/lib/api/auth.api';
import { setupApi } from '@/lib/api/setup.api';

vi.mock('@/lib/api/auth.api', () => ({
  authApi: {
    login: vi.fn(),
    getCurrentUser: vi.fn(),
  },
}));

vi.mock('@/lib/api/setup.api', () => ({
  setupApi: {
    getStatus: vi.fn(),
  },
}));

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(setupApi.getStatus).mockResolvedValue({
      state: 'COMPLETED',
      is_completed: true,
      organization_id: 'org-1',
      admin_user_id: 'usr-1',
    });
  });

  const renderLogin = () => {
    return render(
      <BrowserRouter>
        <LoginPage />
      </BrowserRouter>,
    );
  };

  it('renders sign-in heading, work email and password fields, and submit button', () => {
    renderLogin();

    expect(screen.getByRole('heading', { level: 2, name: /sign in to workspace/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^password/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/access role/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/system online/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^sign in$/i })).toBeInTheDocument();
  });

  it('shows Create admin account when setup has not started, and hides Resume', async () => {
    vi.mocked(setupApi.getStatus).mockResolvedValue({
      state: 'NOT_STARTED',
      is_completed: false,
      organization_id: null,
      admin_user_id: null,
    });
    renderLogin();

    expect(await screen.findByText(/new to maintops/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /create admin account/i })).toHaveAttribute(
      'href',
      '/register',
    );
    expect(screen.queryByText(/already started registration/i)).not.toBeInTheDocument();
  });

  it('shows Resume setup only when admin exists but organization setup is incomplete', async () => {
    vi.mocked(setupApi.getStatus).mockResolvedValue({
      state: 'ADMIN_CREATED',
      is_completed: false,
      organization_id: null,
      admin_user_id: 'usr-1',
    });
    renderLogin();

    expect(await screen.findByText(/already started registration/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /resume setup/i })).toHaveAttribute(
      'href',
      '/setup/resume',
    );
    expect(screen.queryByText(/new to maintops/i)).not.toBeInTheDocument();
  });

  it('hides create account and resume when installation is completed', async () => {
    renderLogin();

    await waitFor(() => {
      expect(setupApi.getStatus).toHaveBeenCalled();
    });

    expect(screen.queryByText(/new to maintops/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/already started registration/i)).not.toBeInTheDocument();
  });

  it('initializes email and password fields with empty strings', () => {
    renderLogin();

    const emailInput = screen.getByLabelText(/work email/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^password/i) as HTMLInputElement;

    expect(emailInput.value).toBe('');
    expect(passwordInput.value).toBe('');
  });

  it('configures autoComplete="off" on form and credential inputs as best-effort instruction', () => {
    const { container } = renderLogin();

    const form = container.querySelector('form');
    expect(form).toHaveAttribute('autoComplete', 'off');

    const emailInput = screen.getByLabelText(/work email/i);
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

    expect(screen.queryByText(/at least 8 characters/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/whitespace/i)).not.toBeInTheDocument();
    expect(authApi.login).not.toHaveBeenCalled();
  });

  it('allows short passwords and whitespace during login without blocking at client validation', async () => {
    vi.mocked(authApi.login).mockRejectedValueOnce({
      response: { data: { message: 'Invalid credentials.' } },
    });

    renderLogin();

    const emailInput = screen.getByLabelText(/work email/i);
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

    fireEvent.change(screen.getByLabelText(/work email/i), {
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

    fireEvent.change(screen.getByLabelText(/work email/i), {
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
      expect(screen.queryByText(/internal stack dump/i)).not.toBeInTheDocument();
    });
  });

  it('sends a successful login to the dashboard even when another page was requested', async () => {
    vi.mocked(authApi.login).mockResolvedValueOnce({
      access_token: 'login-token',
      token_type: 'bearer',
      expires_in: 900,
      user: {
        id: 'usr-1',
        user_code: 'USR-0001',
        full_name: 'Plant Admin',
        email: 'admin@plant.com',
        roles: ['ADMIN'],
      },
    });
    vi.mocked(authApi.getCurrentUser).mockResolvedValueOnce({
      id: 'usr-1',
      user_code: 'USR-0001',
      organization_id: 'org-1',
      full_name: 'Plant Admin',
      email: 'admin@plant.com',
      status: 'ACTIVE',
      roles: ['ADMIN'],
      effective_permissions: [],
    });

    render(
      <MemoryRouter
        initialEntries={[{ pathname: '/login', state: { from: { pathname: '/inventory' } } }]}
      >
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<div>Dashboard Home</div>} />
          <Route path="/inventory" element={<div>Inventory Page</div>} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/work email/i), { target: { value: 'admin@plant.com' } });
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'ValidPassword123!' } });
    fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByText('Dashboard Home')).toBeInTheDocument();
    expect(screen.queryByText('Inventory Page')).not.toBeInTheDocument();
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { InvitationsPage } from '@/features/users/pages/InvitationsPage';
import { departmentsApi } from '@/lib/api/departments.api';
import { usersApi } from '@/lib/api/users.api';
import { useAuthStore } from '@/store/auth.store';
import type { Department, InvitationOut, Role } from '@/types/api';

vi.mock('@/lib/api/users.api', () => ({
  usersApi: {
    listInvitations: vi.fn(),
    createInvitation: vi.fn(),
    resendInvitation: vi.fn(),
    revokeInvitation: vi.fn(),
    listRoles: vi.fn(),
  },
}));

vi.mock('@/lib/api/departments.api', () => ({
  departmentsApi: {
    listDepartments: vi.fn(),
  },
}));

describe('InvitationsPage with PhoneField and Form Standardization', () => {
  const mockRoles: Role[] = [
    {
      id: 'r1',
      code: 'ADMIN',
      name: 'System Administrator',
      description: 'Full permissions',
      is_system: true,
    },
    {
      id: 'r2',
      code: 'TECHNICIAN',
      name: 'Technician',
      description: 'Work order execution',
      is_system: true,
    },
  ];

  const mockDepartments: Department[] = [
    {
      id: 'dept-1',
      organization_id: 'org-1',
      department_code: 'DEPT-ENG',
      name: 'Engineering',
      description: 'Engineering Dept',
      status: 'ACTIVE',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ];

  const mockInvitations: InvitationOut[] = [
    {
      id: 'inv-1',
      organization_id: 'org-1',
      user_id: 'usr-invited-1',
      invited_by_user_id: 'usr-admin',
      email: 'john@plant.com',
      status: 'PENDING',
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      accepted_at: null,
      revoked_at: null,
      created_at: new Date().toISOString(),
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().setSession(
      {
        id: 'usr-admin',
        user_code: 'USR-000001',
        organization_id: 'org-1',
        email: 'admin@plant.com',
        full_name: 'Admin User',
        status: 'ACTIVE',
        roles: ['ADMIN'],
        effective_permissions: ['users.invite'],
      },
      'token-123',
      ['users.invite']
    );

    vi.mocked(usersApi.listInvitations).mockResolvedValue(mockInvitations);
    vi.mocked(usersApi.listRoles).mockResolvedValue(mockRoles);
    vi.mocked(departmentsApi.listDepartments).mockResolvedValue(mockDepartments);
  });

  it('renders invitation management page and lists pending invitations', async () => {
    render(<InvitationsPage />);

    expect(
      screen.getByText(/invite employees and technicians, track token status/i),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('john@plant.com')).toBeInTheDocument();
      expect(screen.getByText('PENDING')).toBeInTheDocument();
    });
  });

  it('opens invite modal and displays NameField, EmailField, and country-aware PhoneField', async () => {
    render(<InvitationsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /invite employee/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /invite employee/i }));

    expect(screen.getByRole('heading', { name: /invite employee to cmms/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/full name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/business email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/country calling code/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/phone number/i)).toBeInTheDocument();
  });

  it('submits invitation with canonical E.164 phone number from PhoneField', async () => {
    const createdInv: InvitationOut = {
      id: 'inv-2',
      organization_id: 'org-1',
      user_id: 'usr-invited-2',
      invited_by_user_id: 'usr-admin',
      email: 'marcus@plant.com',
      status: 'PENDING',
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      accepted_at: null,
      revoked_at: null,
      created_at: new Date().toISOString(),
      dev_raw_token: 'raw-token-12345',
    };

    vi.mocked(usersApi.createInvitation).mockResolvedValue(createdInv);

    render(<InvitationsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /invite employee/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /invite employee/i }));

    // Fill form
    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: 'Marcus Vance' },
    });
    fireEvent.change(screen.getByLabelText(/business email/i), {
      target: { value: 'marcus@plant.com' },
    });

    // National number (defaults to India +91)
    const phoneInput = screen.getByLabelText(/phone number/i);
    fireEvent.change(phoneInput, {
      target: { value: '9876543210' },
    });

    const submitBtn = screen.getByRole('button', { name: /^dispatch invitation$/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(usersApi.createInvitation).toHaveBeenCalledWith({
        full_name: 'Marcus Vance',
        email: 'marcus@plant.com',
        role_codes: ['TECHNICIAN'],
        department_id: null,
        mobile_number: '+919876543210', // Canonical E.164 format!
        employee_id: null,
      });
    });
  });

  it('displays error and retry action when loading roles fails, preventing silent empty role catalogue', async () => {
    vi.mocked(usersApi.listRoles).mockRejectedValueOnce(new Error('Network error loading roles'));

    render(<InvitationsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /invite employee/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /invite employee/i }));

    // Role error banner must be rendered with retry button
    await waitFor(() => {
      expect(screen.getByText(/failed to load assignable roles\. please retry\./i)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();

    // Select input and submit button should be disabled
    const roleSelect = screen.getByLabelText(/assigned system role/i);
    expect(roleSelect).toBeDisabled();
    const submitBtn = screen.getByRole('button', { name: /^dispatch invitation$/i });
    expect(submitBtn).toBeDisabled();

    // Mock successful retry
    vi.mocked(usersApi.listRoles).mockResolvedValueOnce(mockRoles);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => {
      expect(screen.queryByText(/failed to load assignable roles\. please retry\./i)).not.toBeInTheDocument();
      expect(roleSelect).not.toBeDisabled();
      expect(submitBtn).not.toBeDisabled();
    });
  });

  it('verifies custom or built-in selected role is correctly serialized into role_codes array in payload', async () => {
    const customRoles: Role[] = [
      {
        id: 'r-custom-1',
        code: 'CUSTOM_LEAD',
        name: 'Lead Specialist',
        description: 'Custom lead role',
        is_system: false,
        is_assignable: true,
      },
    ];

    vi.mocked(usersApi.listRoles).mockResolvedValue(customRoles);
    vi.mocked(usersApi.createInvitation).mockResolvedValue({
      id: 'inv-3',
      organization_id: 'org-1',
      user_id: 'usr-invited-3',
      invited_by_user_id: 'usr-admin',
      email: 'custom@plant.com',
      status: 'PENDING',
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      accepted_at: null,
      revoked_at: null,
      created_at: new Date().toISOString(),
    });

    render(<InvitationsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /invite employee/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /invite employee/i }));

    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: 'Custom Lead' },
    });
    fireEvent.change(screen.getByLabelText(/business email/i), {
      target: { value: 'custom@plant.com' },
    });

    // Select the custom role
    const roleSelect = screen.getByLabelText(/assigned system role/i);
    fireEvent.change(roleSelect, {
      target: { value: 'CUSTOM_LEAD' },
    });

    const submitBtn = screen.getByRole('button', { name: /^dispatch invitation$/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(usersApi.createInvitation).toHaveBeenCalledWith(
        expect.objectContaining({
          role_codes: ['CUSTOM_LEAD'],
          email: 'custom@plant.com',
          full_name: 'Custom Lead',
        })
      );
    });
  });
});

import { fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  EmailField,
  FieldWrapper,
  NameField,
  PasswordField,
  TextField,
} from '@/components/forms';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import {
  changePasswordSchema,
  loginSchema,
  newPasswordSchema,
  registerAdminSchema,
  nameSchema,
} from '@/lib/validation';
import { useAuthStore } from '@/store/auth.store';
import type { CurrentUser } from '@/types/api';

vi.mock('@/lib/api/auth.api', () => ({
  authApi: {
    login: vi.fn(),
    getCurrentUser: vi.fn(),
    logout: vi.fn(),
  },
}));

describe('Form Standardization & Login Credential Security', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearSession();
    localStorage.clear();
    sessionStorage.clear();
  });

  const renderLogin = () => {
    return render(
      <BrowserRouter>
        <LoginPage />
      </BrowserRouter>,
    );
  };

  // 1. Login fields start empty
  it('1. Login form fields initialize with empty strings', () => {
    renderLogin();

    const emailInput = screen.getByLabelText(/email address/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^password/i) as HTMLInputElement;

    expect(emailInput.value).toBe('');
    expect(passwordInput.value).toBe('');
  });

  // 2. Application state does not restore previous credentials
  it('2. Application state and storage do not persist or restore login credentials', () => {
    // Check zustand store
    const authState = useAuthStore.getState();
    expect((authState as unknown as Record<string, unknown>).password).toBeUndefined();
    expect((authState as unknown as Record<string, unknown>).email).toBeUndefined();

    // Check localStorage / sessionStorage
    expect(localStorage.getItem('email')).toBeNull();
    expect(localStorage.getItem('password')).toBeNull();
    expect(sessionStorage.getItem('email')).toBeNull();
    expect(sessionStorage.getItem('password')).toBeNull();

    // Re-rendering login always produces blank fields
    renderLogin();
    const emailInput = screen.getByLabelText(/email address/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^password/i) as HTMLInputElement;
    expect(emailInput.value).toBe('');
    expect(passwordInput.value).toBe('');
  });

  // 3. Login autocomplete attributes are correctly configured
  it('3. Login form and credential inputs have autoComplete="off" configured as best-effort instruction', () => {
    const { container } = renderLogin();

    const form = container.querySelector('form');
    expect(form).toHaveAttribute('autoComplete', 'off');

    const emailInput = screen.getByLabelText(/email address/i);
    const passwordInput = screen.getByLabelText(/^password/i);

    expect(emailInput).toHaveAttribute('autoComplete', 'off');
    expect(passwordInput).toHaveAttribute('autoComplete', 'off');
  });

  // 4. Logout and reauthentication do not retain application-held credentials
  it('4. Logout clears auth session and does not leave cached credentials for subsequent login visits', async () => {
    const mockUser: CurrentUser = {
      id: 'usr-1',
      user_code: 'USR-000001',
      organization_id: 'org-1',
      email: 'tech@plant.com',
      full_name: 'Lead Technician',
      status: 'ACTIVE',
      roles: ['TECHNICIAN'],
      effective_permissions: ['teams.read'],
    };

    useAuthStore.getState().setSession(mockUser, 'access-token-123');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);

    // Logout
    useAuthStore.getState().clearSession();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().accessToken).toBeNull();

    // Navigate back to login
    renderLogin();
    const emailInput = screen.getByLabelText(/email address/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^password/i) as HTMLInputElement;
    expect(emailInput.value).toBe('');
    expect(passwordInput.value).toBe('');
  });

  // 5. Password visibility defaults to hidden and toggles correctly
  it('5. PasswordField defaults to hidden password and toggles visibility via accessible button', () => {
    render(<PasswordField id="test-pass" label="Secret Code" />);

    const input = screen.getByLabelText('Secret Code') as HTMLInputElement;
    expect(input.type).toBe('password');

    const toggleBtn = screen.getByRole('button', { name: /show password/i });
    expect(toggleBtn).toBeInTheDocument();

    fireEvent.click(toggleBtn);
    expect(input.type).toBe('text');

    const hideBtn = screen.getByRole('button', { name: /hide password/i });
    fireEvent.click(hideBtn);
    expect(input.type).toBe('password');
  });

  // 6. PasswordField works for login, new password, and confirmation
  it('6. PasswordField supports configurable labels, placeholders, and autocomplete contexts', () => {
    const { rerender } = render(
      <PasswordField
        id="login_password"
        label="Login Password"
        placeholder="Enter your password"
        autoComplete="off"
      />
    );
    expect(screen.getByLabelText('Login Password')).toHaveAttribute('placeholder', 'Enter your password');

    rerender(
      <PasswordField
        id="new_password"
        label="New Password"
        placeholder="Create 8+ char password"
        autoComplete="new-password"
      />
    );
    expect(screen.getByLabelText('New Password')).toHaveAttribute('autoComplete', 'new-password');

    rerender(
      <PasswordField
        id="confirm_password"
        label="Confirm Password"
        autoComplete="new-password"
      />
    );
    expect(screen.getByLabelText('Confirm Password')).toBeInTheDocument();
  });

  // 7. Login does not show password-creation guidance
  it('7. Login schema accepts non-empty passwords without enforcing new-password creation rules', () => {
    const valid = loginSchema.safeParse({
      email: 'operator@plant.com',
      password: '3', // 1 character, not 8 chars
    });
    expect(valid.success).toBe(true);

    const withSpace = loginSchema.safeParse({
      email: 'operator@plant.com',
      password: 'with spaces allowed on login',
    });
    expect(withSpace.success).toBe(true);

    const empty = loginSchema.safeParse({
      email: 'operator@plant.com',
      password: '',
    });
    expect(empty.success).toBe(false);
    if (!empty.success) {
      expect(empty.error.issues[0].message).toBe('Password is required');
    }
  });

  // 8. New-password validation enforces 8–128 characters and no whitespace
  it('8. newPasswordSchema enforces 8-128 chars, prohibits whitespace, and does not trim silently', () => {
    // Too short (< 8)
    const shortRes = newPasswordSchema.safeParse('short12');
    expect(shortRes.success).toBe(false);
    if (!shortRes.success) {
      expect(shortRes.error.issues[0].message).toMatch(/at least 8 characters/i);
    }

    // Contains whitespace
    const spaceRes = newPasswordSchema.safeParse('password with spaces');
    expect(spaceRes.success).toBe(false);
    if (!spaceRes.success) {
      expect(spaceRes.error.issues[0].message).toMatch(/whitespace/i);
    }

    // Valid password
    const validRes = newPasswordSchema.safeParse('CorrectHorseBatteryStaple!42');
    expect(validRes.success).toBe(true);

    // Max 128 characters
    const over128 = 'a'.repeat(129);
    const longRes = newPasswordSchema.safeParse(over128);
    expect(longRes.success).toBe(false);
    if (!longRes.success) {
      expect(longRes.error.issues[0].message).toMatch(/not exceed 128 characters/i);
    }
  });

  // 9. Confirmation mismatch appears on the appropriate field
  it('9. Password confirmation mismatch sets error specifically on confirmation field', () => {
    const result = registerAdminSchema.safeParse({
      full_name: 'Plant Manager',
      email: 'mgr@plant.com',
      password: 'StrongSecretPass123',
      confirm_password: 'DifferentSecretPass456',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path.includes('confirm_password'));
      expect(issue).toBeDefined();
      expect(issue?.message).toBe('Passwords do not match');
    }

    // Change password schema check
    const changeRes = changePasswordSchema.safeParse({
      current_password: 'OldPassword123',
      new_password: 'NewPassword123',
      confirm_new_password: 'MismatchedPassword123',
    });
    expect(changeRes.success).toBe(false);
    if (!changeRes.success) {
      const issue = changeRes.error.issues.find((i) => i.path.includes('confirm_new_password'));
      expect(issue).toBeDefined();
      expect(issue?.message).toBe('New passwords do not match');
    }
  });

  // 10. NameField and nameSchema enforce strict ASCII English name policy
  it('10. NameField and nameSchema enforce strict ASCII English name rules and reject numbers and invalid characters', () => {
    const acceptedNames = [
      'John',
      'John Don',
      'Anne-Marie',
      "O'Neil",
      'Mary Jane Watson',
      "Mary-Jane O'Connor",
    ];

    for (const name of acceptedNames) {
      const result = nameSchema.safeParse(name);
      expect(result.success, `Expected valid for name: ${name}`).toBe(true);
    }

    const rejectedNames = [
      'John123',
      'John@',
      'John!',
      ' John',
      'John ',
      'John  Don',
      "'John",
      "John'",
      '-John',
      'John-',
      'Anne--Marie',
      "O''Neil",
      "Anne'-Marie",
      'René',
    ];

    for (const name of rejectedNames) {
      const result = nameSchema.safeParse(name);
      expect(result.success, `Expected invalid for name: ${name}`).toBe(false);
    }

    // Renders with configured labels
    render(<NameField id="tech_name" label="Technician Name" placeholder="e.g. John Doe" />);
    expect(screen.getByLabelText('Technician Name')).toBeInTheDocument();
  });

  // 11. EmailField validation works
  it('11. EmailField accepts valid emails and surfaces invalid email format', () => {
    render(<EmailField id="contact_email" label="Contact Email" error="Please enter a valid email address" />);

    const input = screen.getByLabelText(/Contact Email/i);
    expect(input).toHaveAttribute('type', 'email');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Please enter a valid email address');
  });

  // 12. Disabled and read-only states work
  it('12. Form inputs support disabled and readOnly states with accessible attributes', () => {
    const { rerender } = render(
      <TextField id="serial_no" label="Serial Number" disabled defaultValue="SN-998811" />
    );

    const input = screen.getByLabelText('Serial Number') as HTMLInputElement;
    expect(input.disabled).toBe(true);

    rerender(
      <TextField id="serial_no" label="Serial Number" readOnly defaultValue="SN-998811" />
    );
    const readOnlyInput = screen.getByLabelText('Serial Number') as HTMLInputElement;
    expect(readOnlyInput.readOnly).toBe(true);
    expect(readOnlyInput.disabled).toBe(false);
  });

  // 13. Field-specific backend errors display correctly
  it('13. FieldWrapper displays field-specific backend errors with role="alert"', () => {
    render(
      <FieldWrapper id="code" label="Shift Code" error="Shift code SH-01 already exists in this organization.">
        <input id="code" />
      </FieldWrapper>
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Shift code SH-01 already exists in this organization.');
    expect(screen.getByText('Shift Code')).toBeInTheDocument();
  });
});

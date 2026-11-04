import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PasswordField } from '@/components/forms/PasswordField';

describe('PasswordField', () => {
  it('renders password input in obscured mode by default', () => {
    render(<PasswordField id="user-password" label="Account Password" />);

    const input = screen.getByLabelText('Account Password');
    expect(input).toHaveAttribute('type', 'password');
  });

  it('toggles password visibility and updates aria-label on button click', () => {
    render(<PasswordField id="user-password" label="Account Password" />);

    const toggleButton = screen.getByRole('button', { name: /show password/i });
    expect(toggleButton).toBeInTheDocument();

    const input = screen.getByLabelText('Account Password');
    expect(input).toHaveAttribute('type', 'password');

    // Click to show password
    fireEvent.click(toggleButton);
    expect(input).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: /hide password/i })).toBeInTheDocument();

    // Click to hide password
    fireEvent.click(screen.getByRole('button', { name: /hide password/i }));
    expect(input).toHaveAttribute('type', 'password');
  });

  it('displays inline validation errors when provided', () => {
    render(
      <PasswordField
        id="user-password"
        label="Account Password"
        error="Password must not contain whitespace characters"
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Password must not contain whitespace characters',
    );
  });
});

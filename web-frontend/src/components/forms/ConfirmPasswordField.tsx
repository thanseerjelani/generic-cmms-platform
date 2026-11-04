import { forwardRef } from 'react';

import { PasswordField, type PasswordFieldProps } from './PasswordField';

export const ConfirmPasswordField = forwardRef<HTMLInputElement, PasswordFieldProps>(
  ({ id = 'confirm_password', label = 'Confirm Password', autoComplete = 'new-password', ...props }, ref) => {
    return (
      <PasswordField
        id={id}
        ref={ref}
        label={label}
        autoComplete={autoComplete}
        {...props}
      />
    );
  }
);

ConfirmPasswordField.displayName = 'ConfirmPasswordField';

import { forwardRef, useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';

import { TextField, type TextFieldProps } from './TextField';

export interface PasswordFieldProps extends Omit<TextFieldProps, 'type' | 'leftIcon' | 'rightIcon'> {
  showPasswordToggle?: boolean;
}

export const PasswordField = forwardRef<HTMLInputElement, PasswordFieldProps>(
  (
    {
      id,
      label = 'Password',
      placeholder = '••••••••',
      autoComplete = 'current-password',
      showPasswordToggle = true,
      ...props
    },
    ref
  ) => {
    const [visible, setVisible] = useState(false);

    const toggleButton = showPasswordToggle ? (
      <button
        type="button"
        onClick={() => setVisible(!visible)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        className="rounded p-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    ) : undefined;

    return (
      <TextField
        id={id}
        ref={ref}
        type={visible ? 'text' : 'password'}
        label={label}
        placeholder={placeholder}
        autoComplete={autoComplete}
        leftIcon={<Lock className="h-4 w-4" />}
        rightIcon={toggleButton}
        {...props}
      />
    );
  }
);

PasswordField.displayName = 'PasswordField';

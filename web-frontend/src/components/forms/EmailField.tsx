import { forwardRef } from 'react';
import { Mail } from 'lucide-react';

import { TextField, type TextFieldProps } from './TextField';

export const EmailField = forwardRef<HTMLInputElement, Omit<TextFieldProps, 'leftIcon' | 'type'>>(
  ({ id, label = 'Email Address', placeholder = 'name@company.com', autoComplete = 'email', ...props }, ref) => {
    return (
      <TextField
        id={id}
        ref={ref}
        type="email"
        label={label}
        placeholder={placeholder}
        autoComplete={autoComplete}
        leftIcon={<Mail className="h-4 w-4" />}
        {...props}
      />
    );
  }
);

EmailField.displayName = 'EmailField';

import React, { forwardRef } from 'react';
import { AtSign } from 'lucide-react';

import { sanitizeUsernameInput } from './sanitizers';
import { TextField, type TextFieldProps } from './TextField';

export interface UsernameFieldProps extends Omit<TextFieldProps, 'type' | 'leftIcon'> {
  minLength?: number;
  maxLength?: number;
}

/**
 * Strict UsernameField Component.
 *
 * Enforces alphanumeric plus '.', '_', '-' characters without spaces.
 */
export const UsernameField = forwardRef<HTMLInputElement, UsernameFieldProps>(
  (
    {
      id,
      label = 'Username',
      placeholder = 'e.g. j_doe.01',
      autoComplete = 'username',
      maxLength = 30,
      minLength = 3,
      onChange,
      ...props
    },
    ref
  ) => {
    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const original = e.target.value;
      const sanitized = sanitizeUsernameInput(original, maxLength);

      if (original !== sanitized) {
        const cursor = e.target.selectionStart ?? original.length;
        const diff = original.length - sanitized.length;
        const newCursor = Math.max(0, cursor - diff);

        e.target.value = sanitized;
        requestAnimationFrame(() => {
          e.target.setSelectionRange(newCursor, newCursor);
        });
      }

      onChange?.(e);
    };

    return (
      <TextField
        id={id}
        ref={ref}
        type="text"
        label={label}
        placeholder={placeholder}
        autoComplete={autoComplete}
        maxLength={maxLength}
        minLength={minLength}
        leftIcon={<AtSign className="h-4 w-4" />}
        onChange={handleChange}
        {...props}
      />
    );
  }
);

UsernameField.displayName = 'UsernameField';

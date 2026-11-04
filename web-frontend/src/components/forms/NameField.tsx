import React, { forwardRef } from 'react';
import { User } from 'lucide-react';

import { sanitizeNameInput } from './sanitizers';
import { TextField, type TextFieldProps } from './TextField';

export interface NameFieldProps extends Omit<TextFieldProps, 'leftIcon' | 'type'> {
  /**
   * Maximum allowed characters. Defaults to 150.
   */
  maxLength?: number;
}

export const NameField = forwardRef<HTMLInputElement, NameFieldProps>(
  (
    {
      id,
      label = 'Full Name',
      placeholder = 'e.g. John Doe',
      autoComplete = 'name',
      maxLength = 150,
      onChange,
      ...props
    },
    ref
  ) => {
    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const original = e.target.value;
      const sanitized = sanitizeNameInput(original, maxLength);

      if (original !== sanitized) {
        const cursor = e.target.selectionStart ?? original.length;
        const diff = original.length - sanitized.length;
        const newCursor = Math.max(0, cursor - diff);

        e.target.value = sanitized;
        // Maintain correct cursor position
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
        leftIcon={<User className="h-4 w-4" />}
        maxLength={maxLength}
        onChange={handleChange}
        {...props}
      />
    );
  }
);

NameField.displayName = 'NameField';

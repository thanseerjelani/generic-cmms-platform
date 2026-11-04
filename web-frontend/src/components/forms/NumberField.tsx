import React, { forwardRef } from 'react';
import { Hash } from 'lucide-react';

import { sanitizeNumberInput } from './sanitizers';
import { TextField, type TextFieldProps } from './TextField';

export interface NumberFieldProps extends Omit<TextFieldProps, 'type' | 'leftIcon'> {
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
}

/**
 * Strict NumberField Component.
 *
 * Accepts strictly digits 0–9 without converting to JS Number (preserving leading zeros).
 * Uses inputMode="numeric" and pattern="[0-9]*".
 */
export const NumberField = forwardRef<HTMLInputElement, NumberFieldProps>(
  (
    {
      id,
      label,
      placeholder = 'e.g. 1042',
      maxLength,
      minLength,
      min,
      max,
      onChange,
      ...props
    },
    ref
  ) => {
    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const original = e.target.value;
      const sanitized = sanitizeNumberInput(original, maxLength);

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
        inputMode="numeric"
        pattern="[0-9]*"
        label={label}
        placeholder={placeholder}
        maxLength={maxLength}
        minLength={minLength}
        min={min}
        max={max}
        leftIcon={<Hash className="h-4 w-4" />}
        onChange={handleChange}
        {...props}
      />
    );
  }
);

NumberField.displayName = 'NumberField';

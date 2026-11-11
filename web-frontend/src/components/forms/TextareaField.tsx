import React, { forwardRef } from 'react';

import { FormField } from './FormField';

export interface TextareaFieldProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  id: string;
  label?: string;
  error?: string;
  hint?: string;
}

export const TextareaField = forwardRef<HTMLTextAreaElement, TextareaFieldProps>(
  ({ id, label, required, error, hint, className = '', rows = 3, ...props }, ref) => {
    return (
      <FormField id={id} label={label} required={required} error={error} hint={hint} className={className}>
        <textarea
          id={id}
          ref={ref}
          rows={rows}
          required={required}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          className={`w-full rounded border bg-muted/60 px-3 py-2 text-sm text-foreground transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50 ${
            error ? 'border-destructive focus-visible:ring-destructive' : 'border-border'
          }`}
          {...props}
        />
      </FormField>
    );
  }
);

TextareaField.displayName = 'TextareaField';

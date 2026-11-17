import React, { forwardRef } from 'react';

import { cn } from '@/lib/utils';
import { FloatingLabel } from '@/components/ui/floating-label-input';
import { FieldWrapper } from './FieldWrapper';
import { useFloatingLabels } from './FloatingLabelsContext';

export interface TextareaFieldProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  id: string;
  label?: string;
  error?: string;
  hint?: string;
  floating?: boolean;
}

export const TextareaField = forwardRef<HTMLTextAreaElement, TextareaFieldProps>(
  (
    { id, label, required, error, hint, className = '', rows = 3, floating, placeholder, ...props },
    ref,
  ) => {
    const isFloating = useFloatingLabels(floating);

    if (!isFloating) {
      return (
        <FieldWrapper
          id={id}
          label={label}
          required={required}
          error={error}
          hint={hint}
          className={className}
        >
          <textarea
            id={id}
            ref={ref}
            rows={rows}
            required={required}
            aria-invalid={!!error}
            aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
            placeholder={placeholder}
            className={cn(
              'w-full rounded border bg-muted/60 px-3 py-2 text-sm text-foreground transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50',
              error
                ? 'border-destructive focus-visible:ring-destructive'
                : 'border-border',
            )}
            {...props}
          />
        </FieldWrapper>
      );
    }

    return (
      <FieldWrapper id={id} required={required} error={error} hint={hint} className={className}>
        <div className="relative">
          <textarea
            id={id}
            ref={ref}
            rows={rows}
            required={required}
            aria-invalid={!!error}
            aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
            placeholder={placeholder || ' '}
            className={cn(
              'peer w-full rounded-md border bg-transparent px-3 pt-4 pb-2 text-sm text-foreground transition-colors placeholder:text-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 focus:placeholder:text-muted-foreground/70',
              error
                ? 'border-destructive focus-visible:ring-destructive'
                : 'border-input',
            )}
            {...props}
          />
          {label && (
            <FloatingLabel
              htmlFor={id}
              className={cn(
                'peer-placeholder-shown:top-4 peer-placeholder-shown:translate-y-0',
                error && 'text-destructive peer-focus:text-destructive',
              )}
            >
              {label}
              {required && (
                <span className="ml-1 text-destructive" aria-hidden="true">
                  *
                </span>
              )}
            </FloatingLabel>
          )}
        </div>
      </FieldWrapper>
    );
  },
);

TextareaField.displayName = 'TextareaField';

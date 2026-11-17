import React, { forwardRef } from 'react';
import { ChevronDown } from 'lucide-react';

import { cn } from '@/lib/utils';
import { FloatingLabel } from '@/components/ui/floating-label-input';
import { FieldWrapper } from './FieldWrapper';
import { useFloatingLabels } from './FloatingLabelsContext';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectFieldProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  id: string;
  label?: string;
  options: SelectOption[];
  error?: string;
  hint?: string;
  placeholder?: string;
  floating?: boolean;
}

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(
  (
    {
      id,
      label,
      required,
      error,
      hint,
      placeholder,
      options,
      className = '',
      floating,
      ...props
    },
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
          <select
            id={id}
            ref={ref}
            required={required}
            aria-invalid={!!error}
            aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
            className={cn(
              'h-9 w-full rounded border bg-muted/60 px-3 py-2 text-sm text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50',
              error
                ? 'border-destructive focus-visible:ring-destructive'
                : 'border-border',
            )}
            {...props}
          >
            {placeholder && (
              <option value="" disabled>
                {placeholder}
              </option>
            )}
            {options.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))}
          </select>
        </FieldWrapper>
      );
    }

    return (
      <FieldWrapper id={id} required={required} error={error} hint={hint} className={className}>
        <div className="relative">
          <select
            id={id}
            ref={ref}
            required={required}
            aria-invalid={!!error}
            aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
            className={cn(
              'peer h-11 w-full appearance-none rounded-md border bg-transparent px-3 pt-3 pb-1 text-sm text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
              error
                ? 'border-destructive focus-visible:ring-destructive'
                : 'border-input',
            )}
            {...props}
          >
            {placeholder && (
              <option value="" disabled>
                {placeholder}
              </option>
            )}
            {options.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))}
          </select>
          {label && (
            <FloatingLabel
              htmlFor={id}
              className={cn(
                'top-2 -translate-y-4 scale-75',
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
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        </div>
      </FieldWrapper>
    );
  },
);

SelectField.displayName = 'SelectField';

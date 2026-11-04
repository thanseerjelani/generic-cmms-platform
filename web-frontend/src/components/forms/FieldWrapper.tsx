import React from 'react';

export interface FieldWrapperProps {
  id: string;
  label?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  description?: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Reusable FieldWrapper Component.
 *
 * Handles:
 * - Field label with required asterisk indicator
 * - Optional description and helper hint text
 * - Client-side and backend validation error messages with role="alert"
 * - Full accessibility associations via htmlFor and descriptive IDs
 * - Industrial Precision design tokens and consistent vertical spacing
 */
export function FieldWrapper({
  id,
  label,
  required,
  error,
  hint,
  description,
  className = '',
  children,
}: FieldWrapperProps) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <div className="flex items-center justify-between">
          <label htmlFor={id} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {label}
            {required && <span className="ml-1 text-destructive" aria-hidden="true">*</span>}
          </label>
        </div>
      )}
      {description && (
        <p id={`${id}-desc`} className="text-xs text-muted-foreground">
          {description}
        </p>
      )}
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

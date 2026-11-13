import React, { forwardRef } from 'react';

import { cn } from '@/lib/utils';
import { FloatingInput, FloatingLabel } from '@/components/ui/floating-label-input';
import { FieldWrapper } from './FieldWrapper';
import { useFloatingLabels } from './FloatingLabelsContext';

export interface TextFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label?: string;
  error?: string;
  hint?: string;
  description?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  /** Force floating label on/off; defaults to auth FloatingLabelsProvider. */
  floating?: boolean;
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(
  (
    {
      id,
      label,
      required,
      error,
      hint,
      description,
      className = '',
      leftIcon,
      rightIcon,
      disabled,
      readOnly,
      floating,
      placeholder,
      ...props
    },
    ref,
  ) => {
    const isFloating = useFloatingLabels(floating);

    const describedBy = error
      ? `${id}-error`
      : hint
        ? `${id}-hint`
        : description
          ? `${id}-desc`
          : undefined;

    if (!isFloating) {
      return (
        <FieldWrapper
          id={id}
          label={label}
          required={required}
          error={error}
          hint={hint}
          description={description}
          className={className}
        >
          <div className="relative flex items-center">
            {leftIcon && (
              <div className="pointer-events-none absolute left-3 flex items-center text-muted-foreground">
                {leftIcon}
              </div>
            )}
            <input
              id={id}
              ref={ref}
              required={required}
              disabled={disabled}
              readOnly={readOnly}
              aria-invalid={!!error}
              aria-describedby={describedBy}
              placeholder={placeholder}
              className={cn(
                'h-9 w-full rounded border bg-muted/60 px-3 py-2 text-sm text-foreground transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50 read-only:bg-muted/40 read-only:cursor-default',
                leftIcon && 'pl-9',
                rightIcon && 'pr-9',
                error
                  ? 'border-destructive focus-visible:ring-destructive'
                  : 'border-border',
              )}
              {...props}
            />
            {rightIcon && (
              <div className="absolute right-3 flex items-center text-muted-foreground">
                {rightIcon}
              </div>
            )}
          </div>
        </FieldWrapper>
      );
    }

    return (
      <FieldWrapper
        id={id}
        required={required}
        error={error}
        hint={hint}
        description={description}
        className={className}
      >
        <div className="relative">
          {leftIcon && (
            <div className="pointer-events-none absolute left-3 top-1/2 z-[1] flex -translate-y-1/2 items-center text-muted-foreground">
              {leftIcon}
            </div>
          )}
          <FloatingInput
            id={id}
            ref={ref}
            required={required}
            disabled={disabled}
            readOnly={readOnly}
            aria-invalid={!!error}
            aria-describedby={describedBy}
            placeholder={placeholder || ' '}
            className={cn(
              'h-11 bg-transparent shadow-none focus-visible:ring-2',
              leftIcon && 'pl-9',
              rightIcon && 'pr-9',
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
                leftIcon ? 'peer-placeholder-shown:start-9 start-9 peer-focus:start-2' : undefined,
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
          {rightIcon && (
            <div className="absolute right-3 top-1/2 z-[1] flex -translate-y-1/2 items-center text-muted-foreground">
              {rightIcon}
            </div>
          )}
        </div>
      </FieldWrapper>
    );
  },
);

TextField.displayName = 'TextField';

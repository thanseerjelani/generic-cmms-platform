import React, { forwardRef } from 'react';

import { FieldWrapper } from './FieldWrapper';

export interface TextFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label?: string;
  error?: string;
  hint?: string;
  description?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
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
      ...props
    },
    ref
  ) => {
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
            aria-describedby={
              error
                ? `${id}-error`
                : hint
                  ? `${id}-hint`
                  : description
                    ? `${id}-desc`
                    : undefined
            }
            className={`h-9 w-full rounded border bg-muted/60 px-3 py-2 text-sm text-foreground transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50 read-only:bg-muted/40 read-only:cursor-default ${leftIcon ? 'pl-9' : ''
              } ${rightIcon ? 'pr-9' : ''} ${error ? 'border-destructive focus-visible:ring-destructive' : 'border-border'
              }`}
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
);

TextField.displayName = 'TextField';

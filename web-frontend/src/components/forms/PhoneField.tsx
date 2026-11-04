import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  useController,
  type Control,
  type FieldPathValue,
  type FieldValues,
  type Path,
} from 'react-hook-form';
import { ChevronDown } from 'lucide-react';

import {
  DEFAULT_COUNTRY_CODE,
  getCountryInfo,
  parseE164,
  SUPPORTED_COUNTRIES,
  validatePhoneNumber,
  type SupportedCountryCode,
} from '@/lib/validation/phone.schema';
import { FieldWrapper } from './FieldWrapper';

export interface PhoneFieldProps<TFieldValues extends FieldValues = FieldValues> {
  id: string;
  name?: Path<TFieldValues>;
  control?: Control<TFieldValues>;
  value?: string;
  onChange?: (e164: string) => void;
  onBlur?: () => void;
  label?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  error?: string;
  hint?: string;
  description?: string;
  defaultCountry?: SupportedCountryCode;
  className?: string;
}

interface PhoneFieldBaseProps {
  id: string;
  value?: string;
  onChange?: (e164: string) => void;
  onBlur?: () => void;
  label?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  error?: string;
  hint?: string;
  description?: string;
  defaultCountry?: SupportedCountryCode;
  className?: string;
}

const PhoneFieldBase = forwardRef<HTMLInputElement, PhoneFieldBaseProps>(
  (
    {
      id,
      value: propValue,
      onChange: propOnChange,
      onBlur: propOnBlur,
      label = 'Mobile / Phone Number',
      placeholder,
      required = false,
      disabled = false,
      readOnly = false,
      error: propError,
      hint,
      description,
      defaultCountry = DEFAULT_COUNTRY_CODE,
      className = '',
    },
    forwardedRef
  ) => {
    const initialParsed = parseE164(propValue, defaultCountry);
    const [selectedCountry, setSelectedCountry] = useState<SupportedCountryCode>(
      initialParsed.country
    );
    const [nationalDigits, setNationalDigits] = useState<string>(initialParsed.nationalNumber);
    const [localError, setLocalError] = useState<string | null>(null);

    // Track last emitted E.164 to ignore round-trip echoes from RHF
    const lastEmitted = useRef<string>(propValue ?? '');

    const inputRef = useRef<HTMLInputElement>(null);
    useImperativeHandle(forwardedRef, () => inputRef.current as HTMLInputElement);

    // Sync external resets (form.reset()) — ignore echoes of our own emissions
    useEffect(() => {
      const incoming = propValue ?? '';
      if (incoming === lastEmitted.current) return;
      const parsed = parseE164(incoming, defaultCountry);
      setSelectedCountry(parsed.country);
      setNationalDigits(parsed.nationalNumber);
      setLocalError(null);
      lastEmitted.current = incoming;
    }, [propValue, defaultCountry]);

    const countryInfo = getCountryInfo(selectedCountry);

    const emitChange = (digits: string, country: SupportedCountryCode) => {
      if (!digits) {
        setLocalError(required ? 'Phone number is required' : null);
        lastEmitted.current = '';
        propOnChange?.('');
        return;
      }

      const res = validatePhoneNumber(digits, country);

      // Show error only when there is an explicit error message (bad leading digit or wrong complete number)
      // Do NOT show "too short" errors while the user is still typing
      setLocalError(res.error ?? null);

      const info = getCountryInfo(country);
      const emitted = res.isValid ? (res.e164 ?? '') : `${info.callingCode}${digits}`;
      lastEmitted.current = emitted;
      propOnChange?.(emitted);
    };

    const handleCountryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
      const newCountry = e.target.value as SupportedCountryCode;
      setSelectedCountry(newCountry);
      // Clear digits and errors when switching country
      setNationalDigits('');
      setLocalError(null);
      lastEmitted.current = '';
      propOnChange?.('');
    };

    const handleDigitsChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      // Strip non-digits; maxLength on the input enforces the hard cap
      const clean = e.target.value.replace(/\D/g, '');
      setNationalDigits(clean);
      emitChange(clean, selectedCountry);
    };

    const displayError = propError || localError || undefined;

    return (
      <FieldWrapper
        id={id}
        label={label}
        required={required}
        error={displayError}
        hint={hint}
        description={description}
        className={className}
      >
        <div
          className={`flex rounded-md border bg-card shadow-sm transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:border-transparent ${
            displayError ? 'border-destructive focus-within:ring-destructive' : 'border-border'
          } ${disabled ? 'opacity-50 cursor-not-allowed bg-muted/40' : ''}`}
        >
          {/* Country selector — 30% — shows calling code only (+91, +1, +44) */}
          <div
            className="relative border-r border-border bg-muted/30 flex items-center"
            style={{ width: '30%' }}
          >
            <select
              id={`${id}-country`}
              aria-label="Country calling code"
              value={selectedCountry}
              onChange={handleCountryChange}
              disabled={disabled || readOnly}
              className="h-10 w-full pl-2.5 pr-7 bg-transparent text-xs font-mono font-semibold text-foreground appearance-none focus:outline-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            >
              {SUPPORTED_COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.callingCode}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-1.5 top-3.5 h-3.5 w-3.5 text-muted-foreground" />
          </div>

          {/* National digits input — 70% — hard capped to country digit length */}
          <input
            id={id}
            ref={inputRef}
            type="tel"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder={placeholder ?? countryInfo.placeholder}
            value={nationalDigits}
            maxLength={countryInfo.digitLength}
            onChange={handleDigitsChange}
            onBlur={propOnBlur}
            disabled={disabled}
            readOnly={readOnly}
            aria-invalid={!!displayError}
            aria-describedby={displayError ? `${id}-error` : hint ? `${id}-hint` : undefined}
            style={{ width: '70%' }}
            className="h-10 min-w-0 px-3 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 font-mono"
          />
        </div>
      </FieldWrapper>
    );
  }
);

PhoneFieldBase.displayName = 'PhoneFieldBase';

function PhoneFieldControlled<TFieldValues extends FieldValues = FieldValues>({
  control,
  name,
  defaultValue,
  forwardedRef,
  ...props
}: PhoneFieldProps<TFieldValues> & {
  control: Control<TFieldValues>;
  name: Path<TFieldValues>;
  defaultValue?: FieldPathValue<TFieldValues, Path<TFieldValues>>;
  forwardedRef: React.ForwardedRef<HTMLInputElement>;
}) {
  const {
    field: { value, onChange, onBlur, ref },
    fieldState: { error },
  } = useController({
    name,
    control,
    defaultValue,
  });

  return (
    <PhoneFieldBase
      {...props}
      ref={(element) => {
        ref(element);
        if (typeof forwardedRef === 'function') {
          forwardedRef(element);
        } else if (forwardedRef) {
          forwardedRef.current = element;
        }
      }}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      error={error?.message ?? props.error}
    />
  );
}

function PhoneFieldInner<TFieldValues extends FieldValues = FieldValues>(
  props: PhoneFieldProps<TFieldValues>,
  ref: React.ForwardedRef<HTMLInputElement>
) {
  if (props.control && props.name) {
    return (
      <PhoneFieldControlled
        {...props}
        control={props.control}
        name={props.name}
        forwardedRef={ref}
      />
    );
  }

  return <PhoneFieldBase {...props} ref={ref} />;
}

export const PhoneField = forwardRef(PhoneFieldInner) as <
  TFieldValues extends FieldValues = FieldValues
>(
  props: PhoneFieldProps<TFieldValues> & { ref?: React.ForwardedRef<HTMLInputElement> }
) => React.ReactElement;

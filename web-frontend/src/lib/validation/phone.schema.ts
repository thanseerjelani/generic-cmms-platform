import { z } from 'zod';

// Only the three requested countries
export type SupportedCountryCode = 'IN' | 'US' | 'GB';

export interface CountryInfo {
  code: SupportedCountryCode;
  callingCode: string;
  /** How many national digits are expected */
  digitLength: number;
  /**
   * Regex tested against the full national digit string.
   * Shown as a validation error only when the digits are complete (length === digitLength)
   * or when the leading digit already makes the number definitively invalid.
   */
  validPattern: RegExp;
  /** Short, user-friendly hint shown as placeholder */
  placeholder: string;
  /** Human-readable format hint shown in error messages */
  formatHint: string;
}

export const SUPPORTED_COUNTRIES: CountryInfo[] = [
  {
    code: 'IN',
    callingCode: '+91',
    digitLength: 10,
    // Must start with 6, 7, 8, or 9
    validPattern: /^[6-9]\d{9}$/,
    placeholder: 'Enter Mobile Number',
    formatHint: 'Must be 10 digits starting with 6, 7, 8 or 9',
  },
  {
    code: 'US',
    callingCode: '+1',
    digitLength: 10,
    // Area code first digit must be 2-9; subscriber first digit must be 2-9
    validPattern: /^[2-9]\d{2}[2-9]\d{6}$/,
    placeholder: 'Enter Mobile Number',
    formatHint: 'Must be 10 digits (area code cannot start with 0 or 1)',
  },
  {
    code: 'GB',
    callingCode: '+44',
    digitLength: 10,
    // UK mobile numbers start with 7 (07xxx without the leading 0)
    validPattern: /^7\d{9}$/,
    placeholder: 'Enter Mobile Number',
    formatHint: 'Must be 10 digits starting with 7 (mobile)',
  },
];

export const DEFAULT_COUNTRY_CODE: SupportedCountryCode = 'IN';

export function getCountryInfo(code: SupportedCountryCode): CountryInfo {
  return SUPPORTED_COUNTRIES.find((c) => c.code === code) ?? SUPPORTED_COUNTRIES[0];
}

/**
 * Returns whether the leading digit is already definitively invalid for the country.
 * Used to show an error immediately rather than waiting for full length.
 */
export function isLeadingDigitInvalid(digits: string, country: SupportedCountryCode): boolean {
  if (!digits) return false;
  const info = getCountryInfo(country);
  // Test leading digit(s) against the start of the valid pattern
  switch (country) {
    case 'IN':
      return !/^[6-9]/.test(digits);
    case 'US':
      return !/^[2-9]/.test(digits);
    case 'GB':
      return !/^7/.test(digits);
    default:
      return false;
  }
  return !info.validPattern.test(digits);
}

/**
 * Validate national digits against the country rules.
 * Returns error only when the number is complete (matches digitLength) or has a bad leading digit.
 */
export function validatePhoneNumber(
  digits: string,
  country: SupportedCountryCode
): { isValid: boolean; e164?: string; error?: string } {
  const cleanDigits = digits.replace(/\D/g, '');

  if (!cleanDigits) {
    return { isValid: false };
  }

  const info = getCountryInfo(country);

  // Leading digit is already definitively wrong — show error immediately
  if (isLeadingDigitInvalid(cleanDigits, country)) {
    return {
      isValid: false,
      error: info.formatHint,
    };
  }

  // Not enough digits yet — no error, just not valid
  if (cleanDigits.length < info.digitLength) {
    return { isValid: false };
  }

  // Too many digits — clamp (shouldn't reach here due to maxLength on input, but defensive)
  if (cleanDigits.length > info.digitLength) {
    return { isValid: false, error: info.formatHint };
  }

  // Exact length — validate full pattern
  if (!info.validPattern.test(cleanDigits)) {
    return { isValid: false, error: info.formatHint };
  }

  return {
    isValid: true,
    e164: `${info.callingCode}${cleanDigits}`,
  };
}

/**
 * Parse an existing E.164 value back into country + national digits.
 * Falls back to India if the prefix doesn't match a supported country.
 */
export function parseE164(
  value: string | null | undefined,
  fallbackCountry: SupportedCountryCode = DEFAULT_COUNTRY_CODE
): { country: SupportedCountryCode; nationalNumber: string } {
  if (!value?.trim()) {
    return { country: fallbackCountry, nationalNumber: '' };
  }

  const trimmed = value.trim();

  // Try to match calling code prefix (order matters for +1 ambiguity — no CA here so no issue)
  for (const c of SUPPORTED_COUNTRIES) {
    if (trimmed.startsWith(c.callingCode)) {
      const national = trimmed.slice(c.callingCode.length).replace(/\D/g, '');
      return { country: c.code, nationalNumber: national };
    }
  }

  // No E.164 prefix — treat as raw digits for fallback country
  const digitsOnly = trimmed.replace(/\D/g, '');
  return { country: fallbackCountry, nationalNumber: digitsOnly };
}

/**
 * Reusable Zod schema for a phone field value (E.164 string produced by PhoneField).
 */
export function createPhoneSchema(required = false) {
  const base = z.string().refine(
    (val) => {
      const trimmed = val.trim();
      if (!trimmed) return !required;
      // Must start with a supported calling code and pass country validation
      for (const c of SUPPORTED_COUNTRIES) {
        if (trimmed.startsWith(c.callingCode)) {
          const national = trimmed.slice(c.callingCode.length).replace(/\D/g, '');
          return c.validPattern.test(national);
        }
      }
      return false;
    },
    { message: 'Please enter a valid phone number' }
  );

  if (required) {
    return base.refine((val) => val.trim().length > 0, {
      message: 'Phone number is required',
    });
  }

  return base.optional().or(z.literal(''));
}

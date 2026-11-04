import { z } from 'zod';
import { createPhoneSchema } from './phone.schema';

/**
 * Strict ASCII English Name Pattern.
 *
 * Rules:
 * - English uppercase letters (A-Z) and lowercase letters (a-z).
 * - A single normal space between words.
 * - Apostrophe (') and hyphen (-) permitted ONLY when positioned between letters.
 * - Rejects numbers, symbols, accented characters, leading/trailing spaces, and consecutive delimiters.
 *
 * NOTE: This is an intentionally strict ASCII-English name policy that does not support
 * accented or non-Latin letters.
 */
export const STRICT_NAME_REGEX = /^[A-Za-z]+(?:['\- ][A-Za-z]+)*$/;

/**
 * Factory for configurable strict name validation schemas.
 */
export function createNameSchema(minLength: number = 2, maxLength: number = 150) {
  return z
    .string()
    .min(minLength, `Name must be at least ${minLength} characters`)
    .max(maxLength, `Name must not exceed ${maxLength} characters`)
    .regex(
      STRICT_NAME_REGEX,
      "Name must contain only English letters with single spaces, hyphens, or apostrophes between letters (e.g. John, Anne-Marie, O'Neil)"
    );
}

export const nameSchema = createNameSchema(2, 150);

/**
 * Strict Username Pattern.
 *
 * Allowed:
 * - A-Z, a-z, 0-9, period (.), underscore (_), hyphen (-)
 * - No whitespace anywhere.
 * - No other special characters.
 */
export const STRICT_USERNAME_REGEX = /^[A-Za-z0-9._-]+$/;

/**
 * Factory for configurable strict username validation schemas.
 */
export function createUsernameSchema(minLength: number = 3, maxLength: number = 30) {
  return z
    .string()
    .min(minLength, `Username must be at least ${minLength} characters`)
    .max(maxLength, `Username must not exceed ${maxLength} characters`)
    .regex(
      STRICT_USERNAME_REGEX,
      'Username may only contain letters, numbers, periods, underscores, and hyphens without spaces'
    );
}

export const usernameSchema = createUsernameSchema(3, 30);
export type UsernameFormData = z.infer<typeof usernameSchema>;

/**
 * Factory for digits-only numeric validation schemas.
 */
export function createDigitsOnlySchema(options?: {
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  required?: boolean;
}) {
  const { minLength, maxLength, min, max, required = false } = options || {};

  return z
    .string()
    .refine((val) => {
      const trimmed = val.trim();
      if (!trimmed) return !required;
      return /^\d+$/.test(trimmed);
    }, 'Must contain only digits 0–9')
    .refine((val) => {
      const trimmed = val.trim();
      if (!trimmed) return true;
      if (minLength !== undefined && trimmed.length < minLength) return false;
      if (maxLength !== undefined && trimmed.length > maxLength) return false;
      return true;
    }, `Length must be between ${minLength ?? 0} and ${maxLength ?? 'any'} digits`)
    .refine((val) => {
      const trimmed = val.trim();
      if (!trimmed) return true;
      const num = Number(trimmed);
      if (min !== undefined && num < min) return false;
      if (max !== undefined && num > max) return false;
      return true;
    }, `Numeric value must be between ${min ?? 0} and ${max ?? 'any'}`);
}

export const digitsOnlySchema = createDigitsOnlySchema();

/**
 * User Edit Schema.
 */
export const userEditSchema = z.object({
  full_name: nameSchema,
  preferred_display_name: z.string().max(150, 'Must not exceed 150 characters').optional().or(z.literal('')),
  mobile_number: createPhoneSchema(false),
  employee_id: z.string().optional(),
  department_id: z.string().optional(),
});

export type UserEditFormData = z.infer<typeof userEditSchema>;

export const preferredDisplayNameSchema = z.object({
  preferred_display_name: z.string().max(150, 'Must not exceed 150 characters').optional().or(z.literal('')),
});

export type PreferredDisplayNameFormData = z.infer<typeof preferredDisplayNameSchema>;

export const emailChangeSchema = z.object({
  new_email: z.string().email('Please enter a valid email address'),
});

export type EmailChangeFormData = z.infer<typeof emailChangeSchema>;

/**
 * User Invitation Schema.
 */
export const userInviteSchema = z.object({
  full_name: nameSchema,
  email: z.string().email('Please enter a valid email address'),
  role_code: z.string().min(1, 'Please select a role'),
  department_id: z.string().optional(),
  mobile_number: createPhoneSchema(false),
  employee_id: z.string().optional(),
});

export type UserInviteFormData = z.infer<typeof userInviteSchema>;

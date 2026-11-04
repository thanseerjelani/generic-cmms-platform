import { z } from 'zod';

/**
 * Shared Password Creation Schema Fragment.
 *
 * Implements the authoritative backend password policy:
 * - Minimum 8 characters
 * - Maximum 128 characters
 * - No whitespace characters
 * - No composition restrictions (no forced uppercase/digits/symbols)
 * - Input is preserved exactly without trimming or silent truncation
 */
export const newPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must not exceed 128 characters')
  .refine((val) => !/\s/.test(val), {
    message: 'Password must not contain whitespace characters',
  });

/**
 * Login Schema.
 * Requires a valid email and a non-empty password.
 * Crucially does NOT expose new-password creation rules during login.
 */
export const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export type LoginFormData = z.infer<typeof loginSchema>;

/**
 * First-Run Admin Registration Schema.
 */
export const registerAdminSchema = z
  .object({
    full_name: z
      .string()
      .min(2, 'Full name must be at least 2 characters')
      .max(150, 'Full name must not exceed 150 characters')
      .refine((val) => val.trim().length > 0, {
        message: 'Full name cannot be blank',
      }),
    email: z.string().email('Please enter a valid email address'),
    password: newPasswordSchema,
    confirm_password: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: 'Passwords do not match',
    path: ['confirm_password'],
  });

export type RegisterAdminFormData = z.infer<typeof registerAdminSchema>;

/**
 * Setup Resume Schema.
 */
export const setupResumeSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export type SetupResumeFormData = z.infer<typeof setupResumeSchema>;

/**
 * Accept Invitation Schema.
 */
export const acceptInvitationSchema = z
  .object({
    token: z.string().min(10, 'A valid invitation token is required'),
    password: newPasswordSchema,
    confirm_password: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: 'Passwords do not match',
    path: ['confirm_password'],
  });

export type AcceptInvitationFormData = z.infer<typeof acceptInvitationSchema>;

/**
 * Password Change Schema.
 */
export const changePasswordSchema = z
  .object({
    current_password: z.string().min(1, 'Current password is required'),
    new_password: newPasswordSchema,
    confirm_new_password: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.new_password === data.confirm_new_password, {
    message: 'New passwords do not match',
    path: ['confirm_new_password'],
  });

export type ChangePasswordFormData = z.infer<typeof changePasswordSchema>;

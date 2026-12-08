import { z } from 'zod';

/**
 * Organization Setup Schema (Installation Finalization Wizard).
 */
export const orgSetupSchema = z.object({
  name: z.string().min(2, 'Organization name must be at least 2 characters').max(100),
  industry: z.string().min(2, 'Industry must be at least 2 characters').max(100),
  country_code: z.string().length(2, 'Country code must be exactly 2 characters (ISO 3166-1 alpha-2)'),
  timezone: z.string().min(2, 'Timezone is required'),
  currency_code: z.string().length(3, 'Currency code must be 3 characters (ISO 4217)'),
  estimated_team_size_range: z.string().optional(),
  website: z.string().url('Must be a valid URL (e.g. https://acme.com)').optional().or(z.literal('')),
  address: z.string().optional(),
  default_work_order_priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  require_work_order_approval: z.boolean().default(true),
  working_days: z.array(z.number().int().min(1).max(7)).default([1, 2, 3, 4, 5]),
});

export type OrgSetupFormData = z.infer<typeof orgSetupSchema>;

/**
 * Organization Profile Schema (Settings Page).
 */
export const orgProfileSchema = z.object({
  website: z.string().url('Must be a valid URL').optional().or(z.literal('')),
  address: z.string().optional(),
  timezone: z.string().min(2, 'Timezone is required'),
});

export type OrgProfileFormData = z.infer<typeof orgProfileSchema>;

/**
 * Operating / Maintenance Policies Schema (Settings Page).
 */
export const orgPolicySchema = z.object({
  default_work_order_priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  require_work_order_approval: z.boolean(),
});

export type OrgPolicyFormData = z.infer<typeof orgPolicySchema>;

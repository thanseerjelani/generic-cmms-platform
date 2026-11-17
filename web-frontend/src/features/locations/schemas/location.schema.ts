/**
 * Zod validation schemas for Location Management.
 * Follows verified backend constraints (e.g. 160-char name limit, enum values).
 */

import { z } from 'zod';

export const LOCATION_NAME_MAX_LENGTH = 160;
export const LOCATION_CODE_MAX_LENGTH = 40;
export const LOCATION_BARCODE_MAX_LENGTH = 160;
export const LOCATION_DESCRIPTION_MAX_LENGTH = 1000;

export const locationStatusSchema = z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']);

export const teamResponsibilityTypeSchema = z.enum(['PRIMARY', 'SUPPORTING']);

export const locationListParamsSchema = z.object({
  parent_id: z.string().uuid().optional().nullable(),
  is_root: z.boolean().optional(),
  status: locationStatusSchema.or(z.string()).optional(),
  type_code: z.string().max(40).optional(),
  search: z.string().max(100).optional(),
  page: z.number().int().min(1).default(1),
  page_size: z.number().int().min(1).max(200).default(50),
});

export const locationTreeParamsSchema = z.object({
  root_id: z.string().uuid().optional().nullable(),
  max_depth: z.number().int().min(1).max(10).default(5),
});

// ── Location Form & Mutation Validation Schemas ──────────────────────────────

export const locationNameSchema = z
  .string()
  .trim()
  .min(1, 'Location name is required')
  .max(LOCATION_NAME_MAX_LENGTH, `Location name cannot exceed ${LOCATION_NAME_MAX_LENGTH} characters`);

export const locationCodeSchema = z
  .string()
  .trim()
  .max(LOCATION_CODE_MAX_LENGTH, `Location code cannot exceed ${LOCATION_CODE_MAX_LENGTH} characters`)
  .optional()
  .or(z.literal(''));

export const barcodeValueSchema = z
  .string()
  .trim()
  .max(LOCATION_BARCODE_MAX_LENGTH, `Barcode value cannot exceed ${LOCATION_BARCODE_MAX_LENGTH} characters`)
  .optional()
  .or(z.literal(''));

export const locationDescriptionSchema = z
  .string()
  .trim()
  .max(LOCATION_DESCRIPTION_MAX_LENGTH, `Description cannot exceed ${LOCATION_DESCRIPTION_MAX_LENGTH} characters`)
  .optional()
  .or(z.literal(''));

/**
 * Zod validation schema for Location creation.
 */
export const locationCreateSchema = z.object({
  name: locationNameSchema,
  location_type_id: z.string().uuid('Please select a valid location type'),
  parent_location_id: z.string().uuid().optional().nullable().or(z.literal('')),
  location_code: locationCodeSchema,
  description: locationDescriptionSchema,
  address: z.string().trim().max(500, 'Address cannot exceed 500 characters').optional().or(z.literal('')),
  timezone: z.string().trim().max(100).optional().or(z.literal('')),
  department_id: z.string().uuid().optional().nullable().or(z.literal('')),
  barcode_value: barcodeValueSchema,
  sort_order: z.coerce.number().int().default(0),
});

export type LocationCreateFormData = z.infer<typeof locationCreateSchema>;

/**
 * Zod validation schema for Location movement / reparenting.
 */
export const locationMoveSchema = z.object({
  version: z.number().int().positive('Current version is required for concurrency check'),
  new_parent_location_id: z.string().uuid().optional().nullable().or(z.literal('')),
});

export type LocationMoveFormData = z.infer<typeof locationMoveSchema>;

/**
 * Zod validation schema for Location metadata updating.
 */
export const locationUpdateSchema = z.object({
  version: z.number().int().nonnegative('Current version is required for concurrency check'),
  name: locationNameSchema,
  location_code: locationCodeSchema,
  description: locationDescriptionSchema,
  address: z.string().trim().max(500, 'Address cannot exceed 500 characters').optional().or(z.literal('')),
  timezone: z.string().trim().max(100).optional().or(z.literal('')),
  department_id: z.string().uuid().optional().nullable().or(z.literal('')),
  barcode_value: barcodeValueSchema,
  sort_order: z.coerce.number().int().default(0),
});

export type LocationUpdateFormData = z.infer<typeof locationUpdateSchema>;

/**
 * Zod validation schema for assigning a team responsibility.
 */
export const locationTeamAssignSchema = z.object({
  team_id: z.string().uuid('Please select a valid team'),
  responsibility_type: teamResponsibilityTypeSchema,
});

export type LocationTeamAssignFormData = z.infer<typeof locationTeamAssignSchema>;


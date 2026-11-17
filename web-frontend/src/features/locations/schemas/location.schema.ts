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


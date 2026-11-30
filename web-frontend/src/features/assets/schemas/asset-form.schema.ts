/**
 * Zod validation schemas and pure payload/form mappers for AM-4B Create/Edit Asset & Category Manager.
 */

import { z } from 'zod';
import type {
  AssetCreatePayload,
  AssetDetail,
  AssetLevel,
  AssetStatus,
  AssetStatusChangePayload,
  AssetUpdatePayload,
  CriticalityRating,
} from '@/features/assets/types/asset.types';

const ASSET_LEVEL_VALUES = [
  'UNASSIGNED',
  'COMPONENT',
  'EQUIPMENT',
  'STATION',
  'LINE',
  'AREA',
  'PLANT',
] as const;

const ASSET_STATUS_VALUES = ['ACTIVE', 'INACTIVE', 'UNDER_MAINTENANCE', 'DECOMMISSIONED'] as const;

const CRITICALITY_VALUES = ['', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;

const optionalYearSchema = z.string().refine(
  (val) => {
    const trimmed = val.trim();
    if (!trimmed) return true;
    if (!/^\d+$/.test(trimmed)) return false;
    const year = Number(trimmed);
    return Number.isInteger(year) && year >= 1900 && year <= 2100;
  },
  { message: 'Year of Manufacture must be an integer between 1900 and 2100.' }
);

const optionalNonNegativeDecimalSchema = (label: string) =>
  z.string().refine(
    (val) => {
      const trimmed = val.trim();
      if (!trimmed) return true;
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) && parsed >= 0;
    },
    { message: `${label} must be a non-negative number.` }
  );

const optionalDateSchema = z.string().refine(
  (val) => {
    const trimmed = val.trim();
    if (!trimmed) return true;
    return /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
  },
  { message: 'Enter a valid date (YYYY-MM-DD).' }
);

export const assetFormSchema = z
  .object({
    // Basic Information
    name: z
      .string()
      .transform((v) => v.trim())
      .refine((v) => v.length >= 1, { message: 'Asset Name is required.' })
      .refine((v) => v.length <= 180, {
        message: 'Asset Name must be 180 characters or fewer.',
      }),
    category_id: z.string(),
    asset_level: z.enum(ASSET_LEVEL_VALUES),
    status: z.enum(ASSET_STATUS_VALUES),
    status_change_reason: z
      .string()
      .max(500, 'Status change reason must be 500 characters or fewer.'),
    parent_asset_id: z.string().nullable(),
    location_id: z.string().nullable(),
    department_id: z.string(),
    description: z.string(),
    technical_specifications: z.string(),

    // Equipment Details
    manufacturer: z.string().max(120, 'Manufacturer must be 120 characters or fewer.'),
    model: z.string().max(120, 'Model must be 120 characters or fewer.'),
    serial_number: z.string().max(120, 'Serial Number must be 120 characters or fewer.'),
    year_of_manufacture: optionalYearSchema,
    criticality_rating: z.enum(CRITICALITY_VALUES),

    // Dates & Timeline
    installation_date: optionalDateSchema,
    commissioning_date: optionalDateSchema,
    last_maintenance_date: optionalDateSchema,
    next_maintenance_date: optionalDateSchema,

    // Performance Metrics
    planned_production_time_hours: optionalNonNegativeDecimalSchema('Planned Production Time'),
    ideal_cycle_time_minutes: optionalNonNegativeDecimalSchema('Ideal Cycle Time'),
    design_capacity: optionalNonNegativeDecimalSchema('Design Capacity'),
    capacity_unit: z.string().max(40, 'Capacity Unit must be 40 characters or fewer.'),
  })
  .superRefine((data, ctx) => {
    const hasDesignCapacity = data.design_capacity.trim().length > 0;
    const hasCapacityUnit = data.capacity_unit.trim().length > 0;
    if (hasDesignCapacity && !hasCapacityUnit) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['capacity_unit'],
        message: 'Capacity Unit is required when Design Capacity is provided.',
      });
    }
  });

export type AssetFormValues = z.infer<typeof assetFormSchema>;

export const assetCategoryFormSchema = z.object({
  name: z
    .string()
    .transform((v) => v.trim())
    .refine((v) => v.length >= 1, { message: 'Category Name is required.' })
    .refine((v) => v.length <= 120, {
      message: 'Category Name must be 120 characters or fewer.',
    }),
  description: z.string(),
});

export type AssetCategoryFormValues = z.infer<typeof assetCategoryFormSchema>;

export function getCreateAssetDefaultValues(): AssetFormValues {
  return {
    name: '',
    category_id: '',
    asset_level: 'UNASSIGNED',
    status: 'ACTIVE',
    status_change_reason: '',
    parent_asset_id: null,
    location_id: null,
    department_id: '',
    description: '',
    technical_specifications: '',
    manufacturer: '',
    model: '',
    serial_number: '',
    year_of_manufacture: '',
    criticality_rating: '',
    installation_date: '',
    commissioning_date: '',
    last_maintenance_date: '',
    next_maintenance_date: '',
    planned_production_time_hours: '',
    ideal_cycle_time_minutes: '',
    design_capacity: '',
    capacity_unit: '',
  };
}

function toMetricString(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  return String(val);
}

function normalizeAssetLevel(level: string): AssetLevel {
  return ASSET_LEVEL_VALUES.includes(level as AssetLevel) ? (level as AssetLevel) : 'UNASSIGNED';
}

function normalizeAssetStatus(status: string): AssetStatus {
  return ASSET_STATUS_VALUES.includes(status as AssetStatus) ? (status as AssetStatus) : 'ACTIVE';
}

function normalizeCriticality(rating: string | null): '' | CriticalityRating {
  if (!rating) return '';
  return CRITICALITY_VALUES.includes(rating as CriticalityRating)
    ? (rating as CriticalityRating)
    : '';
}

export function mapAssetDetailToFormValues(asset: AssetDetail): AssetFormValues {
  return {
    name: asset.name,
    category_id: asset.category?.id ?? '',
    asset_level: normalizeAssetLevel(asset.asset_level),
    status: normalizeAssetStatus(asset.status),
    status_change_reason: '',
    parent_asset_id: asset.parent?.id ?? null,
    location_id: asset.location?.id ?? null,
    department_id: asset.department?.id ?? '',
    description: asset.description ?? '',
    technical_specifications: asset.technical_specifications ?? '',
    manufacturer: asset.manufacturer ?? '',
    model: asset.model ?? '',
    serial_number: asset.serial_number ?? '',
    year_of_manufacture:
      asset.year_of_manufacture !== null && asset.year_of_manufacture !== undefined
        ? String(asset.year_of_manufacture)
        : '',
    criticality_rating: normalizeCriticality(asset.criticality_rating),
    installation_date: asset.installation_date ?? '',
    commissioning_date: asset.commissioning_date ?? '',
    last_maintenance_date: asset.last_maintenance_date ?? '',
    next_maintenance_date: asset.next_maintenance_date ?? '',
    planned_production_time_hours: toMetricString(asset.planned_production_time_hours),
    ideal_cycle_time_minutes: toMetricString(asset.ideal_cycle_time_minutes),
    design_capacity: toMetricString(asset.design_capacity),
    capacity_unit: asset.capacity_unit ?? '',
  };
}

function cleanOptionalText(val: string): string | null {
  const trimmed = val.trim();
  return trimmed ? trimmed : null;
}

function parseOptionalInt(val: string): number | null {
  const trimmed = val.trim();
  return trimmed ? Number(trimmed) : null;
}

function parseOptionalDecimalString(val: string): string | null {
  const trimmed = val.trim();
  return trimmed ? trimmed : null;
}

function parseOptionalDate(val: string): string | null {
  const trimmed = val.trim();
  return trimmed ? trimmed : null;
}

export function buildCreateAssetPayload(values: AssetFormValues): AssetCreatePayload {
  return {
    name: values.name.trim(),
    description: cleanOptionalText(values.description),
    category_id: values.category_id || null,
    asset_level: values.asset_level,
    status: values.status,
    technical_specifications: cleanOptionalText(values.technical_specifications),
    manufacturer: cleanOptionalText(values.manufacturer),
    model: cleanOptionalText(values.model),
    serial_number: cleanOptionalText(values.serial_number),
    year_of_manufacture: parseOptionalInt(values.year_of_manufacture),
    criticality_rating: values.criticality_rating ? values.criticality_rating : null,
    installation_date: parseOptionalDate(values.installation_date),
    commissioning_date: parseOptionalDate(values.commissioning_date),
    last_maintenance_date: parseOptionalDate(values.last_maintenance_date),
    next_maintenance_date: parseOptionalDate(values.next_maintenance_date),
    planned_production_time_hours: parseOptionalDecimalString(values.planned_production_time_hours),
    ideal_cycle_time_minutes: parseOptionalDecimalString(values.ideal_cycle_time_minutes),
    design_capacity: parseOptionalDecimalString(values.design_capacity),
    capacity_unit: cleanOptionalText(values.capacity_unit),
    parent_asset_id: values.parent_asset_id || null,
    location_id: values.location_id || null,
    department_id: values.department_id || null,
  };
}

export interface EditAssetOperations {
  patchPayload: AssetUpdatePayload | null;
  statusChange: AssetStatusChangePayload | null;
  parentChange: { type: 'assign'; parentId: string } | { type: 'remove' } | null;
  locationChange: { locationId: string | null } | null;
}

function normalizeDecimalDiff(
  nextStr: string,
  prevVal: string | number | null | undefined
): boolean {
  const nextClean = parseOptionalDecimalString(nextStr);
  const prevClean = toMetricString(prevVal).trim() || null;
  if (nextClean === prevClean) return false;
  if (nextClean !== null && prevClean !== null) {
    return Number(nextClean) !== Number(prevClean);
  }
  return true;
}

/**
 * Computes the minimal exact set of backend operations required to save Edit Asset changes,
 * preserving dedicated backend endpoints for status history, hierarchy validation, and relocation.
 */
export function buildEditAssetOperations(
  values: AssetFormValues,
  original: AssetDetail
): EditAssetOperations {
  const patch: AssetUpdatePayload = {};
  let hasPatchFields = false;

  const nextName = values.name.trim();
  if (nextName !== original.name) {
    patch.name = nextName;
    hasPatchFields = true;
  }

  const nextCategoryId = values.category_id || null;
  const prevCategoryId = original.category?.id ?? null;
  if (nextCategoryId !== prevCategoryId) {
    patch.category_id = nextCategoryId;
    hasPatchFields = true;
  }

  if (values.asset_level !== normalizeAssetLevel(original.asset_level)) {
    patch.asset_level = values.asset_level;
    hasPatchFields = true;
  }

  const nextDepartmentId = values.department_id || null;
  const prevDepartmentId = original.department?.id ?? null;
  if (nextDepartmentId !== prevDepartmentId) {
    patch.department_id = nextDepartmentId;
    hasPatchFields = true;
  }

  const nextDescription = cleanOptionalText(values.description);
  if (nextDescription !== (original.description ?? null)) {
    patch.description = nextDescription;
    hasPatchFields = true;
  }

  const nextSpecs = cleanOptionalText(values.technical_specifications);
  if (nextSpecs !== (original.technical_specifications ?? null)) {
    patch.technical_specifications = nextSpecs;
    hasPatchFields = true;
  }

  const nextManufacturer = cleanOptionalText(values.manufacturer);
  if (nextManufacturer !== (original.manufacturer ?? null)) {
    patch.manufacturer = nextManufacturer;
    hasPatchFields = true;
  }

  const nextModel = cleanOptionalText(values.model);
  if (nextModel !== (original.model ?? null)) {
    patch.model = nextModel;
    hasPatchFields = true;
  }

  const nextSerial = cleanOptionalText(values.serial_number);
  if (nextSerial !== (original.serial_number ?? null)) {
    patch.serial_number = nextSerial;
    hasPatchFields = true;
  }

  const nextYear = parseOptionalInt(values.year_of_manufacture);
  if (nextYear !== (original.year_of_manufacture ?? null)) {
    patch.year_of_manufacture = nextYear;
    hasPatchFields = true;
  }

  const nextCriticality = values.criticality_rating ? values.criticality_rating : null;
  if (nextCriticality !== (original.criticality_rating ?? null)) {
    patch.criticality_rating = nextCriticality;
    hasPatchFields = true;
  }

  const nextInstallDate = parseOptionalDate(values.installation_date);
  if (nextInstallDate !== (original.installation_date ?? null)) {
    patch.installation_date = nextInstallDate;
    hasPatchFields = true;
  }

  const nextCommDate = parseOptionalDate(values.commissioning_date);
  if (nextCommDate !== (original.commissioning_date ?? null)) {
    patch.commissioning_date = nextCommDate;
    hasPatchFields = true;
  }

  const nextLastMaint = parseOptionalDate(values.last_maintenance_date);
  if (nextLastMaint !== (original.last_maintenance_date ?? null)) {
    patch.last_maintenance_date = nextLastMaint;
    hasPatchFields = true;
  }

  const nextNextMaint = parseOptionalDate(values.next_maintenance_date);
  if (nextNextMaint !== (original.next_maintenance_date ?? null)) {
    patch.next_maintenance_date = nextNextMaint;
    hasPatchFields = true;
  }

  if (
    normalizeDecimalDiff(
      values.planned_production_time_hours,
      original.planned_production_time_hours
    )
  ) {
    patch.planned_production_time_hours = parseOptionalDecimalString(
      values.planned_production_time_hours
    );
    hasPatchFields = true;
  }

  if (normalizeDecimalDiff(values.ideal_cycle_time_minutes, original.ideal_cycle_time_minutes)) {
    patch.ideal_cycle_time_minutes = parseOptionalDecimalString(values.ideal_cycle_time_minutes);
    hasPatchFields = true;
  }

  const designChanged = normalizeDecimalDiff(values.design_capacity, original.design_capacity);
  const nextCapUnit = cleanOptionalText(values.capacity_unit);
  const unitChanged = nextCapUnit !== (original.capacity_unit ?? null);
  if (designChanged || unitChanged) {
    patch.design_capacity = parseOptionalDecimalString(values.design_capacity);
    patch.capacity_unit = nextCapUnit;
    hasPatchFields = true;
  }

  // Dedicated status transition endpoint
  let statusChange: AssetStatusChangePayload | null = null;
  if (values.status !== normalizeAssetStatus(original.status)) {
    statusChange = {
      new_status: values.status,
      reason: cleanOptionalText(values.status_change_reason),
    };
  }

  // Dedicated parent hierarchy endpoints
  let parentChange: EditAssetOperations['parentChange'] = null;
  const nextParentId = values.parent_asset_id || null;
  const prevParentId = original.parent?.id ?? null;
  if (nextParentId !== prevParentId) {
    parentChange = nextParentId ? { type: 'assign', parentId: nextParentId } : { type: 'remove' };
  }

  // Dedicated relocation endpoint
  let locationChange: EditAssetOperations['locationChange'] = null;
  const nextLocationId = values.location_id || null;
  const prevLocationId = original.location?.id ?? null;
  if (nextLocationId !== prevLocationId) {
    locationChange = { locationId: nextLocationId };
  }

  return {
    patchPayload: hasPatchFields ? patch : null,
    statusChange,
    parentChange,
    locationChange,
  };
}

/**
 * Zod validation schemas for MaintOps Parts Inventory forms (Stage I-6).
 * Strictly excludes cost, SAP, ABC, site/location, vendor, reserved/available, and Work Order fields.
 */

import { z } from 'zod';
import type {
  MaterialCreatePayload,
  MaterialDetail,
  MaterialUpdatePayload,
} from '@/features/inventory/types/inventory.types';

const optionalDecimalString = z
  .string()
  .trim()
  .refine((v) => v === '' || (!Number.isNaN(Number(v)) && Number(v) >= 0), {
    message: 'Must be a non-negative number.',
  });

const optionalPositiveDecimalString = z
  .string()
  .trim()
  .refine((v) => v === '' || (!Number.isNaN(Number(v)) && Number(v) > 0), {
    message: 'Must be greater than zero.',
  });

const optionalNonNegativeIntString = z
  .string()
  .trim()
  .refine((v) => v === '' || (/^\d+$/.test(v) && Number(v) >= 0), {
    message: 'Must be a non-negative whole number.',
  });

const techSpecEntrySchema = z.object({
  key: z.string().trim().max(80, 'Key must not exceed 80 characters.'),
  value: z.string().trim().max(255, 'Value must not exceed 255 characters.'),
});

const baseMaterialFields = {
  material_name: z
    .string()
    .trim()
    .min(1, 'Material Name is required.')
    .max(100, 'Material Name must not exceed 100 characters.'),
  description: z.string().trim().max(500, 'Description must not exceed 500 characters.'),
  inventory_type: z.enum(['INTERNAL', 'EXTERNAL']),
  category_id: z.string().min(1, 'Category is required.'),
  material_type: z.enum([
    'SPARE_PART',
    'TOOL',
    'RAW_MATERIAL',
    'CONSUMABLE',
    'NON_CONSUMABLE',
    'CHEMICAL',
    'LUBRICANT',
    'OTHER',
  ]),
  unit_of_measure_id: z.string().min(1, 'Unit is required.'),
  weight: optionalDecimalString,
  weight_unit_id: z.string().min(1, 'Weight Unit is required.'),
  dimensions: z.string().trim().max(100, 'Dimensions must not exceed 100 characters.'),
  lead_time_days: optionalNonNegativeIntString,
  minimum_order_quantity: optionalPositiveDecimalString,
  technical_specifications: z.array(techSpecEntrySchema).max(50),
  is_critical: z.boolean(),
  is_repairable: z.boolean(),
  is_hazardous: z.boolean(),
  is_active: z.boolean(),
  minimum_quantity: optionalDecimalString,
  maximum_quantity: optionalDecimalString,
  reorder_point: optionalDecimalString,
  safety_stock: optionalDecimalString,
};

function validateMinMaxPolicy(
  data: { minimum_quantity: string; maximum_quantity: string },
  ctx: z.RefinementCtx
): void {
  if (data.minimum_quantity !== '' && data.maximum_quantity !== '') {
    const minVal = Number(data.minimum_quantity);
    const maxVal = Number(data.maximum_quantity);
    if (!Number.isNaN(minVal) && !Number.isNaN(maxVal) && maxVal < minVal) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maximum_quantity'],
        message: 'Maximum stock must be greater than or equal to minimum stock.',
      });
    }
  }
}

export const materialCreateFormSchema = z
  .object({
    ...baseMaterialFields,
    opening_stock_quantity: optionalDecimalString,
  })
  .superRefine(validateMinMaxPolicy);

export const materialEditFormSchema = z
  .object({
    ...baseMaterialFields,
  })
  .superRefine(validateMinMaxPolicy);

export type MaterialCreateFormValues = z.infer<typeof materialCreateFormSchema>;
export type MaterialEditFormValues = z.infer<typeof materialEditFormSchema>;

export type MaterialFormValues = MaterialCreateFormValues;

export function getCreateMaterialDefaults(
  defaultUomId = '',
  defaultWeightUnitId = ''
): MaterialCreateFormValues {
  return {
    material_name: '',
    description: '',
    inventory_type: 'INTERNAL',
    category_id: '',
    material_type: 'SPARE_PART',
    unit_of_measure_id: defaultUomId,
    weight: '',
    weight_unit_id: defaultWeightUnitId,
    dimensions: '',
    lead_time_days: '',
    minimum_order_quantity: '',
    technical_specifications: [],
    is_critical: false,
    is_repairable: false,
    is_hazardous: false,
    is_active: true,
    opening_stock_quantity: '0',
    minimum_quantity: '',
    maximum_quantity: '',
    reorder_point: '',
    safety_stock: '',
  };
}

export function mapMaterialDetailToFormValues(material: MaterialDetail): MaterialCreateFormValues {
  const specs = material.technical_specifications
    ? Object.entries(material.technical_specifications).map(([key, val]) => ({
        key,
        value: val === null || val === undefined ? '' : String(val),
      }))
    : [];

  return {
    material_name: material.material_name,
    description: material.description ?? '',
    inventory_type: material.inventory_type,
    category_id: material.category.id,
    material_type: material.material_type,
    unit_of_measure_id: material.unit_of_measure.id,
    weight: material.weight ?? '',
    weight_unit_id: material.weight_unit.id,
    dimensions: material.dimensions ?? '',
    lead_time_days: material.lead_time_days !== null ? String(material.lead_time_days) : '',
    minimum_order_quantity: material.minimum_order_quantity ?? '',
    technical_specifications: specs,
    is_critical: material.is_critical,
    is_repairable: material.is_repairable,
    is_hazardous: material.is_hazardous,
    is_active: material.is_active,
    opening_stock_quantity: '0',
    minimum_quantity: material.minimum_quantity ?? '',
    maximum_quantity: material.maximum_quantity ?? '',
    reorder_point: material.reorder_point ?? '',
    safety_stock: material.safety_stock ?? '',
  };
}

function buildTechSpecsPayload(
  entries: { key: string; value: string }[]
): Record<string, string> | null {
  const result: Record<string, string> = {};
  for (const entry of entries) {
    const k = entry.key.trim();
    const v = entry.value.trim();
    if (k && v) {
      result[k] = v;
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}

export function buildCreateMaterialPayload(
  values: MaterialCreateFormValues
): MaterialCreatePayload {
  return {
    material_name: values.material_name.trim(),
    description: values.description.trim() || null,
    inventory_type: values.inventory_type,
    category_id: values.category_id,
    material_type: values.material_type,
    unit_of_measure_id: values.unit_of_measure_id || null,
    weight: values.weight.trim() || null,
    weight_unit_id: values.weight_unit_id || null,
    dimensions: values.dimensions.trim() || null,
    lead_time_days: values.lead_time_days.trim() ? Number(values.lead_time_days.trim()) : null,
    minimum_order_quantity: values.minimum_order_quantity.trim() || null,
    technical_specifications: buildTechSpecsPayload(values.technical_specifications),
    is_critical: values.is_critical,
    is_repairable: values.is_repairable,
    is_hazardous: values.is_hazardous,
    is_active: values.is_active,
    opening_stock_quantity: values.opening_stock_quantity.trim() || '0',
    minimum_quantity: values.minimum_quantity.trim() || null,
    maximum_quantity: values.maximum_quantity.trim() || null,
    reorder_point: values.reorder_point.trim() || null,
    safety_stock: values.safety_stock.trim() || null,
  };
}

export function buildUpdateMaterialPayload(
  values: MaterialEditFormValues
): MaterialUpdatePayload {
  return {
    material_name: values.material_name.trim(),
    description: values.description.trim() || null,
    inventory_type: values.inventory_type,
    category_id: values.category_id,
    material_type: values.material_type,
    unit_of_measure_id: values.unit_of_measure_id,
    weight: values.weight.trim() || null,
    weight_unit_id: values.weight_unit_id,
    dimensions: values.dimensions.trim() || null,
    lead_time_days: values.lead_time_days.trim() ? Number(values.lead_time_days.trim()) : null,
    minimum_order_quantity: values.minimum_order_quantity.trim() || null,
    technical_specifications: buildTechSpecsPayload(values.technical_specifications),
    is_critical: values.is_critical,
    is_repairable: values.is_repairable,
    is_hazardous: values.is_hazardous,
    minimum_quantity: values.minimum_quantity.trim() || null,
    maximum_quantity: values.maximum_quantity.trim() || null,
    reorder_point: values.reorder_point.trim() || null,
    safety_stock: values.safety_stock.trim() || null,
  };
}

// ── Category Form Schema ─────────────────────────────────────────────────────

export const categoryFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Category Name is required.')
    .max(100, 'Category Name must not exceed 100 characters.'),
  description: z.string().trim().max(500, 'Description must not exceed 500 characters.'),
  is_active: z.boolean(),
});

export type CategoryFormValues = z.infer<typeof categoryFormSchema>;

// ── Stock Operation Form Schema ──────────────────────────────────────────────

export const stockOperationFormSchema = z
  .object({
    operation: z.enum(['RECEIPT', 'ISSUE', 'RETURN', 'ADJUSTMENT']),
    quantity: z
      .string()
      .trim()
      .min(1, 'Quantity is required.')
      .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, {
        message: 'Quantity must be greater than zero.',
      }),
    adjustment_direction: z.enum(['INCREASE', 'DECREASE']),
    reason: z.string().trim().max(500, 'Reason must not exceed 500 characters.'),
    reference_text: z.string().trim().max(120, 'Reference must not exceed 120 characters.'),
  })
  .superRefine((data, ctx) => {
    if ((data.operation === 'ISSUE' || data.operation === 'ADJUSTMENT') && !data.reason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message:
          data.operation === 'ISSUE'
            ? 'An issue reason is required.'
            : 'An adjustment reason is required.',
      });
    }
    if (data.operation === 'RETURN' && !data.reason && !data.reference_text) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'Return stock requires a reason or reference.',
      });
    }
  });

export type StockOperationFormValues = z.infer<typeof stockOperationFormSchema>;

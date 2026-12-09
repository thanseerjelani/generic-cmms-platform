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
  technical_specifications: z
    .string()
    .trim()
    .max(5000, 'Technical specifications must not exceed 5000 characters.'),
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
    material_code: z
      .string()
      .trim()
      .max(40, 'Material Code must not exceed 40 characters.')
      .optional()
      .default(''),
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
    material_code: '',
    material_name: '',
    description: '',
    inventory_type: 'INTERNAL',
    category_id: '',
    material_type: 'SPARE_PART',
    unit_of_measure_id: defaultUomId,
    weight: '',
    weight_unit_id: defaultWeightUnitId,
    dimensions: '',
    technical_specifications: '',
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
  return {
    material_code: material.material_code ?? '',
    material_name: material.material_name,
    description: material.description ?? '',
    inventory_type: material.inventory_type,
    category_id: material.category.id,
    material_type: material.material_type,
    unit_of_measure_id: material.unit_of_measure.id,
    weight: material.weight ?? '',
    weight_unit_id: material.weight_unit.id,
    dimensions: material.dimensions ?? '',
    technical_specifications: material.technical_specifications ?? '',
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

export function buildCreateMaterialPayload(
  values: MaterialCreateFormValues
): MaterialCreatePayload {
  return {
    material_code: values.material_code?.trim() || null,
    material_name: values.material_name.trim(),
    description: values.description.trim() || null,
    inventory_type: values.inventory_type,
    category_id: values.category_id,
    material_type: values.material_type,
    unit_of_measure_id: values.unit_of_measure_id || null,
    weight: values.weight.trim() || null,
    weight_unit_id: values.weight_unit_id || null,
    dimensions: values.dimensions.trim() || null,
    technical_specifications: values.technical_specifications.trim() || null,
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
    technical_specifications: values.technical_specifications.trim() || null,
    is_critical: values.is_critical,
    is_repairable: values.is_repairable,
    is_hazardous: values.is_hazardous,
    minimum_quantity: values.minimum_quantity.trim() || null,
    maximum_quantity: values.maximum_quantity.trim() || null,
    reorder_point: values.reorder_point.trim() || null,
    safety_stock: values.safety_stock.trim() || null,
  };
}

// â”€â”€ Category Form Schema â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

// â”€â”€ Stock Operation Form Schema â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

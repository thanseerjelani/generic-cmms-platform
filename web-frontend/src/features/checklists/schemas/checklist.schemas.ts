/**
 * Zod validation schemas for the flat Checklist modals.
 * Strictly zero frequency, interval, recurrence, or machine fields.
 */
import { z } from 'zod';

import { validateExpectedValueForType } from '@/features/checklists/utils/checklist.utils';

export const checkpointResponseTypeSchema = z.enum(['BOOLEAN', 'NUMERIC', 'TEXT']);

export const checkpointRowSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, 'Code is required.')
      .max(80, 'Code must be 80 characters or fewer.'),
    prompt_snapshot: z
      .string()
      .trim()
      .min(1, 'Checkpoint description is required.')
      .max(2000, 'Checkpoint description must be 2,000 characters or fewer.'),
    response_type: checkpointResponseTypeSchema,
    expected_value: z
      .string()
      .trim()
      .max(120, 'Expected value must be 120 characters or fewer.')
      .optional()
      .or(z.literal('')),
    instructions: z
      .string()
      .trim()
      .max(2000, 'Remarks / Method must be 2,000 characters or fewer.')
      .optional()
      .or(z.literal('')),
    is_required: z.boolean().default(true),
  })
  .superRefine((row, ctx) => {
    const err = validateExpectedValueForType(row.response_type, row.expected_value);
    if (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expected_value'],
        message: err,
      });
    }
  });

export type CheckpointRowFormValues = z.infer<typeof checkpointRowSchema>;

export const createChecklistSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Checklist name is required.')
      .max(160, 'Checklist name must be 160 characters or fewer.'),
    description: z
      .string()
      .trim()
      .max(4000, 'Description must be 4,000 characters or fewer.')
      .optional()
      .or(z.literal('')),
    checkpoints: z
      .array(checkpointRowSchema)
      .min(1, 'Add at least one checkpoint before saving.'),
  })
  .superRefine((data, ctx) => {
    const seen = new Map<string, number>();
    data.checkpoints.forEach((row, index) => {
      const normalized = row.code.trim().toUpperCase();
      if (!normalized) return;
      if (seen.has(normalized)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['checkpoints', index, 'code'],
          message: `Duplicate checkpoint code "${normalized}".`,
        });
      } else {
        seen.set(normalized, index);
      }
    });
  });

export type CreateChecklistFormValues = z.infer<typeof createChecklistSchema>;

export const addCheckpointSchema = checkpointRowSchema;
export type AddCheckpointFormValues = CheckpointRowFormValues;

import { z } from 'zod';

export const pmIntervalUnitSchema = z.enum(['DAY', 'WEEK', 'MONTH', 'YEAR']);
export const pmEvidencePolicySchema = z.enum(['DISABLED', 'OPTIONAL', 'REQUIRED']);

export const checkpointRuleSchema = z.object({
  template_checkpoint_id: z.string().uuid(),
  checklist_template_version_id: z.string().uuid(),
  is_required_snapshot: z.boolean().optional(),
  frequency_type: z.literal('TIME_BASED'),
  interval_value: z.coerce
    .number()
    .int('Frequency interval must be a whole number.')
    .min(1, 'Interval must be at least 1.')
    .max(9999, 'Interval cannot exceed 9999.'),
  interval_unit: pmIntervalUnitSchema,
  photo_evidence_policy: pmEvidencePolicySchema,
  video_evidence_policy: pmEvidencePolicySchema,
  document_evidence_policy: pmEvidencePolicySchema,
});

export const assignmentBatchFormSchema = z
  .object({
    name: z.string().trim().max(160).optional().nullable(),
    description: z.string().max(4000).optional().nullable(),
    assignee_type: z.enum(['TECHNICIAN', 'TEAM']),
    assignee_user_id: z.string().uuid().optional().nullable(),
    assignee_team_id: z.string().uuid().optional().nullable(),
    effective_start_date: z.string().min(1, 'Effective start date is required.'),
    first_due_mode: z.enum(['IMMEDIATE', 'INTERVAL_AFTER_EFFECTIVE']),
    asset_ids: z.array(z.string().uuid()).min(1, 'Select at least one machine / asset.'),
    checkpoint_rules: z
      .array(checkpointRuleSchema)
      .min(1, 'Select at least one checkpoint to assign.'),
  })
  .superRefine((data, ctx) => {
    if (data.assignee_type === 'TECHNICIAN' && !data.assignee_user_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['assignee_user_id'],
        message: 'Select a responsible technician.',
      });
    }
    if (data.assignee_type === 'TEAM' && !data.assignee_team_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['assignee_team_id'],
        message: 'Select a responsible maintenance team.',
      });
    }
  });

export type AssignmentBatchFormValues = z.infer<typeof assignmentBatchFormSchema>;

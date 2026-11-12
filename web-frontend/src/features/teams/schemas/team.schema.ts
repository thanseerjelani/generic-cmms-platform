import { z } from 'zod';

export const teamSchema = z.object({
  team_code: z.string().min(1, 'Team code is required').max(40),
  name: z.string().min(2, 'Team name is required').max(120),
  description: z.string().optional(),
  department_id: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']).default('ACTIVE'),
});

export type TeamFormData = z.infer<typeof teamSchema>;

export interface TeamCreatePayload extends TeamFormData {
  member_user_ids?: string[];
  lead_user_id?: string | null;
}


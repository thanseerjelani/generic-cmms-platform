import { z } from 'zod';

export const departmentSchema = z.object({
  department_code: z.string().min(1, 'Code is required').max(40),
  name: z.string().min(2, 'Name is required').max(120),
  description: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']).default('ACTIVE'),
});

export type DepartmentFormData = z.infer<typeof departmentSchema>;


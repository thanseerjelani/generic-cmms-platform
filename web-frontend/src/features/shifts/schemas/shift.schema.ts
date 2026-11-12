import { z } from 'zod';

export const shiftSchema = z.object({
  shift_code: z.string().min(1, 'Shift code is required').max(40),
  name: z.string().min(2, 'Name is required').max(100),
  start_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/, 'Format must be HH:MM or HH:MM:SS'),
  end_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/, 'Format must be HH:MM or HH:MM:SS'),
  crosses_midnight: z.boolean().default(false),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
});

export type ShiftFormData = z.infer<typeof shiftSchema>;


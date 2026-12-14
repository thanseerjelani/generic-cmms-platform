import { z } from 'zod';

export const vendorFormSchema = z.object({
  name: z.string().trim().min(1, 'Vendor Name is required').max(200),
  contact_person: z.string().trim().min(1, 'Contact Person is required').max(150),
  email: z.string().trim().min(1, 'Email is required').email('Enter a valid email address'),
  phone: z.string().trim().min(1, 'Phone is required').max(50),
  website: z
    .string()
    .trim()
    .max(500)
    .optional()
    .or(z.literal(''))
    .refine(
      (val) => !val || /^https?:\/\/.+/i.test(val),
      'Website must start with http:// or https://'
    ),
  address: z.string().trim().min(1, 'Address is required').max(500),
  city: z.string().trim().min(1, 'City is required').max(120),
  state: z.string().trim().min(1, 'State is required').max(120),
  country: z.string().trim().max(120).optional().or(z.literal('')),
  postal_code: z.string().trim().max(40).optional().or(z.literal('')),
});

export type VendorFormValues = z.infer<typeof vendorFormSchema>;

export const vendorMultiCreateSchema = z
  .object({
    vendors: z.array(vendorFormSchema).min(1, 'Add at least one vendor').max(3),
  })
  .superRefine((data, ctx) => {
    const emailCounts = new Map<string, number[]>();
    const phoneCounts = new Map<string, number[]>();

    data.vendors.forEach((row, index) => {
      const emailKey = row.email.trim().toLowerCase();
      const phoneKey = row.phone.trim();
      if (emailKey) {
        const list = emailCounts.get(emailKey) ?? [];
        list.push(index);
        emailCounts.set(emailKey, list);
      }
      if (phoneKey) {
        const list = phoneCounts.get(phoneKey) ?? [];
        list.push(index);
        phoneCounts.set(phoneKey, list);
      }
    });

    for (const indexes of emailCounts.values()) {
      if (indexes.length < 2) continue;
      for (const index of indexes) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Duplicate email in this form',
          path: ['vendors', index, 'email'],
        });
      }
    }

    for (const indexes of phoneCounts.values()) {
      if (indexes.length < 2) continue;
      for (const index of indexes) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Duplicate phone number in this form',
          path: ['vendors', index, 'phone'],
        });
      }
    }
  });

export type VendorMultiCreateValues = z.infer<typeof vendorMultiCreateSchema>;

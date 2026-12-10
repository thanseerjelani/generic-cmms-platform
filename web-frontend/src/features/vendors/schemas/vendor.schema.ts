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
  country: z.string().trim().min(1, 'Country is required').max(120),
  postal_code: z.string().trim().min(1, 'Postal Code is required').max(40),
});

export type VendorFormValues = z.infer<typeof vendorFormSchema>;

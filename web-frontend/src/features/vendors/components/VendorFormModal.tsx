import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Building2, X } from 'lucide-react';

import { EmailField, TextField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import {
  vendorFormSchema,
  type VendorFormValues,
} from '@/features/vendors/schemas/vendor.schema';
import type { Vendor, VendorCreatePayload } from '@/features/vendors/types/vendor.types';

interface VendorFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  vendor?: Vendor | null;
  isSubmitting?: boolean;
  onSubmit: (payload: VendorCreatePayload) => Promise<void>;
}

const EMPTY_VALUES: VendorFormValues = {
  name: '',
  contact_person: '',
  email: '',
  phone: '',
  website: '',
  address: '',
  city: '',
  state: '',
  country: '',
  postal_code: '',
};

export function VendorFormModal({
  isOpen,
  onClose,
  vendor,
  isSubmitting = false,
  onSubmit,
}: VendorFormModalProps) {
  const isEdit = Boolean(vendor);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<VendorFormValues>({
    resolver: zodResolver(vendorFormSchema),
    mode: 'onTouched',
    defaultValues: EMPTY_VALUES,
  });

  useEffect(() => {
    if (!isOpen) return;
    if (vendor) {
      reset({
        name: vendor.name,
        contact_person: vendor.contact_person,
        email: vendor.email,
        phone: vendor.phone,
        website: vendor.website ?? '',
        address: vendor.address,
        city: vendor.city,
        state: vendor.state,
        country: vendor.country,
        postal_code: vendor.postal_code,
      });
    } else {
      reset(EMPTY_VALUES);
    }
  }, [isOpen, vendor, reset]);

  const handleFormSubmit = async (values: VendorFormValues) => {
    await onSubmit({
      name: values.name.trim(),
      contact_person: values.contact_person.trim(),
      email: values.email.trim(),
      phone: values.phone.trim(),
      website: values.website?.trim() || null,
      address: values.address.trim(),
      city: values.city.trim(),
      state: values.state.trim(),
      country: values.country.trim(),
      postal_code: values.postal_code.trim(),
    });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-3xl"
      data-testid="vendor-form-modal"
    >
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Building2 className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">
              {isEdit ? 'Edit Vendor' : 'Add Vendor'}
            </h2>
            <p className="text-xs text-muted-foreground">
              {isEdit
                ? `Update details for ${vendor?.vendor_code}`
                : 'Register a new supplier or maintenance vendor'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close vendor dialog"
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-5">
        {/* Row 1: Vendor Name & Contact Person */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <TextField
            id="vendor-name"
            label="Vendor Name"
            required
            placeholder="e.g., ElectroSupply Co."
            error={errors.name?.message}
            {...register('name')}
          />
          <TextField
            id="vendor-contact-person"
            label="Contact Person"
            required
            placeholder="e.g., John Smith"
            error={errors.contact_person?.message}
            {...register('contact_person')}
          />
        </div>

        {/* Row 2: Email, Phone, Website */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <EmailField
            id="vendor-email"
            label="Email"
            required
            placeholder="e.g., contact@vendor.com"
            error={errors.email?.message}
            {...register('email')}
          />
          <TextField
            id="vendor-phone"
            type="tel"
            label="Phone"
            required
            placeholder="e.g., +1-555-0123"
            error={errors.phone?.message}
            {...register('phone')}
          />
          <TextField
            id="vendor-website"
            label="Website"
            placeholder="e.g., https://www.vendor.com"
            error={errors.website?.message}
            {...register('website')}
          />
        </div>

        {/* Address Information */}
        <div className="space-y-4 border-t border-border pt-4">
          <h3 className="text-sm font-semibold text-foreground">Address Information</h3>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="md:col-span-2">
              <TextField
                id="vendor-address"
                label="Address"
                required
                placeholder="e.g., 123 Industrial Blvd"
                error={errors.address?.message}
                {...register('address')}
              />
            </div>
            <TextField
              id="vendor-city"
              label="City"
              required
              placeholder="e.g., Tech City"
              error={errors.city?.message}
              {...register('city')}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <TextField
              id="vendor-state"
              label="State"
              required
              placeholder="e.g., CA"
              error={errors.state?.message}
              {...register('state')}
            />
            <TextField
              id="vendor-country"
              label="Country"
              required
              placeholder="e.g., USA"
              error={errors.country?.message}
              {...register('country')}
            />
            <TextField
              id="vendor-postal-code"
              label="Postal Code"
              required
              placeholder="e.g., 90210"
              error={errors.postal_code?.message}
              {...register('postal_code')}
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" isLoading={isSubmitting}>
            {isEdit ? 'Save Changes' : 'Add Vendor'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

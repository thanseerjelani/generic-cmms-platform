import { useEffect } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Building2, Plus, Trash2, X } from 'lucide-react';

import { EmailField, TextField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import {
  vendorFormSchema,
  vendorMultiCreateSchema,
  type VendorFormValues,
  type VendorMultiCreateValues,
} from '@/features/vendors/schemas/vendor.schema';
import type { Vendor, VendorCreatePayload } from '@/features/vendors/types/vendor.types';

interface VendorFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  vendor?: Vendor | null;
  isSubmitting?: boolean;
  onSubmit: (payload: VendorCreatePayload | VendorCreatePayload[]) => Promise<void>;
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

const MAX_CREATE_ROWS = 3;

function toPayload(values: VendorFormValues): VendorCreatePayload {
  return {
    name: values.name.trim(),
    contact_person: values.contact_person.trim(),
    email: values.email.trim(),
    phone: values.phone.trim(),
    website: values.website?.trim() || null,
    address: values.address.trim(),
    city: values.city.trim(),
    state: values.state.trim(),
    country: values.country?.trim() || '',
    postal_code: values.postal_code?.trim() || '',
  };
}

function EditVendorForm({
  isOpen,
  vendor,
  isSubmitting,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  vendor: Vendor;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (payload: VendorCreatePayload) => Promise<void>;
}) {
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
    reset({
      name: vendor.name,
      contact_person: vendor.contact_person,
      email: vendor.email,
      phone: vendor.phone,
      website: vendor.website ?? '',
      address: vendor.address,
      city: vendor.city,
      state: vendor.state,
      country: vendor.country ?? '',
      postal_code: vendor.postal_code ?? '',
    });
  }, [isOpen, vendor, reset]);

  return (
    <form
      onSubmit={handleSubmit(async (values) => {
        await onSubmit(toPayload(values));
      })}
      className="space-y-5"
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <TextField
          id="vendor-edit-name"
          label="Vendor Name"
          required
          placeholder="e.g., ElectroSupply Co."
          error={errors.name?.message}
          {...register('name')}
        />
        <TextField
          id="vendor-edit-contact-person"
          label="Contact Person"
          required
          error={errors.contact_person?.message}
          {...register('contact_person')}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <EmailField
          id="vendor-edit-email"
          label="Email"
          required
          placeholder="e.g., contact@vendor.com"
          error={errors.email?.message}
          {...register('email')}
        />
        <TextField
          id="vendor-edit-phone"
          type="tel"
          label="Phone"
          required
          placeholder="e.g., +91-9876543210"
          error={errors.phone?.message}
          {...register('phone')}
        />
        <TextField
          id="vendor-edit-website"
          label="Website"
          placeholder="e.g., https://www.vendor.com"
          error={errors.website?.message}
          {...register('website')}
        />
      </div>

      <div className="space-y-4 border-t border-border pt-4">
        <h3 className="text-sm font-semibold text-foreground">Address Information</h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <TextField
              id="vendor-edit-address"
              label="Address"
              required
              placeholder="e.g., 123 Industrial Bld"
              error={errors.address?.message}
              {...register('address')}
            />
          </div>
          <TextField
            id="vendor-edit-city"
            label="City"
            required
            placeholder="e.g., Tech City"
            error={errors.city?.message}
            {...register('city')}
          />
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <TextField
            id="vendor-edit-state"
            label="State"
            required
            placeholder="e.g., Karnataka"
            error={errors.state?.message}
            {...register('state')}
          />
          <TextField
            id="vendor-edit-country"
            label="Country"
            placeholder="e.g., India"
            error={errors.country?.message}
            {...register('country')}
          />
          <TextField
            id="vendor-edit-postal-code"
            label="Postal Code"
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
          Save Changes
        </Button>
      </div>
    </form>
  );
}

function CreateVendorsForm({
  isOpen,
  isSubmitting,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (payload: VendorCreatePayload[]) => Promise<void>;
}) {
  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<VendorMultiCreateValues>({
    resolver: zodResolver(vendorMultiCreateSchema),
    mode: 'onTouched',
    defaultValues: { vendors: [{ ...EMPTY_VALUES }] },
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: 'vendors',
  });

  useEffect(() => {
    if (!isOpen) return;
    reset({ vendors: [{ ...EMPTY_VALUES }] });
  }, [isOpen, reset]);

  return (
    <form
      onSubmit={handleSubmit(async (values) => {
        await onSubmit(values.vendors.map(toPayload));
      })}
      className="space-y-5"
    >
      <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
        {fields.map((field, index) => {
          const rowErrors = errors.vendors?.[index];
          return (
            <div
              key={field.id}
              className="rounded-lg border border-border bg-muted/20 p-4"
              data-testid={`vendor-create-row-${index}`}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">Vendor {index + 1}</h3>
                {fields.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => remove(index)}
                    leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                    aria-label={`Remove vendor row ${index + 1}`}
                  >
                    Remove
                  </Button>
                )}
              </div>

              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <TextField
                    id={`vendor-${index}-name`}
                    label="Vendor Name"
                    required
                    placeholder="e.g., ElectroSupply Co."
                    error={rowErrors?.name?.message}
                    {...register(`vendors.${index}.name`)}
                  />
                  <TextField
                    id={`vendor-${index}-contact-person`}
                    label="Contact Person"
                    required
                    error={rowErrors?.contact_person?.message}
                    {...register(`vendors.${index}.contact_person`)}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <EmailField
                    id={`vendor-${index}-email`}
                    label="Email"
                    required
                    placeholder="e.g., contact@vendor.com"
                    error={rowErrors?.email?.message}
                    {...register(`vendors.${index}.email`)}
                  />
                  <TextField
                    id={`vendor-${index}-phone`}
                    type="tel"
                    label="Phone"
                    required
                    placeholder="e.g., +91-9876543210"
                    error={rowErrors?.phone?.message}
                    {...register(`vendors.${index}.phone`)}
                  />
                  <TextField
                    id={`vendor-${index}-website`}
                    label="Website"
                    placeholder="e.g., https://www.vendor.com"
                    error={rowErrors?.website?.message}
                    {...register(`vendors.${index}.website`)}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="md:col-span-2">
                    <TextField
                      id={`vendor-${index}-address`}
                      label="Address"
                      required
                      placeholder="e.g., 123 Industrial Bld"
                      error={rowErrors?.address?.message}
                      {...register(`vendors.${index}.address`)}
                    />
                  </div>
                  <TextField
                    id={`vendor-${index}-city`}
                    label="City"
                    required
                    placeholder="e.g., Tech City"
                    error={rowErrors?.city?.message}
                    {...register(`vendors.${index}.city`)}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <TextField
                    id={`vendor-${index}-state`}
                    label="State"
                    required
                    placeholder="e.g., Karnataka"
                    error={rowErrors?.state?.message}
                    {...register(`vendors.${index}.state`)}
                  />
                  <TextField
                    id={`vendor-${index}-country`}
                    label="Country"
                    placeholder="e.g., India"
                    error={rowErrors?.country?.message}
                    {...register(`vendors.${index}.country`)}
                  />
                  <TextField
                    id={`vendor-${index}-postal-code`}
                    label="Postal Code"
                    placeholder="e.g., 90210"
                    error={rowErrors?.postal_code?.message}
                    {...register(`vendors.${index}.postal_code`)}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {fields.length < MAX_CREATE_ROWS && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={<Plus className="h-3.5 w-3.5" />}
          onClick={() => append({ ...EMPTY_VALUES })}
          data-testid="vendor-add-row-btn"
        >
          Add row
        </Button>
      )}

      <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
        <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" isLoading={isSubmitting}>
          {fields.length > 1 ? `Add ${fields.length} Vendors` : 'Add Vendor'}
        </Button>
      </div>
    </form>
  );
}

export function VendorFormModal({
  isOpen,
  onClose,
  vendor,
  isSubmitting = false,
  onSubmit,
}: VendorFormModalProps) {
  const isEdit = Boolean(vendor);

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
                ? `Update details for ${vendor?.name}`
                : 'Register one or more suppliers (up to 3 at a time)'}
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

      {isEdit && vendor ? (
        <EditVendorForm
          isOpen={isOpen}
          vendor={vendor}
          isSubmitting={isSubmitting}
          onClose={onClose}
          onSubmit={async (payload) => onSubmit(payload)}
        />
      ) : (
        <CreateVendorsForm
          isOpen={isOpen}
          isSubmitting={isSubmitting}
          onClose={onClose}
          onSubmit={async (payload) => onSubmit(payload)}
        />
      )}
    </Modal>
  );
}

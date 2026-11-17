import React, { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Edit2, X } from 'lucide-react';

import { NameField, PhoneField, TextField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { userEditSchema, type UserEditFormData } from '@/lib/validation';
import type { Department, UserDetail } from '@/types/api';

export interface EditUserProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserDetail;
  departments: Department[];
  isSubmitting?: boolean;
  onSubmit: (formData: UserEditFormData) => Promise<boolean>;
}

export const EditUserProfileModal: React.FC<EditUserProfileModalProps> = ({
  isOpen,
  onClose,
  user,
  departments,
  isSubmitting = false,
  onSubmit,
}) => {
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<UserEditFormData>({
    resolver: zodResolver(userEditSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      full_name: user.full_name,
      preferred_display_name: user.preferred_display_name || '',
      mobile_number: user.mobile_number || '',
      employee_id: user.employee_id || '',
      department_id: user.department_id || '',
    },
  });

  useEffect(() => {
    if (isOpen) {
      reset({
        full_name: user.full_name,
        preferred_display_name: user.preferred_display_name || '',
        mobile_number: user.mobile_number || '',
        employee_id: user.employee_id || '',
        department_id: user.department_id || '',
      });
    }
  }, [isOpen, user, reset]);

  const handleFormSubmit = async (formData: UserEditFormData) => {
    const success = await onSubmit(formData);
    if (success) {
      onClose();
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={isSubmitting ? () => {} : onClose}>
      <div className="flex items-center justify-between border-b border-border pb-3">
        <h3 className="text-base font-bold text-foreground flex items-center gap-2">
          <Edit2 className="h-4 w-4 text-primary" />
          Edit User Profile
        </h3>
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          className="text-muted-foreground hover:text-foreground disabled:opacity-50"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-4">
        <NameField
          id="edit-user-fullname"
          label="Full Legal Name"
          placeholder="Enter Full Name"
          required
          {...register('full_name')}
          error={errors.full_name?.message}
          disabled={isSubmitting}
        />

        <TextField
          id="edit-user-preferred-name"
          label="Preferred Display Name (Optional)"
          placeholder="Enter Display Name"
          {...register('preferred_display_name')}
          error={errors.preferred_display_name?.message}
          disabled={isSubmitting}
        />

        <PhoneField
          id="edit-user-phone"
          name="mobile_number"
          control={control}
          label="Mobile Phone"
          placeholder="Enter Phone Number"
          error={errors.mobile_number?.message}
          disabled={isSubmitting}
        />

        <TextField
          id="edit-user-empid"
          label="Employee ID (Optional)"
          placeholder="Enter Employee ID"
          {...register('employee_id')}
          error={errors.employee_id?.message}
          disabled={isSubmitting}
        />

        <div className="space-y-1 text-xs">
          <label htmlFor="edit-user-department" className="font-medium text-foreground">
            Department
          </label>
          <select
            id="edit-user-department"
            {...register('department_id')}
            disabled={isSubmitting}
            className="h-10 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">Unassigned (None)</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.department_code})
              </option>
            ))}
          </select>
          {errors.department_id && (
            <p className="text-[11px] text-destructive">{errors.department_id.message}</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            isLoading={isSubmitting}
            disabled={isSubmitting}
          >
            Save Changes
          </Button>
        </div>
      </form>
    </Modal>
  );
};


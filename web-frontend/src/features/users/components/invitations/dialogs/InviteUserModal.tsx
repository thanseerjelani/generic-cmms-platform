import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Mail, RotateCw, X, XCircle } from 'lucide-react';

import { EmailField, NameField, PhoneField, SelectField, TextField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { userInviteSchema, type UserInviteFormData } from '@/lib/validation';
import type { Department, Role } from '@/types/api';

export interface InviteUserModalProps {
  isOpen: boolean;
  onClose: () => void;
  departments: Department[];
  assignableRoles: Role[];
  isRolesLoading: boolean;
  rolesError: string | null;
  onRetryRoles: () => void;
  isSubmitting: boolean;
  onSubmit: (data: UserInviteFormData) => Promise<boolean>;
}

export function InviteUserModal({
  isOpen,
  onClose,
  departments,
  assignableRoles,
  isRolesLoading,
  rolesError,
  onRetryRoles,
  isSubmitting,
  onSubmit,
}: InviteUserModalProps) {
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<UserInviteFormData>({
    resolver: zodResolver(userInviteSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      full_name: '',
      email: '',
      role_code: 'TECHNICIAN',
      department_id: '',
      mobile_number: '',
      employee_id: '',
    },
  });

  useEffect(() => {
    if (isOpen) {
      reset({
        full_name: '',
        email: '',
        role_code: 'TECHNICIAN',
        department_id: '',
        mobile_number: '',
        employee_id: '',
      });
    }
  }, [isOpen, reset]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      {/* Backdrop */}
      <div className="fixed inset-0 bg-background/80 backdrop-blur-sm" onClick={onClose} />

      {/* Panel */}
      <div className="relative w-full sm:max-w-lg rounded-t-2xl sm:rounded-lg border border-border bg-card shadow-xl z-10 flex flex-col max-h-[92dvh] sm:max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-4 shrink-0">
          <h2 className="font-display text-base font-bold text-foreground">
            Invite Employee to CMMS
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="overflow-y-auto flex-1 px-5 py-4">
          <form
            id="invite-employee-form"
            onSubmit={handleSubmit(onSubmit)}
            className="space-y-4"
            noValidate
          >
            <NameField
              id="full_name"
              label="Full Name"
              required
              placeholder="e.g. Marcus Vance"
              error={errors.full_name?.message}
              {...register('full_name')}
            />

            <EmailField
              id="email"
              label="Business Email"
              required
              placeholder="marcus.vance@plant.acme.com"
              error={errors.email?.message}
              {...register('email')}
            />

            {/* Role loading & error feedback */}
            {isRolesLoading && (
              <div className="flex items-center gap-2 p-2.5 rounded-lg border border-border bg-muted/40 text-xs text-muted-foreground">
                <RotateCw className="h-3.5 w-3.5 animate-spin text-primary" />
                <span>Loading assignable roles...</span>
              </div>
            )}

            {rolesError && (
              <div className="flex items-center justify-between gap-2 p-3 rounded-lg border border-destructive/30 bg-destructive/10 text-xs text-destructive">
                <div className="flex items-center gap-2">
                  <XCircle className="h-4 w-4 shrink-0" />
                  <span>{rolesError}</span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onRetryRoles}
                  leftIcon={<RotateCw className="h-3 w-3" />}
                >
                  Retry
                </Button>
              </div>
            )}

            {!isRolesLoading && !rolesError && assignableRoles.length === 0 && (
              <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-400">
                No assignable roles found for your account permissions.
              </div>
            )}

            <SelectField
              id="role_code"
              label="Assigned System Role"
              required
              disabled={isRolesLoading || Boolean(rolesError) || assignableRoles.length === 0}
              options={assignableRoles.map((r) => ({
                value: r.code,
                label: `${r.name} (${r.code})`,
              }))}
              error={errors.role_code?.message}
              {...register('role_code')}
            />

            <SelectField
              id="department_id"
              label="Department Allocation"
              placeholder="Select department (optional)"
              options={departments.map((d) => ({
                value: d.id,
                label: `${d.name} (${d.department_code})`,
              }))}
              error={errors.department_id?.message}
              {...register('department_id')}
            />

            {/* Phone + Employee ID */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <PhoneField
                id="mobile_number"
                name="mobile_number"
                control={control}
                label="Phone Number"
                error={errors.mobile_number?.message}
              />
              <TextField
                id="employee_id"
                label="Employee ID"
                placeholder="EMP-..."
                error={errors.employee_id?.message}
                {...register('employee_id')}
              />
            </div>
          </form>
        </div>

        {/* Footer actions */}
        <div className="flex justify-end gap-2 px-5 py-4 border-t border-border shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="invite-employee-form"
            variant="primary"
            size="sm"
            isLoading={isSubmitting}
            disabled={isRolesLoading || Boolean(rolesError) || assignableRoles.length === 0}
            leftIcon={<Mail className="h-3.5 w-3.5" />}
          >
            Dispatch Invitation
          </Button>
        </div>
      </div>
    </div>
  );
}


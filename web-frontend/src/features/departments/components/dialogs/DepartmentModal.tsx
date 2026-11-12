import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { X } from 'lucide-react';

import { SelectField, TextField, TextareaField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import type { Department } from '@/types/api';
import { departmentSchema, type DepartmentFormData } from '../../schemas/department.schema';

export interface DepartmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingDept: Department | null;
  isSubmitting: boolean;
  onSubmit: (data: DepartmentFormData) => Promise<boolean>;
}

export function DepartmentModal({
  isOpen,
  onClose,
  editingDept,
  isSubmitting,
  onSubmit,
}: DepartmentModalProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<DepartmentFormData>({
    resolver: zodResolver(departmentSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      department_code: '',
      name: '',
      description: '',
      status: 'ACTIVE',
    },
  });

  useEffect(() => {
    if (isOpen) {
      if (editingDept) {
        reset({
          department_code: editingDept.department_code,
          name: editingDept.name,
          description: editingDept.description || '',
          status: editingDept.status,
        });
      } else {
        reset({
          department_code: '',
          name: '',
          description: '',
          status: 'ACTIVE',
        });
      }
    }
  }, [isOpen, editingDept, reset]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-background/80 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-lg border border-border bg-card p-6 shadow-lg z-10 space-y-4">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="font-display text-base font-bold text-foreground">
            {editingDept ? 'Edit Department' : 'Create New Department'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <TextField
            id="department_code"
            label="Department Code"
            required
            disabled={!!editingDept}
            placeholder="e.g. MECH-MAINT"
            error={errors.department_code?.message}
            {...register('department_code')}
          />

          <TextField
            id="name"
            label="Department Name"
            required
            placeholder="e.g. Mechanical Maintenance"
            error={errors.name?.message}
            {...register('name')}
          />

          <TextareaField
            id="description"
            label="Description"
            placeholder="Operational scope, equipment lines..."
            error={errors.description?.message}
            {...register('description')}
          />

          {editingDept && (
            <SelectField
              id="status"
              label="Operational Status"
              options={[
                { value: 'ACTIVE', label: 'Active' },
                { value: 'INACTIVE', label: 'Inactive' },
                { value: 'ARCHIVED', label: 'Archived' },
              ]}
              error={errors.status?.message}
              {...register('status')}
            />
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={isSubmitting}>
              {editingDept ? 'Save Changes' : 'Create Department'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}


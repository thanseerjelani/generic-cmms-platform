import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { X } from 'lucide-react';

import { SelectField, TextField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import type { Shift } from '@/types/api';
import { shiftSchema, type ShiftFormData } from '../../schemas/shift.schema';

export interface ShiftModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingShift: Shift | null;
  isSubmitting: boolean;
  onSubmit: (data: ShiftFormData) => Promise<boolean>;
}

export function ShiftModal({
  isOpen,
  onClose,
  editingShift,
  isSubmitting,
  onSubmit,
}: ShiftModalProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ShiftFormData>({
    resolver: zodResolver(shiftSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      shift_code: '',
      name: '',
      start_time: '06:00',
      end_time: '14:30',
      crosses_midnight: false,
      status: 'ACTIVE',
    },
  });

  useEffect(() => {
    if (isOpen) {
      if (editingShift) {
        reset({
          shift_code: editingShift.shift_code,
          name: editingShift.name,
          start_time: editingShift.start_time.slice(0, 5),
          end_time: editingShift.end_time.slice(0, 5),
          crosses_midnight: editingShift.crosses_midnight,
          status: editingShift.status,
        });
      } else {
        reset({
          shift_code: '',
          name: '',
          start_time: '06:00',
          end_time: '14:30',
          crosses_midnight: false,
          status: 'ACTIVE',
        });
      }
    }
  }, [isOpen, editingShift, reset]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-background/80 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-lg border border-border bg-card p-6 shadow-lg z-10 space-y-4">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="font-display text-base font-bold text-foreground">
            {editingShift ? 'Edit Shift Timing' : 'Create New Shift'}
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
            id="shift_code"
            label="Shift Code"
            required
            disabled={!!editingShift}
            placeholder="e.g. SHIFT-A"
            error={errors.shift_code?.message}
            {...register('shift_code')}
          />

          <TextField
            id="name"
            label="Shift Name"
            required
            placeholder="e.g. Morning General Shift"
            error={errors.name?.message}
            {...register('name')}
          />

          <div className="grid grid-cols-2 gap-4">
            <TextField
              id="start_time"
              label="Start Time (HH:MM)"
              required
              placeholder="06:00"
              error={errors.start_time?.message}
              {...register('start_time')}
            />

            <TextField
              id="end_time"
              label="End Time (HH:MM)"
              required
              placeholder="14:30"
              error={errors.end_time?.message}
              {...register('end_time')}
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="crosses_midnight"
              className="rounded border-border text-primary focus:ring-ring"
              {...register('crosses_midnight')}
            />
            <label htmlFor="crosses_midnight" className="text-xs text-foreground cursor-pointer">
              Shift crosses midnight (overnight shift)
            </label>
          </div>

          {editingShift && (
            <SelectField
              id="status"
              label="Status"
              options={[
                { value: 'ACTIVE', label: 'Active' },
                { value: 'INACTIVE', label: 'Inactive' },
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
              {editingShift ? 'Save Changes' : 'Create Shift'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}


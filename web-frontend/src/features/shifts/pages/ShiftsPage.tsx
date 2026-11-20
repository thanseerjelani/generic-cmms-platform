import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Edit2, Plus, PowerOff, X } from 'lucide-react';
import { z } from 'zod';

import { Alert } from '@/components/feedback/Alert';
import { SelectField, TextField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { shiftsApi } from '@/lib/api/shifts.api';
import { useAuthStore } from '@/store/auth.store';
import { confirmAction } from '@/store/confirm.store';
import { toast } from '@/store/toast.store';
import type { Shift } from '@/types/api';

const shiftSchema = z.object({
  shift_code: z.string().min(1, 'Shift code is required').max(40),
  name: z.string().min(2, 'Name is required').max(100),
  start_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/, 'Format must be HH:MM or HH:MM:SS'),
  end_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/, 'Format must be HH:MM or HH:MM:SS'),
  crosses_midnight: z.boolean().default(false),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
});

type ShiftFormData = z.infer<typeof shiftSchema>;

export function ShiftsPage() {
  const { hasPermission } = useAuthStore();
  const canManage = hasPermission('shifts.manage');

  const [shifts, setShifts] = useState<Shift[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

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

  const loadShifts = async () => {
    setIsLoading(true);
    try {
      const data = await shiftsApi.listShifts();
      setShifts(data);
    } catch {
      setError('Unable to load operational shifts.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadShifts();
  }, []);

  const openCreateModal = () => {
    setEditingShift(null);
    reset({
      shift_code: '',
      name: '',
      start_time: '06:00',
      end_time: '14:30',
      crosses_midnight: false,
      status: 'ACTIVE',
    });
    setModalOpen(true);
  };

  const openEditModal = (shift: Shift) => {
    setEditingShift(shift);
    reset({
      shift_code: shift.shift_code,
      name: shift.name,
      start_time: shift.start_time.slice(0, 5),
      end_time: shift.end_time.slice(0, 5),
      crosses_midnight: shift.crosses_midnight,
      status: shift.status,
    });
    setModalOpen(true);
  };

  const onSubmit = async (data: ShiftFormData) => {
    setIsSubmitting(true);
    setError(null);

    // Format start_time and end_time to HH:MM:SS
    const formattedStart = data.start_time.length === 5 ? `${data.start_time}:00` : data.start_time;
    const formattedEnd = data.end_time.length === 5 ? `${data.end_time}:00` : data.end_time;

    try {
      if (editingShift) {
        await shiftsApi.updateShift(editingShift.id, {
          name: data.name,
          start_time: formattedStart,
          end_time: formattedEnd,
          crosses_midnight: data.crosses_midnight,
          status: data.status,
        });
      } else {
        await shiftsApi.createShift({
          shift_code: data.shift_code.toUpperCase(),
          name: data.name,
          start_time: formattedStart,
          end_time: formattedEnd,
          crosses_midnight: data.crosses_midnight,
          working_days: [1, 2, 3, 4, 5],
          status: data.status,
        });
      }
      setModalOpen(false);
      await loadShifts();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Operation failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeactivate = async (id: string) => {
    const { confirmed } = await confirmAction({
      title: 'Confirm Delete',
      message: 'Are you sure you want to delete this shift? This cannot be undone.',
      confirmText: 'Delete',
      variant: 'destructive',
      showRemarks: false,
    });
    if (!confirmed) return;
    try {
      await shiftsApi.deleteShift(id);
      await loadShifts();
      toast.success('Shift deleted successfully.');
    } catch {
      toast.error('Failed to delete shift.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-4">
        <p className="text-xs text-muted-foreground">
          Configure working hours, handover intervals, and technician shifts.
        </p>

        {canManage && (
          <Button
            variant="primary"
            size="sm"
            onClick={openCreateModal}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            Create Shift
          </Button>
        )}
      </div>

      {error && (
        <Alert type="error" title="Shift Error">
          {error}
        </Alert>
      )}

      {/* Table */}
      <div className="rounded-md border border-border bg-card overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-muted/40 font-mono text-[11px] font-semibold text-muted-foreground uppercase">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Timing</th>
              <th className="px-4 py-3">Midnight</th>
              <th className="px-4 py-3">Status</th>
              {canManage && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <tr>
                <td colSpan={canManage ? 6 : 5} className="p-8 text-center text-muted-foreground">
                  <div className="inline-flex items-center gap-2">
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                    Loading shifts...
                  </div>
                </td>
              </tr>
            ) : shifts.length === 0 ? (
              <tr>
                <td colSpan={canManage ? 6 : 5} className="p-8 text-center text-muted-foreground">
                  No shifts defined. Click &quot;Create Shift&quot; to establish maintenance coverage.
                </td>
              </tr>
            ) : (
              shifts.map((shift) => (
                <tr key={shift.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-4 py-3 font-mono font-semibold text-foreground">
                    {shift.shift_code}
                  </td>
                  <td className="px-4 py-3 font-medium text-foreground">{shift.name}</td>
                  <td className="px-4 py-3 font-mono text-muted-foreground">
                    {shift.start_time.slice(0, 5)} – {shift.end_time.slice(0, 5)}
                  </td>
                  <td className="px-4 py-3">
                    {shift.crosses_midnight ? (
                      <span className="rounded bg-warning/10 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                        Crosses 00:00
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                        shift.status === 'ACTIVE'
                          ? 'bg-success/10 text-success'
                          : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {shift.status}
                    </span>
                  </td>
                  {canManage && (
                    <td className="px-4 py-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(shift)}
                        aria-label="Edit shift"
                        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeactivate(shift.id)}
                        aria-label="Deactivate shift"
                        className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <PowerOff className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Dialog */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-background/80 backdrop-blur-sm" onClick={() => setModalOpen(false)} />
          <div className="relative w-full max-w-md rounded-lg border border-border bg-card p-6 shadow-lg z-10 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="font-display text-base font-bold text-foreground">
                {editingShift ? 'Edit Shift Timing' : 'Create New Shift'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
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
                placeholder="Enter Shift Code"
                error={errors.shift_code?.message}
                {...register('shift_code')}
              />

              <TextField
                id="name"
                label="Shift Name"
                required
                placeholder="Enter Shift Name"
                error={errors.name?.message}
                {...register('name')}
              />

              <div className="grid grid-cols-2 gap-4">
                <TextField
                  id="start_time"
                  label="Start Time (HH:MM)"
                  required
                  placeholder="Enter Start Time"
                  error={errors.start_time?.message}
                  {...register('start_time')}
                />

                <TextField
                  id="end_time"
                  label="End Time (HH:MM)"
                  required
                  placeholder="Enter End Time"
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
                  onClick={() => setModalOpen(false)}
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
      )}
    </div>
  );
}

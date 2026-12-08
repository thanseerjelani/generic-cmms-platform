/**
 * OrgShiftsAndWorkingDaysSection — Global Shifts & Organization Working Days
 * configuration rendered inside Settings -> Organization Profile.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Edit2, Plus, Power, Trash2, X } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { ORG_WEEKDAYS } from '@/components/forms/WorkingDaysSelector';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Modal } from '@/components/ui/Modal';
import { shiftsApi } from '@/lib/api/shifts.api';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import type { OrganizationSettings, Shift } from '@/types/api';

const WEEKDAYS = ORG_WEEKDAYS;

export interface OrgShiftsAndWorkingDaysSectionProps {
  settings: OrganizationSettings | null;
}

export const OrgShiftsAndWorkingDaysSection: React.FC<OrgShiftsAndWorkingDaysSectionProps> = ({
  settings,
}) => {
  const { hasPermission } = useAuthStore();
  const canReadShifts = hasPermission('shifts.read');
  const canManageShifts = hasPermission('shifts.manage');

  // ── Global Shifts state ────────────────────────────────────────────────────
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [isLoadingShifts, setIsLoadingShifts] = useState(false);
  const [shiftsError, setShiftsError] = useState<string | null>(null);

  // Shift form modal
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [shiftCode, setShiftCode] = useState('');
  const [shiftName, setShiftName] = useState('');
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('17:00');
  const [crossesMidnight, setCrossesMidnight] = useState(false);
  const [shiftDays, setShiftDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [shiftStatus, setShiftStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [shiftFormError, setShiftFormError] = useState<string | null>(null);
  const [isSavingShift, setIsSavingShift] = useState(false);

  // Delete confirmation
  const [deletingShift, setDeletingShift] = useState<Shift | null>(null);
  const [isDeletingShift, setIsDeletingShift] = useState(false);

  const loadShifts = useCallback(async () => {
    if (!canReadShifts) return;
    setIsLoadingShifts(true);
    setShiftsError(null);
    try {
      const data = await shiftsApi.listShifts();
      setShifts(data);
    } catch {
      setShiftsError('Unable to load global shifts.');
    } finally {
      setIsLoadingShifts(false);
    }
  }, [canReadShifts]);

  useEffect(() => {
    void loadShifts();
  }, [loadShifts]);

  const openCreateShift = () => {
    setEditingShift(null);
    setShiftCode('');
    setShiftName('');
    setStartTime('08:00');
    setEndTime('17:00');
    setCrossesMidnight(false);
    const defaultDays = settings?.working_days ?? [1, 2, 3, 4, 5];
    setShiftDays(defaultDays.length > 0 ? [...defaultDays] : [1, 2, 3, 4, 5]);
    setShiftStatus('ACTIVE');
    setShiftFormError(null);
    setShiftModalOpen(true);
  };

  const openEditShift = (shift: Shift) => {
    setEditingShift(shift);
    setShiftCode(shift.shift_code);
    setShiftName(shift.name);
    setStartTime(shift.start_time.slice(0, 5));
    setEndTime(shift.end_time.slice(0, 5));
    setCrossesMidnight(shift.crosses_midnight);
    setShiftDays([...(shift.working_days || [1, 2, 3, 4, 5])]);
    setShiftStatus(shift.status);
    setShiftFormError(null);
    setShiftModalOpen(true);
  };

  const toggleShiftDay = (dayId: number) => {
    setShiftDays((prev) =>
      prev.includes(dayId)
        ? prev.filter((d) => d !== dayId)
        : [...prev, dayId].sort((a, b) => a - b)
    );
  };

  const handleSubmitShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftName.trim() || (!editingShift && !shiftCode.trim())) {
      setShiftFormError('Shift code and name are required.');
      return;
    }
    if (shiftDays.length === 0) {
      setShiftFormError('Select at least one working day for the shift.');
      return;
    }

    setIsSavingShift(true);
    setShiftFormError(null);
    try {
      if (editingShift) {
        await shiftsApi.updateShift(editingShift.id, {
          name: shiftName.trim(),
          start_time: startTime,
          end_time: endTime,
          crosses_midnight: crossesMidnight,
          working_days: shiftDays,
          status: shiftStatus,
        });
        toast.success('Shift updated successfully.');
      } else {
        await shiftsApi.createShift({
          shift_code: shiftCode.trim().toUpperCase(),
          name: shiftName.trim(),
          start_time: startTime,
          end_time: endTime,
          crosses_midnight: crossesMidnight,
          working_days: shiftDays,
          status: shiftStatus,
        });
        toast.success('Shift created successfully.');
      }
      setShiftModalOpen(false);
      await loadShifts();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setShiftFormError(errorObj.response?.data?.message || 'Failed to save shift.');
    } finally {
      setIsSavingShift(false);
    }
  };

  const handleToggleShiftStatus = async (shift: Shift) => {
    const nextStatus = shift.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await shiftsApi.updateShift(shift.id, { status: nextStatus });
      toast.success(`Shift ${nextStatus === 'ACTIVE' ? 'activated' : 'deactivated'}.`);
      await loadShifts();
    } catch {
      toast.error('Failed to update shift status.');
    }
  };

  const handleConfirmDeleteShift = async () => {
    if (!deletingShift) return;
    setIsDeletingShift(true);
    try {
      await shiftsApi.deleteShift(deletingShift.id);
      toast.success('Shift deleted.');
      setDeletingShift(null);
      await loadShifts();
    } catch {
      toast.error('Failed to delete shift.');
    } finally {
      setIsDeletingShift(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ── Global Shifts Card ──────────────────────────────────────────────── */}
      {canReadShifts && (
        <div
          className="w-full rounded-lg border border-border bg-card p-6 space-y-4"
          data-testid="org-global-shifts-card"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Clock className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>Operational Shifts</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Global shift windows configured for the organization.
              </p>
            </div>

            {canManageShifts && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={openCreateShift}
                data-testid="add-global-shift-btn"
              >
                Add Shift
              </Button>
            )}
          </div>

          {shiftsError && (
            <Alert type="error" title="Shift Error">
              {shiftsError}
            </Alert>
          )}

          {isLoadingShifts ? (
            <div className="py-6 text-center text-xs text-muted-foreground animate-pulse">
              Loading shifts...
            </div>
          ) : shifts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
              No global shifts configured yet.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 font-mono text-[11px] font-semibold uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Code</th>
                    <th className="px-4 py-2.5">Name</th>
                    <th className="px-4 py-2.5">Time Window</th>
                    <th className="px-4 py-2.5">Days</th>
                    <th className="px-4 py-2.5">Status</th>
                    {canManageShifts && <th className="px-4 py-2.5 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {shifts.map((shift) => (
                    <tr key={shift.id} className="hover:bg-muted/20">
                      <td className="px-4 py-2.5 font-mono font-semibold text-foreground">
                        {shift.shift_code}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-foreground">{shift.name}</td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-muted-foreground">
                        {shift.start_time.slice(0, 5)} – {shift.end_time.slice(0, 5)}
                        {shift.crosses_midnight && (
                          <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-[10px]">
                            +1d
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">
                        {WEEKDAYS.filter((d) => shift.working_days.includes(d.id))
                          .map((d) => d.short)
                          .join(', ')}
                      </td>
                      <td className="px-4 py-2.5">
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
                      {canManageShifts && (
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditShift(shift)}
                              title="Edit shift"
                              aria-label={`Edit ${shift.name}`}
                              className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleShiftStatus(shift)}
                              title={shift.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                              aria-label={`Toggle status for ${shift.name}`}
                              className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              <Power className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingShift(shift)}
                              title="Delete shift"
                              aria-label={`Delete ${shift.name}`}
                              className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── Create / Edit Shift Modal ───────────────────────────────────────── */}
      <Modal
        isOpen={shiftModalOpen}
        onClose={() => !isSavingShift && setShiftModalOpen(false)}
        className="max-w-lg"
        data-testid="global-shift-modal"
      >
        <form onSubmit={handleSubmitShift} className="space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h3 className="text-sm font-semibold text-foreground">
              {editingShift ? 'Edit Operational Shift' : 'Add Operational Shift'}
            </h3>
            <button
              type="button"
              onClick={() => !isSavingShift && setShiftModalOpen(false)}
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {shiftFormError && (
            <Alert type="error" title="Validation Error">
              {shiftFormError}
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="shift-code-input" className="block text-xs font-medium text-foreground">
                Shift Code <span className="text-destructive">*</span>
              </label>
              <input
                id="shift-code-input"
                type="text"
                value={shiftCode}
                onChange={(e) => setShiftCode(e.target.value.toUpperCase())}
                disabled={Boolean(editingShift)}
                placeholder="e.g. SHIFT-A"
                className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-xs text-foreground disabled:bg-muted/40"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="shift-name-input" className="block text-xs font-medium text-foreground">
                Shift Name <span className="text-destructive">*</span>
              </label>
              <input
                id="shift-name-input"
                type="text"
                value={shiftName}
                onChange={(e) => setShiftName(e.target.value)}
                placeholder="e.g. Morning Shift"
                className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="shift-start-input" className="block text-xs font-medium text-foreground">
                Start Time
              </label>
              <input
                id="shift-start-input"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-xs text-foreground"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="shift-end-input" className="block text-xs font-medium text-foreground">
                End Time
              </label>
              <input
                id="shift-end-input"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-xs text-foreground"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={crossesMidnight}
              onChange={(e) => setCrossesMidnight(e.target.checked)}
              className="h-4 w-4 rounded border-border"
            />
            <span>Crosses midnight (overnight shift)</span>
          </label>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-foreground">Shift Working Days</span>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((day) => {
                const active = shiftDays.includes(day.id);
                return (
                  <button
                    key={day.id}
                    type="button"
                    onClick={() => toggleShiftDay(day.id)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border bg-background text-muted-foreground hover:bg-muted/40'
                    }`}
                  >
                    {day.short}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShiftModalOpen(false)}
              disabled={isSavingShift}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={isSavingShift}
            >
              {editingShift ? 'Save Shift' : 'Create Shift'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={deletingShift !== null}
        onClose={() => !isDeletingShift && setDeletingShift(null)}
        onConfirm={handleConfirmDeleteShift}
        variant="destructive"
        title="Delete Shift"
        description={
          deletingShift
            ? `Are you sure you want to permanently delete "${deletingShift.name}" (${deletingShift.shift_code})?`
            : undefined
        }
        confirmText="Delete Shift"
        isLoading={isDeletingShift}
      />
    </div>
  );
};

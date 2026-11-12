import { useCallback, useState } from 'react';

import { shiftsApi } from '@/lib/api/shifts.api';
import type { Shift } from '@/types/api';
import type { ShiftFormData } from '../schemas/shift.schema';

export interface UseShiftsActionsParams {
  loadShifts: () => Promise<void>;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
}

export interface UseShiftsActionsReturn {
  modalOpen: boolean;
  setModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  editingShift: Shift | null;
  setEditingShift: React.Dispatch<React.SetStateAction<Shift | null>>;
  isSubmitting: boolean;
  openCreateModal: () => void;
  openEditModal: (shift: Shift) => void;
  closeModal: () => void;
  handleSaveShift: (data: ShiftFormData) => Promise<boolean>;
  handleDeactivate: (id: string) => Promise<boolean>;
}

interface ApiErrorResponse {
  response?: {
    data?: {
      message?: string;
    };
  };
}

function extractErrorMessage(err: unknown, fallback: string): string {
  const errorObj = err as ApiErrorResponse;
  return errorObj?.response?.data?.message || fallback;
}

export function useShiftsActions({
  loadShifts,
  setError,
}: UseShiftsActionsParams): UseShiftsActionsReturn {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const openCreateModal = useCallback(() => {
    setEditingShift(null);
    setModalOpen(true);
  }, []);

  const openEditModal = useCallback((shift: Shift) => {
    setEditingShift(shift);
    setModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setModalOpen(false);
    setEditingShift(null);
  }, []);

  const handleSaveShift = useCallback(
    async (data: ShiftFormData): Promise<boolean> => {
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
        setEditingShift(null);
        await loadShifts();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Operation failed.'));
        return false;
      } finally {
        setIsSubmitting(false);
      }
    },
    [editingShift, loadShifts, setError]
  );

  const handleDeactivate = useCallback(
    async (id: string): Promise<boolean> => {
      if (!window.confirm('Are you sure you want to deactivate this shift?')) return false;
      setError(null);
      try {
        await shiftsApi.deleteShift(id);
        await loadShifts();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to deactivate shift.'));
        return false;
      }
    },
    [loadShifts, setError]
  );

  return {
    modalOpen,
    setModalOpen,
    editingShift,
    setEditingShift,
    isSubmitting,
    openCreateModal,
    openEditModal,
    closeModal,
    handleSaveShift,
    handleDeactivate,
  };
}


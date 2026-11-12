import { useCallback, useState } from 'react';

import { departmentsApi } from '@/lib/api/departments.api';
import type { Department } from '@/types/api';
import type { DepartmentFormData } from '../schemas/department.schema';

export interface UseDepartmentsActionsParams {
  loadDepartments: () => Promise<void>;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
}

export interface UseDepartmentsActionsReturn {
  modalOpen: boolean;
  setModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  editingDept: Department | null;
  setEditingDept: React.Dispatch<React.SetStateAction<Department | null>>;
  isSubmitting: boolean;
  openCreateModal: () => void;
  openEditModal: (dept: Department) => void;
  closeModal: () => void;
  handleSaveDepartment: (data: DepartmentFormData) => Promise<boolean>;
  handleArchive: (id: string) => Promise<boolean>;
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

export function useDepartmentsActions({
  loadDepartments,
  setError,
}: UseDepartmentsActionsParams): UseDepartmentsActionsReturn {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const openCreateModal = useCallback(() => {
    setEditingDept(null);
    setModalOpen(true);
  }, []);

  const openEditModal = useCallback((dept: Department) => {
    setEditingDept(dept);
    setModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setModalOpen(false);
    setEditingDept(null);
  }, []);

  const handleSaveDepartment = useCallback(
    async (data: DepartmentFormData): Promise<boolean> => {
      setIsSubmitting(true);
      setError(null);

      try {
        if (editingDept) {
          await departmentsApi.updateDepartment(editingDept.id, {
            name: data.name,
            description: data.description || null,
            status: data.status,
          });
        } else {
          await departmentsApi.createDepartment({
            department_code: data.department_code.toUpperCase(),
            name: data.name,
            description: data.description || null,
            status: data.status,
          });
        }
        setModalOpen(false);
        setEditingDept(null);
        await loadDepartments();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Operation failed.'));
        return false;
      } finally {
        setIsSubmitting(false);
      }
    },
    [editingDept, loadDepartments, setError]
  );

  const handleArchive = useCallback(
    async (id: string): Promise<boolean> => {
      if (!window.confirm('Are you sure you want to archive this department?')) return false;
      setError(null);
      try {
        await departmentsApi.deleteDepartment(id);
        await loadDepartments();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to archive department.'));
        return false;
      }
    },
    [loadDepartments, setError]
  );

  return {
    modalOpen,
    setModalOpen,
    editingDept,
    setEditingDept,
    isSubmitting,
    openCreateModal,
    openEditModal,
    closeModal,
    handleSaveDepartment,
    handleArchive,
  };
}


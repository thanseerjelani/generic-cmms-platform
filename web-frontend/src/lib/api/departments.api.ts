import apiClient from '@/lib/axios/client';
import type { Department } from '@/types/api';

export const departmentsApi = {
  listDepartments: async (params?: {
    status?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }): Promise<Department[]> => {
    const res = await apiClient.get<Department[]>('/departments', { params });
    return res.data;
  },

  getDepartment: async (departmentId: string): Promise<Department> => {
    const res = await apiClient.get<Department>(`/departments/${departmentId}`);
    return res.data;
  },

  createDepartment: async (payload: {
    department_code: string;
    name: string;
    description?: string | null;
    default_location_id?: string | null;
    address?: string | null;
    status?: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
  }): Promise<Department> => {
    const res = await apiClient.post<Department>('/departments', payload);
    return res.data;
  },

  updateDepartment: async (
    departmentId: string,
    payload: {
      name?: string;
      description?: string | null;
      default_location_id?: string | null;
      address?: string | null;
      status?: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
    }
  ): Promise<Department> => {
    const res = await apiClient.patch<Department>(`/departments/${departmentId}`, payload);
    return res.data;
  },

  deleteDepartment: async (departmentId: string): Promise<Department> => {
    const res = await apiClient.delete<Department>(`/departments/${departmentId}`);
    return res.data;
  },
};

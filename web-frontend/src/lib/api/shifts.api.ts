import apiClient from '@/lib/axios/client';
import type { Shift } from '@/types/api';

export const shiftsApi = {
  listShifts: async (params?: {
    status?: string;
    department_id?: string;
    limit?: number;
    offset?: number;
  }): Promise<Shift[]> => {
    const res = await apiClient.get<Shift[]>('/shifts', { params });
    return res.data;
  },

  getShift: async (shiftId: string): Promise<Shift> => {
    const res = await apiClient.get<Shift>(`/shifts/${shiftId}`);
    return res.data;
  },

  createShift: async (payload: {
    shift_code: string;
    name: string;
    start_time: string;
    end_time: string;
    crosses_midnight?: boolean;
    working_days?: number[];
    department_id?: string | null;
    status?: 'ACTIVE' | 'INACTIVE';
  }): Promise<Shift> => {
    const res = await apiClient.post<Shift>('/shifts', payload);
    return res.data;
  },

  updateShift: async (
    shiftId: string,
    payload: {
      name?: string;
      start_time?: string;
      end_time?: string;
      crosses_midnight?: boolean;
      working_days?: number[];
      department_id?: string | null;
      status?: 'ACTIVE' | 'INACTIVE';
    }
  ): Promise<Shift> => {
    const res = await apiClient.patch<Shift>(`/shifts/${shiftId}`, payload);
    return res.data;
  },

  deleteShift: async (shiftId: string): Promise<Shift> => {
    const res = await apiClient.delete<Shift>(`/shifts/${shiftId}`);
    return res.data;
  },
};

import apiClient from '@/lib/axios/client';
import type { CurrentUser, LoginResponse, MeResponse, RefreshResponse } from '@/types/api';

export const authApi = {
  login: async (payload: { email: string; password: string }): Promise<LoginResponse> => {
    const res = await apiClient.post<LoginResponse>('/auth/login', payload);
    return res.data;
  },

  getCurrentUser: async (): Promise<CurrentUser> => {
    const res = await apiClient.get<MeResponse>('/auth/me');
    const data = res.data;
    return {
      id: data.user.id,
      user_code: data.user.user_code,
      organization_id: data.user.organization_id,
      full_name: data.user.full_name,
      email: data.user.email,
      status: data.user.status,
      roles: data.roles.map((r) => r.code),
      effective_permissions: data.effective_permissions,
    };
  },

  refresh: async (): Promise<RefreshResponse> => {
    const res = await apiClient.post<RefreshResponse>('/auth/refresh');
    return res.data;
  },

  changePassword: async (payload: {
    current_password: string;
    new_password: string;
    confirm_new_password: string;
  }): Promise<void> => {
    await apiClient.post('/auth/password/change', payload);
  },

  logout: async (): Promise<void> => {
    await apiClient.post('/auth/logout');
  },
};

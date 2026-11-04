import apiClient from '@/lib/axios/client';
import type {
  FinalizeOrganizationRequest,
  FinalizeOrganizationResponse,
  RegisterAdminRequest,
  RegisterAdminResponse,
  ResumeSetupRequest,
  SetupStatusResponse,
} from '@/types/api';

export const setupApi = {
  getStatus: async (): Promise<SetupStatusResponse> => {
    const res = await apiClient.get<SetupStatusResponse>('/setup/status');
    return res.data;
  },

  registerAdmin: async (payload: RegisterAdminRequest): Promise<RegisterAdminResponse> => {
    const res = await apiClient.post<RegisterAdminResponse>('/setup/register-admin', payload);
    return res.data;
  },

  resume: async (payload: ResumeSetupRequest): Promise<{ setup_token: string }> => {
    const res = await apiClient.post<{ setup_token: string }>('/setup/resume', payload);
    return res.data;
  },

  getWizardState: async (): Promise<unknown> => {
    const res = await apiClient.get('/setup/organization');
    return res.data;
  },

  finalizeOrganization: async (
    payload: FinalizeOrganizationRequest
  ): Promise<FinalizeOrganizationResponse> => {
    const res = await apiClient.post<FinalizeOrganizationResponse>('/setup/organization', payload);
    return res.data;
  },
};

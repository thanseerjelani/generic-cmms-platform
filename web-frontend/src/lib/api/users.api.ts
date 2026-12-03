import apiClient from '@/lib/axios/client';
import type {
  UserLocationScopesOut,
  UserLocationScopesReplaceRequest,
} from '@/features/locations/types/location.types';
import type {
  AcceptInvitationRequest,
  EmailChangeVerification,
  InvitationOut,
  MyProfile,
  MyProfileUpdateRequest,
  Role,
  Team,
  UserDetail,
  UserEffectivePermissions,
  UserInviteRequest,
  UserListResponse,
  UserUpdateRequest,
} from '@/types/api';

export const usersApi = {
  getMyProfile: async (): Promise<MyProfile> => {
    const res = await apiClient.get<MyProfile>('/users/me/profile');
    return res.data;
  },

  updateMyProfile: async (payload: MyProfileUpdateRequest): Promise<MyProfile> => {
    const res = await apiClient.patch<MyProfile>('/users/me/profile', payload);
    return res.data;
  },

  getMyEffectivePermissions: async (): Promise<UserEffectivePermissions> => {
    const res = await apiClient.get<UserEffectivePermissions>('/users/me/effective-permissions');
    return res.data;
  },

  listUsers: async (params?: {
    search?: string;
    status?: string;
    department_id?: string;
    role_code?: string;
    limit?: number;
    offset?: number;
  }): Promise<UserListResponse> => {
    const res = await apiClient.get<UserListResponse>('/users', { params });
    return res.data;
  },

  getUser: async (identifier: string): Promise<UserDetail> => {
    const res = await apiClient.get<UserDetail>(`/users/${identifier}`);
    return res.data;
  },

  getUserEffectivePermissions: async (
    identifier: string
  ): Promise<UserEffectivePermissions> => {
    const res = await apiClient.get<UserEffectivePermissions>(
      `/users/${identifier}/effective-permissions`
    );
    return res.data;
  },

  getUserTeams: async (identifier: string): Promise<Team[]> => {
    const res = await apiClient.get<Team[]>(`/users/${identifier}/teams`);
    return res.data;
  },

  updateUser: async (
    identifier: string,
    payload: UserUpdateRequest
  ): Promise<UserDetail> => {
    const res = await apiClient.patch<UserDetail>(`/users/${identifier}`, payload);
    return res.data;
  },

  initiateEmailChange: async (
    identifier: string,
    newEmail: string
  ): Promise<EmailChangeVerification> => {
    const res = await apiClient.post<EmailChangeVerification>(
      `/users/${identifier}/email-change`,
      { new_email: newEmail }
    );
    return res.data;
  },

  getPendingEmailChange: async (
    identifier: string
  ): Promise<EmailChangeVerification | null> => {
    const res = await apiClient.get<EmailChangeVerification | null>(
      `/users/${identifier}/email-change/pending`
    );
    return res.data;
  },

  resendEmailChange: async (
    identifier: string
  ): Promise<EmailChangeVerification> => {
    const res = await apiClient.post<EmailChangeVerification>(
      `/users/${identifier}/email-change/resend`
    );
    return res.data;
  },

  cancelEmailChange: async (
    identifier: string
  ): Promise<{ message: string }> => {
    const res = await apiClient.delete<{ message: string }>(
      `/users/${identifier}/email-change`
    );
    return res.data;
  },

  verifyEmailChange: async (
    token: string
  ): Promise<{ message: string }> => {
    const res = await apiClient.post<{ message: string }>(
      '/users/email-change/verify',
      { token }
    );
    return res.data;
  },

  updateStatus: async (
    identifier: string,
    status: 'ACTIVE' | 'SUSPENDED' | 'DISABLED'
  ): Promise<UserDetail> => {
    const res = await apiClient.patch<UserDetail>(
      `/users/${identifier}/status`,
      { status }
    );
    return res.data;
  },

  assignRole: async (identifier: string, roleCode: string): Promise<UserDetail> => {
    const res = await apiClient.post<UserDetail>(`/users/${identifier}/roles`, {
      role_code: roleCode,
    });
    return res.data;
  },

  revokeRole: async (identifier: string, roleCode: string): Promise<UserDetail> => {
    const res = await apiClient.delete<UserDetail>(`/users/${identifier}/roles/${roleCode}`);
    return res.data;
  },

  listRoles: async (params?: { assignable_only?: boolean }): Promise<Role[]> => {
    const res = await apiClient.get<Role[]>('/roles', { params });
    return res.data;
  },

  // ── Invitations ───────────────────────────────────────────────────────────

  listInvitations: async (status?: string): Promise<InvitationOut[]> => {
    const res = await apiClient.get<InvitationOut[]>('/users/invitations', {
      params: { status },
    });
    return res.data;
  },

  createInvitation: async (payload: UserInviteRequest): Promise<InvitationOut> => {
    const res = await apiClient.post<InvitationOut>('/users/invitations', payload);
    return res.data;
  },

  resendInvitation: async (invitationId: string): Promise<InvitationOut> => {
    const res = await apiClient.post<InvitationOut>(`/users/invitations/${invitationId}/resend`);
    return res.data;
  },

  revokeInvitation: async (invitationId: string): Promise<InvitationOut> => {
    const res = await apiClient.post<InvitationOut>(`/users/invitations/${invitationId}/revoke`);
    return res.data;
  },

  bulkUploadUsers: async (file: File): Promise<{ message: string; created_count: number; failed_count: number; errors?: any[] }> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiClient.post<{ message: string; created_count: number; failed_count: number; errors?: any[] }>('/users/bulk-upload', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return res.data;
  },

  acceptInvitation: async (
    payload: AcceptInvitationRequest
  ): Promise<{ message: string; user_id: string; email: string }> => {
    const res = await apiClient.post<{ message: string; user_id: string; email: string }>(
      '/invitations/accept',
      payload
    );
    return res.data;
  },

  // ── Location Scope Administration (Phase 5E) ──────────────────────────────

  getUserLocationScopes: async (
    userId: string,
    signal?: AbortSignal,
  ): Promise<UserLocationScopesOut> => {
    const res = await apiClient.get<UserLocationScopesOut>(
      `/users/${userId}/location-scopes`,
      { signal },
    );
    return res.data;
  },

  replaceUserLocationScopes: async (
    userId: string,
    payload: UserLocationScopesReplaceRequest,
  ): Promise<UserLocationScopesOut> => {
    const res = await apiClient.put<UserLocationScopesOut>(
      `/users/${userId}/location-scopes`,
      payload,
    );
    return res.data;
  },
};

import apiClient from '@/lib/axios/client';
import { isUuid } from '@/lib/utils';
import type {
  Permission,
  Role,
  RoleCreateRequest,
  RoleCreateResponse,
  RoleDetail,
  RoleUpdateRequest,
} from '@/types/api';

export const rolesApi = {
  /**
   * Fetch all roles available to the caller (system roles + organization custom roles).
   */
  listRoles: async (params?: { assignable_only?: boolean }): Promise<Role[]> => {
    const res = await apiClient.get<Role[]>('/roles', { params });
    return res.data;
  },

  /**
   * Fetch detailed role metadata and granted permission codes.
   * Accepts either a UUID or a human-readable role code.
   */
  getRole: async (roleIdOrCode: string): Promise<RoleDetail> => {
    let targetId = roleIdOrCode;
    if (!isUuid(roleIdOrCode)) {
      const decoded = decodeURIComponent(roleIdOrCode);
      const roles = await rolesApi.listRoles();
      const matched = roles.find(
        (r) => r.code.toLowerCase() === decoded.toLowerCase() || r.id === decoded
      );
      if (!matched) {
        throw new Error(`Role "${decoded}" not found`);
      }
      targetId = matched.id;
    }
    const res = await apiClient.get<RoleDetail>(`/roles/${targetId}`);
    return res.data;
  },

  /**
   * Create a new organization-scoped custom role (scratch or template snapshot).
   */
  createRole: async (payload: RoleCreateRequest): Promise<RoleCreateResponse> => {
    const res = await apiClient.post<RoleCreateResponse>('/roles', payload);
    return res.data;
  },

  /**
   * Update name, description, or permission grants of an organization custom role.
   */
  updateRole: async (roleId: string, payload: RoleUpdateRequest): Promise<RoleDetail> => {
    const res = await apiClient.patch<RoleDetail>(`/roles/${roleId}`, payload);
    return res.data;
  },

  /**
   * Soft-deactivate an organization custom role.
   */
  deactivateRole: async (roleId: string): Promise<{ message: string }> => {
    const res = await apiClient.delete<{ message: string }>(`/roles/${roleId}`);
    return res.data;
  },

  /**
   * Fetch complete system permission catalogue with custom-role eligibility flags.
   */
  listPermissions: async (): Promise<Permission[]> => {
    const res = await apiClient.get<Permission[]>('/permissions');
    return res.data;
  },
};

import apiClient from '@/lib/axios/client';
import type {
  OrganizationProfile,
  OrganizationSettings,
  Permission,
} from '@/types/api';

export const organizationApi = {
  getProfile: async (): Promise<OrganizationProfile> => {
    const res = await apiClient.get<OrganizationProfile>('/organization');
    return res.data;
  },

  updateProfile: async (payload: {
    website?: string | null;
    address?: string | null;
    timezone?: string;
    currency_code?: string;
  }): Promise<OrganizationProfile> => {
    const res = await apiClient.patch<OrganizationProfile>('/organization', payload);
    return res.data;
  },

  getSettings: async (): Promise<OrganizationSettings> => {
    const res = await apiClient.get<OrganizationSettings>('/organization/settings');
    return res.data;
  },

  updateSettings: async (payload: {
    mandatory_site_for_assets?: boolean;
    only_allow_leaf_locations?: boolean;
    allow_unassigned_members_to_contribute_to_work_order?: boolean;
    working_days?: number[];
    default_work_order_priority?: string;
    require_work_order_approval?: boolean;
    settings_json?: Record<string, unknown>;
  }): Promise<OrganizationSettings> => {
    const res = await apiClient.patch<OrganizationSettings>('/organization/settings', payload);
    return res.data;
  },

  listPermissions: async (): Promise<Permission[]> => {
    const res = await apiClient.get<Permission[]>('/permissions');
    return res.data;
  },
};

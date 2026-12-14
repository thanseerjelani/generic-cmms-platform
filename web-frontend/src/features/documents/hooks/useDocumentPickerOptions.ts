/**
 * TanStack Query hooks for loading picker options (Related Assets, Team Members)
 * used in Upload/Edit Document modals and the Documents Filter panel.
 */

import { useQuery } from '@tanstack/react-query';

import { documentKeys } from '@/features/documents/api/documents.keys';
import { assetsApi } from '@/lib/api/assets.api';
import { usersApi } from '@/lib/api/users.api';
import { vendorsApi } from '@/lib/api/vendors.api';
import { useAuthStore } from '@/store/auth.store';

export interface AssetPickerOption {
  id: string;
  asset_code: string;
  name: string;
}

export interface UserPickerOption {
  id: string;
  user_code: string;
  full_name: string;
  display_name: string;
  email: string;
}

export interface VendorPickerOption {
  id: string;
  vendor_code: string;
  name: string;
}

export function useDocumentAssetOptionsQuery(enabled: boolean) {
  const { hasPermission } = useAuthStore();
  const canReadAssets = hasPermission('assets.read');

  return useQuery({
    queryKey: documentKeys.assetPicker(),
    queryFn: async ({ signal }): Promise<AssetPickerOption[]> => {
      const response = await assetsApi.listAssets({ page: 1, page_size: 100 }, signal);
      return response.items.map((asset) => ({
        id: asset.id,
        asset_code: asset.asset_code,
        name: asset.name,
      }));
    },
    enabled: enabled && canReadAssets,
    staleTime: 5 * 60 * 1000,
  });
}

export function useDocumentUserOptionsQuery(enabled: boolean) {
  const { hasPermission } = useAuthStore();
  const canReadUsers = hasPermission('users.read');

  return useQuery({
    queryKey: documentKeys.userPicker(),
    queryFn: async (): Promise<UserPickerOption[]> => {
      const response = await usersApi.listUsers({ status: 'ACTIVE', limit: 100, offset: 0 });
      return response.items.map((user) => ({
        id: user.id,
        user_code: user.user_code,
        full_name: user.full_name,
        display_name: user.preferred_display_name || user.full_name,
        email: user.email,
      }));
    },
    enabled: enabled && canReadUsers,
    staleTime: 5 * 60 * 1000,
  });
}

export function useDocumentVendorOptionsQuery(enabled: boolean) {
  const { hasPermission } = useAuthStore();
  const canReadVendors = hasPermission('vendors.read');

  return useQuery({
    queryKey: documentKeys.vendorPicker(),
    queryFn: async ({ signal }): Promise<VendorPickerOption[]> => {
      const vendors = await vendorsApi.listVendors({ is_active: true }, signal);
      const list = Array.isArray(vendors) ? vendors : [];
      return list.map((vendor) => ({
        id: vendor.id,
        vendor_code: vendor.vendor_code,
        name: vendor.name,
      }));
    },
    enabled: enabled && canReadVendors,
    staleTime: 5 * 60 * 1000,
  });
}

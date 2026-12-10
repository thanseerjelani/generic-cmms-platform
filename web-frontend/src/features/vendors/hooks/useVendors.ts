import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { vendorKeys } from '@/features/vendors/api/vendors.keys';
import type {
  VendorCreatePayload,
  VendorListParams,
  VendorUpdatePayload,
} from '@/features/vendors/types/vendor.types';
import { vendorsApi } from '@/lib/api/vendors.api';

export function useVendorsQuery(filters: VendorListParams = {}) {
  return useQuery({
    queryKey: vendorKeys.list(filters),
    queryFn: ({ signal }) => vendorsApi.listVendors(filters, signal),
    staleTime: 60 * 1_000,
  });
}

export function useCreateVendorMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: VendorCreatePayload) => vendorsApi.createVendor(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: vendorKeys.lists() });
    },
  });
}

export function useUpdateVendorMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ vendorId, payload }: { vendorId: string; payload: VendorUpdatePayload }) =>
      vendorsApi.updateVendor(vendorId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: vendorKeys.lists() });
    },
  });
}

export function useDeleteVendorMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vendorId: string) => vendorsApi.deleteVendor(vendorId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: vendorKeys.lists() });
    },
  });
}

export function useBulkCreateVendorsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vendors: VendorCreatePayload[]) => vendorsApi.bulkCreateVendors(vendors),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: vendorKeys.lists() });
    },
  });
}

/**
 * TanStack Query hook for active Departments (used in Asset Master filter panel).
 */

import { useQuery } from '@tanstack/react-query';
import { departmentsApi } from '@/lib/api/departments.api';
import { assetKeys } from '@/features/assets/api/assets.keys';
import { shouldRetryAssetQuery } from '@/features/assets/utils/asset-view.utils';
import type { Department } from '@/types/api';

export function useAssetDepartmentsQuery(enabled = true) {
  return useQuery<Department[]>({
    queryKey: assetKeys.departments(),
    queryFn: () => departmentsApi.listDepartments({ status: 'ACTIVE', limit: 200 }),
    staleTime: 5 * 60 * 1_000,
    enabled,
    retry: shouldRetryAssetQuery,
  });
}

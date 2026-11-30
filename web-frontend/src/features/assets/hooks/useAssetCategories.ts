/**
 * TanStack Query hook for active customer-defined Asset Categories (AM-2).
 */

import { useQuery } from '@tanstack/react-query';
import { assetsApi } from '@/features/assets/api/assets.api';
import { assetKeys } from '@/features/assets/api/assets.keys';
import { shouldRetryAssetQuery } from '@/features/assets/utils/asset-view.utils';
import type { AssetCategory } from '@/features/assets/types/asset.types';

export function useAssetCategoriesQuery(enabled = true) {
  const params = { include_archived: false };
  return useQuery<AssetCategory[]>({
    queryKey: assetKeys.categoryList(params),
    queryFn: ({ signal }) => assetsApi.listCategories(params, signal),
    staleTime: 5 * 60 * 1_000,
    enabled,
    retry: shouldRetryAssetQuery,
  });
}

/**
 * TanStack Query hook for paginated & filtered Asset Master listings.
 */

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { assetsApi } from '@/features/assets/api/assets.api';
import { assetKeys } from '@/features/assets/api/assets.keys';
import { shouldRetryAssetQuery } from '@/features/assets/utils/asset-view.utils';
import type {
  AssetListParams,
  PaginatedAssetListResponse,
} from '@/features/assets/types/asset.types';

export interface UseAssetsQueryOptions {
  params: AssetListParams;
  enabled?: boolean;
}

export function useAssetsQuery({ params, enabled = true }: UseAssetsQueryOptions) {
  return useQuery<PaginatedAssetListResponse>({
    queryKey: assetKeys.list(params),
    queryFn: ({ signal }) => assetsApi.listAssets(params, signal),
    enabled,
    placeholderData: keepPreviousData,
    retry: shouldRetryAssetQuery,
  });
}

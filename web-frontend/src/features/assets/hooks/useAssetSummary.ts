/**
 * TanStack Query hook for backend-aggregated Asset Master summary metrics.
 */

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { assetsApi } from '@/features/assets/api/assets.api';
import { assetKeys } from '@/features/assets/api/assets.keys';
import { shouldRetryAssetQuery } from '@/features/assets/utils/asset-view.utils';
import type { AssetSummary, AssetSummaryParams } from '@/features/assets/types/asset.types';

export interface UseAssetSummaryQueryOptions {
  params: AssetSummaryParams;
  enabled?: boolean;
}

export function useAssetSummaryQuery({ params, enabled = true }: UseAssetSummaryQueryOptions) {
  return useQuery<AssetSummary>({
    queryKey: assetKeys.summary(params),
    queryFn: ({ signal }) => assetsApi.getSummary(params, signal),
    enabled,
    placeholderData: keepPreviousData,
    retry: shouldRetryAssetQuery,
  });
}

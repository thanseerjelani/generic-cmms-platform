/**
 * TanStack Query hooks for fetching Asset Master detail and hierarchy nodes.
 */

import { useQuery } from '@tanstack/react-query';
import { assetsApi } from '@/features/assets/api/assets.api';
import { assetKeys } from '@/features/assets/api/assets.keys';
import { shouldRetryAssetQuery } from '@/features/assets/utils/asset-view.utils';
import type {
  AssetDetail,
  AssetHierarchyResponse,
  AssetStatusHistoryResponse,
} from '@/features/assets/types/asset.types';

export function useAssetDetailQuery(assetId: string | undefined, enabled = true) {
  return useQuery<AssetDetail>({
    queryKey: assetKeys.detail(assetId ?? ''),
    queryFn: ({ signal }) => assetsApi.getAsset(assetId!, signal),
    enabled: Boolean(assetId) && enabled,
    retry: shouldRetryAssetQuery,
  });
}

export function useAssetHierarchyQuery(assetId: string | undefined, enabled = true) {
  return useQuery<AssetHierarchyResponse>({
    queryKey: assetKeys.hierarchy(assetId ?? ''),
    queryFn: ({ signal }) => assetsApi.getAssetHierarchy(assetId!, signal),
    enabled: Boolean(assetId) && enabled,
    retry: shouldRetryAssetQuery,
  });
}

export function useAssetStatusHistoryQuery(
  assetId: string | undefined,
  enabled = true,
  params?: { page?: number; page_size?: number }
) {
  return useQuery<AssetStatusHistoryResponse>({
    queryKey: assetKeys.statusHistory(assetId ?? '', params),
    queryFn: ({ signal }) => assetsApi.getStatusHistory(assetId!, params, signal),
    enabled: Boolean(assetId) && enabled,
    retry: shouldRetryAssetQuery,
  });
}

/**
 * Hierarchical TanStack Query Key Factory for the Assets feature.
 * Includes every query parameter that affects returned server state.
 */

import type {
  AssetCategoryListParams,
  AssetListParams,
  AssetSummaryParams,
} from '@/features/assets/types/asset.types';

export const assetKeys = {
  all: ['assets'] as const,

  lists: () => [...assetKeys.all, 'list'] as const,
  list: (params: AssetListParams) => [...assetKeys.lists(), params] as const,

  details: () => [...assetKeys.all, 'detail'] as const,
  detail: (assetId: string) => [...assetKeys.details(), assetId] as const,

  hierarchies: () => [...assetKeys.all, 'hierarchy'] as const,
  hierarchy: (assetId: string) => [...assetKeys.hierarchies(), assetId] as const,

  statusHistories: () => [...assetKeys.all, 'statusHistory'] as const,
  statusHistory: (assetId: string, params?: { page?: number; page_size?: number }) =>
    [...assetKeys.statusHistories(), assetId, params ?? {}] as const,

  summaries: () => [...assetKeys.all, 'summary'] as const,
  summary: (params: AssetSummaryParams) => [...assetKeys.summaries(), params] as const,

  categories: () => [...assetKeys.all, 'categories'] as const,
  categoryList: (params?: AssetCategoryListParams) =>
    [...assetKeys.categories(), params ?? {}] as const,

  departments: () => [...assetKeys.all, 'departments'] as const,

  documents: (assetId: string) => [...assetKeys.detail(assetId), 'documents'] as const,
  availableDocuments: (search?: string) =>
    [...assetKeys.all, 'available-documents', search ?? ''] as const,
};

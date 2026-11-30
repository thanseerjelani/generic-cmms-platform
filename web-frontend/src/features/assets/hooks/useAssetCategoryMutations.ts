/**
 * TanStack Mutation hooks for Asset Category Manager modal operations.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { assetsApi } from '@/features/assets/api/assets.api';
import { assetKeys } from '@/features/assets/api/assets.keys';
import type {
  AssetCategory,
  CategoryCreatePayload,
  CategoryUpdatePayload,
} from '@/features/assets/types/asset.types';

export function useCreateAssetCategoryMutation() {
  const queryClient = useQueryClient();

  return useMutation<AssetCategory, unknown, CategoryCreatePayload>({
    mutationFn: (payload) => assetsApi.createCategory(payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: assetKeys.categories() });
    },
  });
}

export function useUpdateAssetCategoryMutation() {
  const queryClient = useQueryClient();

  return useMutation<
    AssetCategory,
    unknown,
    { categoryId: string; payload: CategoryUpdatePayload }
  >({
    mutationFn: ({ categoryId, payload }) => assetsApi.updateCategory(categoryId, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: assetKeys.categories() });
    },
  });
}

export function useArchiveAssetCategoryMutation() {
  const queryClient = useQueryClient();

  return useMutation<AssetCategory, unknown, string>({
    mutationFn: (categoryId) => assetsApi.archiveCategory(categoryId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: assetKeys.categories() });
    },
  });
}

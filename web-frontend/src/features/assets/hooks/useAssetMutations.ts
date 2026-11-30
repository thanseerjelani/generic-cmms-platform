/**
 * TanStack Mutation hooks for Create Asset and coordinated multi-endpoint Edit Asset saves.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { assetsApi } from '@/features/assets/api/assets.api';
import { assetKeys } from '@/features/assets/api/assets.keys';
import { extractApiErrorMessage } from '@/features/assets/utils/asset-view.utils';
import type { EditAssetOperations } from '@/features/assets/schemas/asset-form.schema';
import type {
  AssetCreatePayload,
  AssetDetail,
  AssetStatusChangePayload,
} from '@/features/assets/types/asset.types';

export interface SaveAssetEditVariables {
  assetId: string;
  operations: EditAssetOperations;
}

export interface SaveAssetEditResult {
  asset: AssetDetail;
  didMutate: boolean;
}

export class PartialAssetSaveError extends Error {
  completedSteps: string[];
  failedStep: string;
  causeError: unknown;

  constructor(completedSteps: string[], failedStep: string, causeError: unknown) {
    const detail = extractApiErrorMessage(causeError);
    const prefix =
      completedSteps.length > 0
        ? `Saved ${completedSteps.join(', ')}, but ${failedStep} failed: `
        : `${failedStep} failed: `;
    super(`${prefix}${detail}`);
    this.name = 'PartialAssetSaveError';
    this.completedSteps = completedSteps;
    this.failedStep = failedStep;
    this.causeError = causeError;
  }
}

export function useCreateAssetMutation() {
  const queryClient = useQueryClient();

  return useMutation<AssetDetail, unknown, AssetCreatePayload>({
    mutationFn: (payload) => assetsApi.createAsset(payload),
    onSuccess: async (created) => {
      queryClient.setQueryData(assetKeys.detail(created.id), created);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: assetKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: assetKeys.summaries() }),
      ]);
    },
  });
}

export function useSaveAssetEditMutation() {
  const queryClient = useQueryClient();

  return useMutation<SaveAssetEditResult, unknown, SaveAssetEditVariables>({
    mutationFn: async ({ assetId, operations }) => {
      const completedSteps: string[] = [];
      let latestAsset: AssetDetail | null = null;

      try {
        if (operations.patchPayload) {
          latestAsset = await assetsApi.updateAsset(assetId, operations.patchPayload);
          completedSteps.push('asset details');
        }

        if (operations.statusChange) {
          latestAsset = await assetsApi.changeAssetStatus(assetId, operations.statusChange);
          completedSteps.push('operational status');
        }

        if (operations.parentChange) {
          if (operations.parentChange.type === 'assign') {
            latestAsset = await assetsApi.assignAssetParent(assetId, {
              parent_asset_id: operations.parentChange.parentId,
            });
          } else {
            latestAsset = await assetsApi.removeAssetParent(assetId);
          }
          completedSteps.push('parent asset');
        }

        if (operations.locationChange) {
          latestAsset = await assetsApi.relocateAsset(assetId, {
            location_id: operations.locationChange.locationId,
          });
          completedSteps.push('physical location');
        }
      } catch (err) {
        if (completedSteps.length > 0) {
          await queryClient.invalidateQueries({ queryKey: assetKeys.detail(assetId) });
          await queryClient.invalidateQueries({ queryKey: assetKeys.hierarchy(assetId) });
        }
        const failedStep =
          !operations.patchPayload || completedSteps.includes('asset details')
            ? !operations.statusChange || completedSteps.includes('operational status')
              ? !operations.parentChange || completedSteps.includes('parent asset')
                ? 'physical location'
                : 'parent asset'
              : 'operational status'
            : 'asset details';
        throw new PartialAssetSaveError(completedSteps, failedStep, err);
      }

      if (completedSteps.length === 0) {
        const current = await assetsApi.getAsset(assetId);
        return { asset: current, didMutate: false };
      }

      const refreshed = await assetsApi.getAsset(assetId);
      return { asset: latestAsset ? refreshed : refreshed, didMutate: true };
    },
    onSuccess: async (result, variables) => {
      queryClient.setQueryData(assetKeys.detail(variables.assetId), result.asset);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: assetKeys.detail(variables.assetId) }),
        queryClient.invalidateQueries({ queryKey: assetKeys.hierarchy(variables.assetId) }),
        queryClient.invalidateQueries({ queryKey: assetKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: assetKeys.summaries() }),
      ]);
    },
  });
}

export function useArchiveAssetMutation() {
  const queryClient = useQueryClient();

  return useMutation<AssetDetail, unknown, string>({
    mutationFn: (assetId: string) => assetsApi.archiveAsset(assetId),
    onSuccess: async (archived) => {
      queryClient.setQueryData(assetKeys.detail(archived.id), archived);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: assetKeys.detail(archived.id) }),
        queryClient.invalidateQueries({ queryKey: assetKeys.hierarchy(archived.id) }),
        queryClient.invalidateQueries({ queryKey: assetKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: assetKeys.summaries() }),
      ]);
    },
  });
}

export function useChangeAssetStatusMutation() {
  const queryClient = useQueryClient();

  return useMutation<AssetDetail, unknown, { assetId: string; payload: AssetStatusChangePayload }>({
    mutationFn: ({ assetId, payload }) => assetsApi.changeAssetStatus(assetId, payload),
    onSuccess: async (updated, variables) => {
      queryClient.setQueryData(assetKeys.detail(updated.id), updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: assetKeys.detail(variables.assetId) }),
        queryClient.invalidateQueries({ queryKey: assetKeys.statusHistory(variables.assetId) }),
        queryClient.invalidateQueries({ queryKey: assetKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: assetKeys.summaries() }),
      ]);
    },
  });
}

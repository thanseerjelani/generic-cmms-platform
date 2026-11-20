/**
 * TanStack Query hooks for Location Subtree Lifecycle operations.
 * Coordinates:
 * 1. Subtree dry-run preview (discovers nodes, computes changes, evaluates blockers, returns snapshot hash).
 * 2. Atomic subtree execution (requires explicit confirmation, expected_root_version, and matching snapshot_hash).
 * 3. Cache invalidation across lists, trees, and affected details.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import type {
  SubtreeDryRunOut,
  SubtreeExecuteOut,
  SubtreeExecuteRequest,
} from '@/features/locations/types/location.types';

export type SubtreeOperationType = 'DEACTIVATE_SUBTREE' | 'ARCHIVE_SUBTREE';

export interface SubtreeDryRunVariables {
  locationId: string;
  operation: SubtreeOperationType;
}

export interface SubtreeExecuteVariables {
  locationId: string;
  operation: SubtreeOperationType;
  payload: SubtreeExecuteRequest;
}

export interface UseSubtreeDryRunOptions {
  onSuccess?: (data: SubtreeDryRunOut, variables: SubtreeDryRunVariables) => void;
  onError?: (error: Error, variables: SubtreeDryRunVariables) => void;
}

export interface UseSubtreeExecuteOptions {
  onSuccess?: (data: SubtreeExecuteOut, variables: SubtreeExecuteVariables) => void;
  onError?: (error: Error, variables: SubtreeExecuteVariables) => void;
}

/**
 * Mutation hook for executing on-demand subtree dry-run analysis.
 */
export function useSubtreeDryRunMutation(options: UseSubtreeDryRunOptions = {}) {
  return useMutation<SubtreeDryRunOut, Error, SubtreeDryRunVariables>({
    mutationFn: async ({ locationId, operation }) => {
      if (operation === 'DEACTIVATE_SUBTREE') {
        return locationsApi.dryRunDeactivateSubtree(locationId);
      } else if (operation === 'ARCHIVE_SUBTREE') {
        return locationsApi.dryRunArchiveSubtree(locationId);
      }
      throw new Error(`Unsupported subtree operation: ${String(operation)}`);
    },
    onSuccess: (data, variables) => {
      options.onSuccess?.(data, variables);
    },
    onError: (error, variables) => {
      options.onError?.(error, variables);
    },
  });
}

/**
 * Mutation hook for atomic execution of subtree transitions.
 */
export function useSubtreeExecuteMutation(options: UseSubtreeExecuteOptions = {}) {
  const queryClient = useQueryClient();

  return useMutation<SubtreeExecuteOut, Error, SubtreeExecuteVariables>({
    mutationFn: async ({ locationId, operation, payload }) => {
      if (operation === 'DEACTIVATE_SUBTREE') {
        return locationsApi.executeDeactivateSubtree(locationId, payload);
      } else if (operation === 'ARCHIVE_SUBTREE') {
        return locationsApi.executeArchiveSubtree(locationId, payload);
      }
      throw new Error(`Unsupported subtree operation: ${String(operation)}`);
    },
    onSuccess: (data, variables) => {
      // Invalidate all location hierarchies, lists, and detail views
      void queryClient.invalidateQueries({ queryKey: locationKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: locationKeys.trees() });
      void queryClient.invalidateQueries({ queryKey: locationKeys.details() });

      options.onSuccess?.(data, variables);
    },
    onError: (error, variables) => {
      options.onError?.(error, variables);
    },
  });
}

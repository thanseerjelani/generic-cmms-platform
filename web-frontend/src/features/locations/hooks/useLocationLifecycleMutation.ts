/**
 * TanStack Query Mutation hook for Location Lifecycle transitions.
 * Supports DEACTIVATE, REACTIVATE, and ARCHIVE operations with optimistic concurrency
 * and surgical invalidation of location lists, trees, details, and summaries.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import type {
  LocationArchiveRequest,
  LocationDeactivateRequest,
  LocationDetail,
  LocationLifecycleAction,
  LocationReactivateRequest,
} from '@/features/locations/types/location.types';

export interface LocationLifecycleVariables {
  locationId: string;
  action: LocationLifecycleAction;
  payload: LocationDeactivateRequest | LocationReactivateRequest | LocationArchiveRequest;
}

export interface UseLocationLifecycleMutationOptions {
  onSuccess?: (data: LocationDetail, variables: LocationLifecycleVariables) => void;
  onError?: (error: Error, variables: LocationLifecycleVariables) => void;
}

export function useLocationLifecycleMutation(
  options: UseLocationLifecycleMutationOptions = {},
) {
  const queryClient = useQueryClient();

  return useMutation<LocationDetail, Error, LocationLifecycleVariables>({
    mutationFn: async ({ locationId, action, payload }) => {
      switch (action) {
        case 'DEACTIVATE':
          return locationsApi.deactivateLocation(
            locationId,
            payload as LocationDeactivateRequest,
          );
        case 'REACTIVATE':
          return locationsApi.reactivateLocation(
            locationId,
            payload as LocationReactivateRequest,
          );
        case 'ARCHIVE':
          return locationsApi.archiveLocation(
            locationId,
            payload as LocationArchiveRequest,
          );
        default:
          throw new Error(`Unsupported lifecycle action: ${String(action)}`);
      }
    },
    onSuccess: (data, variables) => {
      // Invalidate list, tree, and specific location caches
      void queryClient.invalidateQueries({ queryKey: locationKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: locationKeys.trees() });
      void queryClient.invalidateQueries({
        queryKey: locationKeys.detail(variables.locationId),
      });
      void queryClient.invalidateQueries({
        queryKey: locationKeys.summary(variables.locationId),
      });

      options.onSuccess?.(data, variables);
    },
    onError: (error, variables) => {
      options.onError?.(error, variables);
    },
  });
}

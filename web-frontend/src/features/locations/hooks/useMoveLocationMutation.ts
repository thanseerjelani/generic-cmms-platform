/**
 * TanStack Query Mutation hook for moving / reparenting a Location.
 * Handles optimistic concurrency versioning and invalidates affected caches.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import type {
  LocationDetail,
  LocationMoveRequest,
} from '@/features/locations/types/location.types';

export interface MoveLocationVariables {
  locationId: string;
  payload: LocationMoveRequest;
}

export interface UseMoveLocationMutationOptions {
  onSuccess?: (data: LocationDetail) => void;
  onError?: (error: Error) => void;
}

export function useMoveLocationMutation(
  options: UseMoveLocationMutationOptions = {},
) {
  const queryClient = useQueryClient();

  return useMutation<LocationDetail, Error, MoveLocationVariables>({
    mutationFn: ({ locationId, payload }) =>
      locationsApi.moveLocation(locationId, payload),
    onSuccess: (data, variables) => {
      // Invalidate all location lists, trees, and the moved entity's detail cache
      void queryClient.invalidateQueries({ queryKey: locationKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: locationKeys.trees() });
      void queryClient.invalidateQueries({
        queryKey: locationKeys.detail(variables.locationId),
      });
      options.onSuccess?.(data);
    },
    onError: (error) => {
      options.onError?.(error);
    },
  });
}

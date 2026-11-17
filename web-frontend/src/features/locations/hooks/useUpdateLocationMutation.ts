/**
 * TanStack Query Mutation hook for updating Location metadata.
 * Handles optimistic concurrency versioning and invalidates affected caches.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import type {
  LocationDetail,
  LocationUpdateRequest,
} from '@/features/locations/types/location.types';

export interface UpdateLocationVariables {
  locationId: string;
  payload: LocationUpdateRequest;
}

export interface UseUpdateLocationMutationOptions {
  onSuccess?: (data: LocationDetail) => void;
  onError?: (error: Error) => void;
}

export function useUpdateLocationMutation(
  options: UseUpdateLocationMutationOptions = {},
) {
  const queryClient = useQueryClient();

  return useMutation<LocationDetail, Error, UpdateLocationVariables>({
    mutationFn: ({ locationId, payload }) =>
      locationsApi.updateLocation(locationId, payload),
    onSuccess: (data, variables) => {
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

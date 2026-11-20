/**
 * TanStack Query Mutation hook for creating a Location.
 * Invalidates affected location list and hierarchy tree query caches.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import type {
  LocationCreateRequest,
  LocationDetail,
} from '@/features/locations/types/location.types';

export interface UseCreateLocationMutationOptions {
  onSuccess?: (data: LocationDetail) => void;
  onError?: (error: Error) => void;
}

export function useCreateLocationMutation(
  options: UseCreateLocationMutationOptions = {},
) {
  const queryClient = useQueryClient();

  return useMutation<LocationDetail, Error, LocationCreateRequest>({
    mutationFn: (payload: LocationCreateRequest) =>
      locationsApi.createLocation(payload),
    onSuccess: (data) => {
      // Invalidate all location lists and hierarchy trees
      void queryClient.invalidateQueries({ queryKey: locationKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: locationKeys.trees() });
      options.onSuccess?.(data);
    },
    onError: (error) => {
      options.onError?.(error);
    },
  });
}

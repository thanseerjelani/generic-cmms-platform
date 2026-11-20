/**
 * TanStack Query Mutation hook for Location Type Transition Matrix administration.
 * Replaces permitted parent-child type transitions and invalidates
 * the location types catalogue cache for all consumers.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import type {
  TransitionMatrixOut,
  TransitionMatrixUpdateRequest,
} from '@/features/locations/types/location.types';

export interface UseLocationTypeMatrixMutationOptions {
  onSuccess?: (data: TransitionMatrixOut) => void;
  onError?: (error: Error) => void;
}

export function useLocationTypeMatrixMutation(
  options: UseLocationTypeMatrixMutationOptions = {},
) {
  const queryClient = useQueryClient();

  return useMutation<
    TransitionMatrixOut,
    Error,
    TransitionMatrixUpdateRequest
  >({
    mutationFn: (payload) => locationsApi.updateTransitionMatrix(payload),
    onSuccess: (data) => {
      // Invalidate Location Types query cache so LocationForm, LocationPicker, and MoveLocationDialog receive updated rules
      void queryClient.invalidateQueries({ queryKey: locationKeys.types });
      options.onSuccess?.(data);
    },
    onError: (error) => {
      options.onError?.(error);
    },
  });
}

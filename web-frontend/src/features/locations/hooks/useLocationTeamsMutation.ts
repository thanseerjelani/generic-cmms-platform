/**
 * TanStack Query Mutation hooks for Location Team Responsibility assignments.
 * Supports assigning PRIMARY / SUPPORTING teams and removing assignments.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import type {
  LocationDetail,
  LocationTeamAssignRequest,
} from '@/features/locations/types/location.types';

export interface AssignTeamVariables {
  locationId: string;
  payload: LocationTeamAssignRequest;
}

export interface RemoveTeamVariables {
  locationId: string;
  teamId: string;
}

export interface UseLocationTeamsMutationOptions {
  onSuccess?: (data: LocationDetail) => void;
  onError?: (error: Error) => void;
}

export function useAssignLocationTeamMutation(
  options: UseLocationTeamsMutationOptions = {},
) {
  const queryClient = useQueryClient();

  return useMutation<LocationDetail, Error, AssignTeamVariables>({
    mutationFn: ({ locationId, payload }) =>
      locationsApi.assignLocationTeam(locationId, payload),
    onSuccess: (data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: locationKeys.detail(variables.locationId),
      });
      void queryClient.invalidateQueries({
        queryKey: locationKeys.teams(variables.locationId),
      });
      options.onSuccess?.(data);
    },
    onError: (error) => {
      options.onError?.(error);
    },
  });
}

export function useRemoveLocationTeamMutation(
  options: UseLocationTeamsMutationOptions = {},
) {
  const queryClient = useQueryClient();

  return useMutation<LocationDetail, Error, RemoveTeamVariables>({
    mutationFn: ({ locationId, teamId }) =>
      locationsApi.removeLocationTeam(locationId, teamId),
    onSuccess: (data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: locationKeys.detail(variables.locationId),
      });
      void queryClient.invalidateQueries({
        queryKey: locationKeys.teams(variables.locationId),
      });
      options.onSuccess?.(data);
    },
    onError: (error) => {
      options.onError?.(error);
    },
  });
}

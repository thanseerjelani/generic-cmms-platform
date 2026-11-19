/**
 * TanStack Query Mutation hook for replacing a User's Location Access Scopes.
 * Calls PUT /api/v1/users/:userId/location-scopes
 * Requires locations.manage_scopes permission.
 * Enforces atomic replacement of scope mode (GLOBAL or RESTRICTED) and root location IDs.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { usersApi } from '@/lib/api/users.api';
import { userScopeKeys } from '@/features/users/api/userScope.keys';
import type {
  UserLocationScopesOut,
  UserLocationScopesReplaceRequest,
} from '@/features/locations/types/location.types';

export interface ReplaceUserLocationScopesVariables {
  userId: string;
  payload: UserLocationScopesReplaceRequest;
}

export interface UseUserLocationScopeMutationOptions {
  onSuccess?: (data: UserLocationScopesOut, variables: ReplaceUserLocationScopesVariables) => void;
  onError?: (error: Error, variables: ReplaceUserLocationScopesVariables) => void;
}

export function useUserLocationScopeMutation(
  options: UseUserLocationScopeMutationOptions = {},
) {
  const queryClient = useQueryClient();

  return useMutation<UserLocationScopesOut, Error, ReplaceUserLocationScopesVariables>({
    mutationFn: ({ userId, payload }) =>
      usersApi.replaceUserLocationScopes(userId, payload),
    onSuccess: (data, variables) => {
      // Invalidate the target user's location scopes cache
      void queryClient.invalidateQueries({
        queryKey: userScopeKeys.user(variables.userId),
      });

      options.onSuccess?.(data, variables);
    },
    onError: (error, variables) => {
      options.onError?.(error, variables);
    },
  });
}

/**
 * TanStack Query Hook for fetching User Location Scopes.
 * Queries GET /api/v1/users/:userId/location-scopes
 * Requires locations.manage_scopes permission.
 */

import { useQuery } from '@tanstack/react-query';
import { usersApi } from '@/lib/api/users.api';
import { userScopeKeys } from '@/features/users/api/userScope.keys';
import type { UserLocationScopesOut } from '@/features/locations/types/location.types';

export interface UseUserLocationScopeQueryOptions {
  enabled?: boolean;
}

export function useUserLocationScopeQuery(
  userId: string | undefined,
  options: UseUserLocationScopeQueryOptions = {},
) {
  return useQuery<UserLocationScopesOut, Error>({
    queryKey: userScopeKeys.user(userId ?? ''),
    queryFn: ({ signal }) => {
      if (!userId) {
        throw new Error('User ID is required to fetch location scopes.');
      }
      return usersApi.getUserLocationScopes(userId, signal);
    },
    enabled: Boolean(userId) && (options.enabled ?? true),
    staleTime: 60 * 1000,
  });
}

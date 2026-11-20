/**
 * TanStack Query hook for single Location detail by ID.
 * Supports configurable cache freshness and immediate refetch on mount.
 */

import { useQuery } from '@tanstack/react-query';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import type { LocationDetail } from '@/features/locations/types/location.types';

export interface UseLocationDetailQueryOptions {
  enabled?: boolean;
  staleTime?: number;
  refetchOnMount?: boolean | 'always';
}

export function useLocationDetailQuery(
  locationId?: string | null,
  options: UseLocationDetailQueryOptions = {},
) {
  const { enabled = true, staleTime, refetchOnMount } = options;

  return useQuery<LocationDetail>({
    queryKey: locationId ? locationKeys.detail(locationId) : locationKeys.details(),
    queryFn: ({ signal }) => {
      if (!locationId) {
        return Promise.reject(new Error('Location ID is required'));
      }
      return locationsApi.getLocationDetail(locationId, signal);
    },
    enabled: Boolean(locationId) && enabled,
    staleTime,
    refetchOnMount,
  });
}

/**
 * TanStack Query hook for paginated and filtered Location lists.
 */

import { useQuery } from '@tanstack/react-query';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import type {
  LocationListParams,
  LocationListResponse,
} from '@/features/locations/types/location.types';

export interface UseLocationsQueryOptions {
  params?: LocationListParams;
  enabled?: boolean;
}

export function useLocationsQuery(options: UseLocationsQueryOptions = {}) {
  const { params, enabled = true } = options;

  return useQuery<LocationListResponse>({
    queryKey: locationKeys.list(params),
    queryFn: ({ signal }) => locationsApi.listLocations(params, signal),
    enabled,
  });
}


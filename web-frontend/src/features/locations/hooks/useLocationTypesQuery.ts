/**
 * TanStack Query hook for Location Types catalogue.
 */

import { useQuery } from '@tanstack/react-query';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import type { LocationType } from '@/features/locations/types/location.types';

export interface UseLocationTypesQueryOptions {
  params?: { include_inactive?: boolean };
  enabled?: boolean;
}

export function useLocationTypesQuery(
  options: UseLocationTypesQueryOptions = {},
) {
  const { params, enabled = true } = options;

  return useQuery<LocationType[]>({
    queryKey: locationKeys.typeList(params),
    queryFn: ({ signal }) => locationsApi.listLocationTypes(params, signal),
    enabled,
    staleTime: 5 * 60 * 1_000, // 5 minutes reference data freshness
  });
}


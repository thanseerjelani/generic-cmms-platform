/**
 * TanStack Query hook for recursive Location hierarchy tree.
 */

import { useQuery } from '@tanstack/react-query';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import type {
  LocationTreeNode,
  LocationTreeParams,
} from '@/features/locations/types/location.types';

export interface UseLocationTreeQueryOptions {
  params?: LocationTreeParams;
  enabled?: boolean;
}

export function useLocationTreeQuery(options: UseLocationTreeQueryOptions = {}) {
  const { params, enabled = true } = options;

  return useQuery<LocationTreeNode[]>({
    queryKey: locationKeys.tree(params),
    queryFn: ({ signal }) => locationsApi.getLocationTree(params, signal),
    enabled,
  });
}


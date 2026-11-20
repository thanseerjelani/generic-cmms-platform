/**
 * TanStack Query Hook for fetching Location Document Attachments metadata.
 */

import { useQuery } from '@tanstack/react-query';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import type { LocationAttachment } from '@/features/locations/types/location.types';

export interface UseLocationDocumentsQueryOptions {
  enabled?: boolean;
}

export function useLocationDocumentsQuery(
  locationId?: string | null,
  options: UseLocationDocumentsQueryOptions = {},
) {
  const { enabled = true } = options;

  return useQuery<LocationAttachment[]>({
    queryKey: locationId ? locationKeys.documents(locationId) : locationKeys.all,
    queryFn: ({ signal }) => {
      if (!locationId) {
        return Promise.reject(new Error('Location ID is required'));
      }
      return locationsApi.listLocationDocuments(locationId, signal);
    },
    enabled: Boolean(locationId) && enabled,
  });
}

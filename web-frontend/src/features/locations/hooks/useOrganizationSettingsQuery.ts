/**
 * TanStack Query hook for Organization Settings.
 * Used to retrieve installation-level configuration such as location.code_mode.
 */

import { useQuery } from '@tanstack/react-query';
import { organizationApi } from '@/lib/api/organization.api';
import type { OrganizationSettings } from '@/types/api';

export interface UseOrganizationSettingsQueryOptions {
  enabled?: boolean;
}

export function useOrganizationSettingsQuery(
  options: UseOrganizationSettingsQueryOptions = {},
) {
  const { enabled = true } = options;

  return useQuery<OrganizationSettings>({
    queryKey: ['organization', 'settings'] as const,
    queryFn: () => organizationApi.getSettings(),
    enabled,
    staleTime: 5 * 60 * 1000, // 5 minutes freshness for organization settings
  });
}

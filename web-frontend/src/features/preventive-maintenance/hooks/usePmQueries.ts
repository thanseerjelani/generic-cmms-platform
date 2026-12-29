import { useQuery } from '@tanstack/react-query';

import { checklistsApi } from '@/features/checklists/api/checklists.api';
import { assetsApi } from '@/lib/api/assets.api';
import { teamsApi } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';

import { pmApi } from '../api/pm.api';
import { pmKeys } from '../api/pm.keys';
import type {
  PmCalendarFilterParams,
  PmIntervalUnit,
  PublishedChecklistCatalogEntry,
} from '../types/pm.types';

export function usePmCalendarQuery(params: PmCalendarFilterParams, enabled = true) {
  return useQuery({
    queryKey: pmKeys.calendarWindow(params),
    queryFn: ({ signal }) => pmApi.getCalendar(params, signal),
    enabled: enabled && Boolean(params.from_at) && Boolean(params.to_at),
  });
}

export function usePmTodaySummaryQuery(
  params: {
    asset_id?: string;
    checklist_template_id?: string;
    interval_unit?: PmIntervalUnit;
    assignee_user_id?: string;
    from_at?: string;
    to_at?: string;
  } = {},
  enabled = true
) {
  return useQuery({
    queryKey: pmKeys.todaySummary(params),
    queryFn: ({ signal }) => pmApi.getTodaySummary(params, signal),
    enabled,
  });
}

export function useAssignmentBatchesQuery(
  params: { status?: string; search?: string; page?: number; page_size?: number } = {},
  enabled = true
) {
  return useQuery({
    queryKey: pmKeys.batchList(params),
    queryFn: ({ signal }) => pmApi.listAssignmentBatches(params, signal),
    enabled,
  });
}

export function useAssignmentBatchDetailQuery(batchId: string | null, enabled = true) {
  return useQuery({
    queryKey: pmKeys.batchDetail(batchId ?? ''),
    queryFn: ({ signal }) => pmApi.getAssignmentBatch(batchId!, signal),
    enabled: enabled && Boolean(batchId),
  });
}

export function usePublishedChecklistsCatalogQuery(enabled = true) {
  return useQuery({
    queryKey: pmKeys.publishedCatalog(),
    staleTime: 5 * 60 * 1000,
    enabled,
    queryFn: async ({ signal }): Promise<PublishedChecklistCatalogEntry[]> => {
      const list = await checklistsApi.listChecklists({ page: 1, page_size: 100 }, signal);
      const published = list.items.filter(
        (c) => c.is_active && Boolean(c.current_published_version_id)
      );
      const details = await Promise.all(
        published.map((c) => checklistsApi.getChecklistDetail(c.id, signal))
      );
      return details
        .filter((d) => d.current_version && d.current_version.checkpoints.length > 0)
        .map((d) => {
          const ver = d.current_version!;
          const sortedCheckpoints = [...ver.checkpoints].sort(
            (a, b) => a.display_order - b.display_order
          );
          return {
            checklistId: d.id,
            checklistCode: d.template_code,
            checklistName: d.name,
            description: d.description,
            publishedVersionId: ver.id,
            versionNumber: ver.version_number,
            checkpoints: sortedCheckpoints.map((cp) => ({
              id: cp.id,
              code: cp.code,
              prompt: cp.prompt_snapshot,
              response_type: cp.response_type,
              is_required: cp.is_required,
              display_order: cp.display_order,
              expected_value: cp.expected_value,
              instructions: cp.instructions,
              checklistId: d.id,
              checklistName: d.name,
              publishedVersionId: ver.id,
              versionNumber: ver.version_number,
            })),
          };
        });
    },
  });
}

export function usePmAssignableAssetsQuery(enabled = true) {
  return useQuery({
    queryKey: [...pmKeys.all, 'assignable-assets'] as const,
    staleTime: 5 * 60 * 1000,
    enabled,
    queryFn: ({ signal }) =>
      assetsApi.listAssets({ page: 1, page_size: 200, status: 'ACTIVE' }, signal),
  });
}

export function usePmAssignableUsersQuery(
  enabled = true,
  options?: { role_code?: string }
) {
  return useQuery({
    queryKey: [...pmKeys.all, 'assignable-users', options?.role_code ?? ''] as const,
    staleTime: 5 * 60 * 1000,
    enabled,
    queryFn: () =>
      usersApi.listUsers({
        status: 'ACTIVE',
        limit: 100,
        role_code: options?.role_code,
      }),
  });
}

export function usePmAssignableTeamsQuery(enabled = true) {
  return useQuery({
    queryKey: [...pmKeys.all, 'assignable-teams'] as const,
    staleTime: 5 * 60 * 1000,
    enabled,
    queryFn: () => teamsApi.listTeams({ status: 'ACTIVE', limit: 100 }),
  });
}

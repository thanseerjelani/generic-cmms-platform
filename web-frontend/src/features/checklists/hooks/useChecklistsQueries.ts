/**
 * TanStack Query hooks for reading Checklists, Versions, and Previews.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { checklistsApi } from '@/features/checklists/api/checklists.api';
import { checklistKeys } from '@/features/checklists/api/checklists.keys';
import type { ChecklistListParams } from '@/features/checklists/types/checklist.types';
import { shouldRetryChecklistQuery } from '@/features/checklists/utils/checklist.utils';

export function useChecklistsListQuery(params: ChecklistListParams, enabled = true) {
  return useQuery({
    queryKey: checklistKeys.list(params),
    queryFn: ({ signal }) => checklistsApi.listChecklists(params, signal),
    enabled,
    staleTime: 60 * 1_000,
    placeholderData: keepPreviousData,
    retry: shouldRetryChecklistQuery,
  });
}

export function useChecklistDetailQuery(checklistId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: checklistKeys.detail(checklistId ?? ''),
    queryFn: ({ signal }) => checklistsApi.getChecklistDetail(checklistId!, signal),
    enabled: Boolean(checklistId) && enabled,
    staleTime: 30 * 1_000,
    retry: shouldRetryChecklistQuery,
  });
}

export function useChecklistVersionDetailQuery(versionId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: checklistKeys.versionDetail(versionId ?? ''),
    queryFn: ({ signal }) => checklistsApi.getVersionDetail(versionId!, signal),
    enabled: Boolean(versionId) && enabled,
    staleTime: 30 * 1_000,
    retry: shouldRetryChecklistQuery,
  });
}

export function useChecklistVersionPreviewQuery(versionId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: checklistKeys.versionPreview(versionId ?? ''),
    queryFn: ({ signal }) => checklistsApi.previewVersion(versionId!, signal),
    enabled: Boolean(versionId) && enabled,
    staleTime: 30 * 1_000,
    retry: shouldRetryChecklistQuery,
  });
}

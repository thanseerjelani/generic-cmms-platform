/**
 * Centralized hierarchical TanStack Query key factory for Checklists.
 */
import type { ChecklistListParams } from '@/features/checklists/types/checklist.types';

export const checklistKeys = {
  all: ['checklists'] as const,

  lists: () => [...checklistKeys.all, 'list'] as const,
  list: (filters: ChecklistListParams) => [...checklistKeys.lists(), filters] as const,

  details: () => [...checklistKeys.all, 'detail'] as const,
  detail: (checklistId: string) => [...checklistKeys.details(), checklistId] as const,

  versions: () => [...checklistKeys.all, 'versions'] as const,
  versionDetail: (versionId: string) =>
    [...checklistKeys.versions(), 'detail', versionId] as const,
  versionPreview: (versionId: string) =>
    [...checklistKeys.versions(), 'preview', versionId] as const,
};

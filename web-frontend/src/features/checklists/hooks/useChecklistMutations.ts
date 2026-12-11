/**
 * TanStack Query mutation hooks for Checklist lifecycle and flat checkpoint authoring.
 * All cache invalidations are scoped cleanly to `checklistKeys`.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { checklistsApi } from '@/features/checklists/api/checklists.api';
import { checklistKeys } from '@/features/checklists/api/checklists.keys';
import type {
  ChecklistCreateRequest,
  ChecklistDraftUpdateRequest,
  CheckpointAddRequest,
  CheckpointReorderRequest,
  CheckpointUpdateRequest,
  CreateDraftFromPublishedRequest,
  PublishVersionRequest,
  RetireRequest,
} from '@/features/checklists/types/checklist.types';
import { extractChecklistApiError } from '@/features/checklists/utils/checklist.utils';
import { toast } from '@/store/toast.store';

export function useCreateChecklistMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: ChecklistCreateRequest) => checklistsApi.createChecklist(payload),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: checklistKeys.lists() });
      queryClient.setQueryData(checklistKeys.detail(created.id), created);
      toast.success(
        `"${created.name}" (${created.checkpoint_count} checkpoint${
          created.checkpoint_count === 1 ? '' : 's'
        }) was saved as Draft v1.`,
        'Checklist Created'
      );
    },
    onError: (error) => {
      toast.error(
        extractChecklistApiError(error, 'Could not create checklist.'),
        'Failed to Create Checklist'
      );
    },
  });
}

export function useCreateDraftFromPublishedMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      checklistId,
      payload,
    }: {
      checklistId: string;
      payload?: CreateDraftFromPublishedRequest;
    }) => checklistsApi.createDraftFromPublished(checklistId, payload),
    onSuccess: (draft, { checklistId }) => {
      void queryClient.invalidateQueries({ queryKey: checklistKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: checklistKeys.detail(checklistId) });
      queryClient.setQueryData(checklistKeys.versionDetail(draft.id), draft);
    },
    onError: (error) => {
      toast.error(
        extractChecklistApiError(
          error,
          'Could not create a new draft version from the published checklist.'
        ),
        'Failed to Open Draft Version'
      );
    },
  });
}

export function useUpdateDraftVersionMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      versionId,
      payload,
    }: {
      versionId: string;
      checklistId: string;
      payload: ChecklistDraftUpdateRequest;
    }) => checklistsApi.updateDraftVersion(versionId, payload),
    onSuccess: (updated, { checklistId }) => {
      queryClient.setQueryData(checklistKeys.versionDetail(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: checklistKeys.versionPreview(updated.id) });
      void queryClient.invalidateQueries({ queryKey: checklistKeys.detail(checklistId) });
      void queryClient.invalidateQueries({ queryKey: checklistKeys.lists() });
      toast.success(
        `Draft v${updated.version_number} saved with ${updated.checkpoint_count} checkpoint${
          updated.checkpoint_count === 1 ? '' : 's'
        }.`,
        'Checklist Updated'
      );
    },
    onError: (error) => {
      toast.error(
        extractChecklistApiError(error, 'Could not update checklist draft.'),
        'Update Failed'
      );
    },
  });
}

export function useAddCheckpointMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      versionId,
      payload,
    }: {
      versionId: string;
      checklistId: string;
      payload: CheckpointAddRequest;
    }) => checklistsApi.addCheckpointToDraft(versionId, payload),
    onSuccess: (updated, { checklistId }) => {
      queryClient.setQueryData(checklistKeys.versionDetail(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: checklistKeys.versionPreview(updated.id) });
      void queryClient.invalidateQueries({ queryKey: checklistKeys.detail(checklistId) });
      void queryClient.invalidateQueries({ queryKey: checklistKeys.lists() });
      toast.success(
        `Checkpoint added to Draft v${updated.version_number} (total: ${updated.checkpoint_count}).`,
        'Checkpoint Added'
      );
    },
    onError: (error) => {
      toast.error(
        extractChecklistApiError(error, 'Could not add checkpoint.'),
        'Failed to Add Checkpoint'
      );
    },
  });
}

export function useUpdateCheckpointMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      versionId,
      checkpointId,
      payload,
    }: {
      versionId: string;
      checklistId: string;
      checkpointId: string;
      payload: CheckpointUpdateRequest;
    }) => checklistsApi.updateCheckpointInDraft(versionId, checkpointId, payload),
    onSuccess: (updated, { checklistId }) => {
      queryClient.setQueryData(checklistKeys.versionDetail(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: checklistKeys.versionPreview(updated.id) });
      void queryClient.invalidateQueries({ queryKey: checklistKeys.detail(checklistId) });
      void queryClient.invalidateQueries({ queryKey: checklistKeys.lists() });
    },
  });
}

export function useRemoveCheckpointMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      versionId,
      checkpointId,
    }: {
      versionId: string;
      checklistId: string;
      checkpointId: string;
    }) => checklistsApi.removeCheckpointFromDraft(versionId, checkpointId),
    onSuccess: (updated, { checklistId }) => {
      queryClient.setQueryData(checklistKeys.versionDetail(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: checklistKeys.versionPreview(updated.id) });
      void queryClient.invalidateQueries({ queryKey: checklistKeys.detail(checklistId) });
      void queryClient.invalidateQueries({ queryKey: checklistKeys.lists() });
    },
  });
}

export function useReorderCheckpointsMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      versionId,
      payload,
    }: {
      versionId: string;
      checklistId: string;
      payload: CheckpointReorderRequest;
    }) => checklistsApi.reorderCheckpointsInDraft(versionId, payload),
    onSuccess: (updated, { checklistId }) => {
      queryClient.setQueryData(checklistKeys.versionDetail(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: checklistKeys.versionPreview(updated.id) });
      void queryClient.invalidateQueries({ queryKey: checklistKeys.detail(checklistId) });
    },
  });
}

export function usePublishVersionMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      versionId,
      payload,
    }: {
      versionId: string;
      checklistId: string;
      payload?: PublishVersionRequest;
    }) => checklistsApi.publishVersion(versionId, payload),
    onSuccess: (published, { checklistId }) => {
      queryClient.setQueryData(checklistKeys.versionDetail(published.id), published);
      void queryClient.invalidateQueries({ queryKey: checklistKeys.versionPreview(published.id) });
      void queryClient.invalidateQueries({ queryKey: checklistKeys.detail(checklistId) });
      void queryClient.invalidateQueries({ queryKey: checklistKeys.lists() });
      toast.success(
        `Version v${published.version_number} is now published and immutable.`,
        'Checklist Published'
      );
    },
    onError: (error) => {
      toast.error(
        extractChecklistApiError(error, 'Could not publish checklist version.'),
        'Publish Failed'
      );
    },
  });
}

export function useRetireChecklistMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ checklistId, payload }: { checklistId: string; payload?: RetireRequest }) =>
      checklistsApi.retireChecklist(checklistId, payload),
    onSuccess: (retired) => {
      void queryClient.invalidateQueries({ queryKey: checklistKeys.lists() });
      queryClient.setQueryData(checklistKeys.detail(retired.id), retired);
      toast.success(
        `"${retired.name}" has been retired. Switch to the Retired filter to restore it back.`,
        'Checklist Retired'
      );
    },
    onError: (error) => {
      toast.error(
        extractChecklistApiError(error, 'Could not retire checklist.'),
        'Retire Failed'
      );
    },
  });
}

export function useRestoreChecklistMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (checklistId: string) => checklistsApi.restoreChecklist(checklistId),
    onSuccess: (restored) => {
      void queryClient.invalidateQueries({ queryKey: checklistKeys.lists() });
      queryClient.setQueryData(checklistKeys.detail(restored.id), restored);
      toast.success(
        `"${restored.name}" has been restored and is active again.`,
        'Checklist Restored'
      );
    },
    onError: (error) => {
      toast.error(
        extractChecklistApiError(error, 'Could not restore checklist.'),
        'Restore Failed'
      );
    },
  });
}

export function useDeleteDraftChecklistMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (checklistId: string) => checklistsApi.deleteDraftChecklist(checklistId),
    onSuccess: (_, checklistId) => {
      void queryClient.invalidateQueries({ queryKey: checklistKeys.lists() });
      queryClient.removeQueries({ queryKey: checklistKeys.detail(checklistId) });
      toast.success(
        'The unpublished draft checklist has been removed.',
        'Draft Checklist Deleted'
      );
    },
    onError: (error) => {
      toast.error(
        extractChecklistApiError(error, 'Could not delete draft checklist.'),
        'Delete Failed'
      );
    },
  });
}

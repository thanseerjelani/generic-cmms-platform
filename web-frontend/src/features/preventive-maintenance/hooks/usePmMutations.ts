import { useMutation, useQueryClient } from '@tanstack/react-query';

import { pmApi } from '../api/pm.api';
import { pmKeys } from '../api/pm.keys';
import type {
  AssignmentBatchCreateRequest,
  AssignmentBatchUpdateRequest,
} from '../types/pm.types';

function invalidatePmAll(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: pmKeys.batches() }),
    queryClient.invalidateQueries({ queryKey: pmKeys.calendar() }),
    queryClient.invalidateQueries({ queryKey: [...pmKeys.all, 'today-summary'] }),
  ]);
}

export function useCreateAssignmentBatchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: AssignmentBatchCreateRequest) =>
      pmApi.createAssignmentBatch(payload),
    onSuccess: () => invalidatePmAll(queryClient),
  });
}

export function useUpdateAssignmentBatchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ batchId, payload }: { batchId: string; payload: AssignmentBatchUpdateRequest }) =>
      pmApi.updateAssignmentBatch(batchId, payload),
    onSuccess: () => invalidatePmAll(queryClient),
  });
}

export function useValidateAssignmentBatchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (batchId: string) => pmApi.validateAssignmentBatch(batchId),
    onSuccess: (_res, batchId) => {
      void queryClient.invalidateQueries({ queryKey: pmKeys.batchDetail(batchId) });
      void queryClient.invalidateQueries({ queryKey: pmKeys.batches() });
    },
  });
}

export function useActivateAssignmentBatchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      batchId,
      allowPartialActivation = false,
    }: {
      batchId: string;
      allowPartialActivation?: boolean;
    }) => pmApi.activateAssignmentBatch(batchId, allowPartialActivation),
    onSuccess: () => invalidatePmAll(queryClient),
  });
}

export function usePauseAssignmentBatchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (batchId: string) => pmApi.pauseAssignmentBatch(batchId),
    onSuccess: () => invalidatePmAll(queryClient),
  });
}

export function useResumeAssignmentBatchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (batchId: string) => pmApi.resumeAssignmentBatch(batchId),
    onSuccess: () => invalidatePmAll(queryClient),
  });
}

export function useArchiveAssignmentBatchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (batchId: string) => pmApi.archiveAssignmentBatch(batchId),
    onSuccess: () => invalidatePmAll(queryClient),
  });
}

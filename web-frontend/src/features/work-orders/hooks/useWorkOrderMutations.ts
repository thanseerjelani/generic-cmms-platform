import { useMutation, useQueryClient } from '@tanstack/react-query';

import { workOrdersApi } from '../api/workOrders.api';
import { workOrdersKeys } from '../api/workOrders.keys';
import type {
  BatchSaveCheckpointResponsesRequest,
  UploadCheckpointEvidenceInput,
} from '../types/execution.types';

export type WorkOrderActionType =
  | 'approve'
  | 'start'
  | 'hold'
  | 'resume'
  | 'complete'
  | 'verify'
  | 'close'
  | 'cancel';

export interface ExecuteWorkOrderActionInput {
  workOrderId: string;
  action: WorkOrderActionType;
  reasonOrNotes?: string;
}

export function useWorkOrderActionMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ workOrderId, action, reasonOrNotes }: ExecuteWorkOrderActionInput) => {
      switch (action) {
        case 'approve':
          return workOrdersApi.approve(workOrderId, reasonOrNotes);
        case 'start':
          return workOrdersApi.start(workOrderId, reasonOrNotes);
        case 'hold':
          return workOrdersApi.hold(workOrderId, reasonOrNotes ?? '');
        case 'resume':
          return workOrdersApi.resume(workOrderId, reasonOrNotes);
        case 'complete':
          return workOrdersApi.complete(workOrderId, reasonOrNotes);
        case 'verify':
          return workOrdersApi.verify(workOrderId, reasonOrNotes);
        case 'close':
          return workOrdersApi.close(workOrderId, reasonOrNotes);
        case 'cancel':
          return workOrdersApi.cancel(workOrderId, reasonOrNotes ?? '');
      }
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: workOrdersKeys.lists() });
      queryClient.setQueryData(workOrdersKeys.detail(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: workOrdersKeys.execution(updated.id) });
    },
  });
}

export function useSaveExecutionResponsesMutation(workOrderId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: BatchSaveCheckpointResponsesRequest) =>
      workOrdersApi.saveExecutionResponses(workOrderId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workOrdersKeys.execution(workOrderId) });
    },
  });
}

export function useUploadExecutionEvidenceMutation(workOrderId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<UploadCheckpointEvidenceInput, 'workOrderId'>) =>
      workOrdersApi.uploadExecutionEvidence({ ...input, workOrderId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workOrdersKeys.execution(workOrderId) });
    },
  });
}

export function useDeleteExecutionEvidenceMutation(workOrderId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (evidenceId: string) =>
      workOrdersApi.deleteExecutionEvidence(workOrderId, evidenceId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workOrdersKeys.execution(workOrderId) });
    },
  });
}

export function useSubmitExecutionMutation(workOrderId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (notes?: string) => workOrdersApi.submitExecution(workOrderId, notes),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: workOrdersKeys.lists() });
      queryClient.setQueryData(workOrdersKeys.detail(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: workOrdersKeys.execution(updated.id) });
    },
  });
}

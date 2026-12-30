import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { workOrdersApi } from '../api/workOrders.api';
import { workOrdersKeys } from '../api/workOrders.keys';
import type {
  BatchSaveCheckpointResponsesRequest,
  UploadCheckpointEvidenceInput,
  WorkOrderSubmissionListParams,
} from '../types/execution.types';
import type { WorkOrderListParams } from '../types/workOrder.types';

export function useWorkOrdersListQuery(params: WorkOrderListParams, enabled = true) {
  return useQuery({
    queryKey: workOrdersKeys.list(params),
    queryFn: ({ signal }) => workOrdersApi.list(params, signal),
    enabled,
  });
}

export function useWorkOrderExecutionQuery(workOrderId?: string, enabled = true) {
  return useQuery({
    queryKey: workOrdersKeys.execution(workOrderId ?? ''),
    queryFn: ({ signal }) => workOrdersApi.getExecution(workOrderId!, signal),
    enabled: Boolean(workOrderId) && enabled,
  });
}

export function useWorkOrderSubmissionsQuery(
  params: WorkOrderSubmissionListParams,
  enabled = true
) {
  return useQuery({
    queryKey: workOrdersKeys.submissionList(params),
    queryFn: ({ signal }) => workOrdersApi.listSubmissions(params, signal),
    enabled,
    staleTime: 60 * 1_000,
    placeholderData: keepPreviousData,
  });
}

export interface WorkOrderActionVariables {
  workOrderId: string;
  action: 'start' | 'resume' | 'hold' | 'complete';
  reasonOrNotes?: string;
}

export function useWorkOrderActionMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ workOrderId, action, reasonOrNotes }: WorkOrderActionVariables) => {
      switch (action) {
        case 'start':
          return workOrdersApi.start(workOrderId, reasonOrNotes);
        case 'resume':
          return workOrdersApi.resume(workOrderId, reasonOrNotes);
        case 'hold':
          return workOrdersApi.hold(workOrderId, reasonOrNotes || 'Put on hold by technician');
        case 'complete':
          return workOrdersApi.complete(workOrderId, reasonOrNotes);
      }
    },
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: workOrdersKeys.all });
      void queryClient.invalidateQueries({ queryKey: workOrdersKeys.execution(vars.workOrderId) });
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
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workOrdersKeys.all });
      void queryClient.invalidateQueries({ queryKey: workOrdersKeys.execution(workOrderId) });
    },
  });
}

import { useQuery } from '@tanstack/react-query';

import { workOrdersApi } from '../api/workOrders.api';
import { workOrdersKeys } from '../api/workOrders.keys';
import type { WorkOrderSubmissionListParams } from '../types/execution.types';
import type { WorkOrderListParams } from '../types/workOrder.types';

export function useWorkOrdersListQuery(params: WorkOrderListParams, enabled = true) {
  return useQuery({
    queryKey: workOrdersKeys.list(params),
    queryFn: ({ signal }) => workOrdersApi.list(params, signal),
    enabled,
    staleTime: 15_000,
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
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
    staleTime: 30_000,
  });
}

export function useWorkOrderDetailQuery(workOrderId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: workOrdersKeys.detail(workOrderId ?? ''),
    queryFn: ({ signal }) => workOrdersApi.getById(workOrderId!, signal),
    enabled: Boolean(workOrderId) && enabled,
    staleTime: 15_000,
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
  });
}

export function useWorkOrderExecutionQuery(workOrderId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: workOrdersKeys.execution(workOrderId ?? ''),
    queryFn: ({ signal }) => workOrdersApi.getExecution(workOrderId!, signal),
    enabled: Boolean(workOrderId) && enabled,
    staleTime: 15_000,
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
  });
}

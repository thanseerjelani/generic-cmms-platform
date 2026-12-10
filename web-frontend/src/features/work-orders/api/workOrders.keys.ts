import type { WorkOrderSubmissionListParams } from '../types/execution.types';
import type { WorkOrderListParams } from '../types/workOrder.types';

export const workOrdersKeys = {
  all: ['workOrders'] as const,
  lists: () => [...workOrdersKeys.all, 'list'] as const,
  list: (params: WorkOrderListParams) => [...workOrdersKeys.lists(), params] as const,
  submissions: () => [...workOrdersKeys.all, 'submissions'] as const,
  submissionList: (params: WorkOrderSubmissionListParams) =>
    [...workOrdersKeys.submissions(), params] as const,
  details: () => [...workOrdersKeys.all, 'detail'] as const,
  detail: (id: string) => [...workOrdersKeys.details(), id] as const,
  executions: () => [...workOrdersKeys.all, 'execution'] as const,
  execution: (id: string) => [...workOrdersKeys.executions(), id] as const,
};

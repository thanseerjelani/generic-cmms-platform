import type { WorkOrderSubmissionListParams } from '../types/execution.types';
import type { WorkOrderListParams } from '../types/workOrder.types';

export const workOrdersKeys = {
  all: ['work-orders'] as const,
  lists: () => [...workOrdersKeys.all, 'list'] as const,
  list: (params: WorkOrderListParams) => [...workOrdersKeys.lists(), params] as const,
  executions: () => [...workOrdersKeys.all, 'execution'] as const,
  execution: (id: string) => [...workOrdersKeys.executions(), id] as const,
  submissions: () => [...workOrdersKeys.all, 'submissions'] as const,
  submissionList: (params: WorkOrderSubmissionListParams) =>
    [...workOrdersKeys.submissions(), params] as const,
};

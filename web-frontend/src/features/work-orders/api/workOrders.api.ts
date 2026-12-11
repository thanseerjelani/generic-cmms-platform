import { apiClient } from '@/lib/axios/client';

import type {
  BatchSaveCheckpointResponsesRequest,
  BatchSaveCheckpointResponsesResponse,
  PaginatedWorkOrderSubmissionResponse,
  UploadCheckpointEvidenceInput,
  WorkOrderCheckpointEvidence,
  WorkOrderExecutionCompleteness,
  WorkOrderExecutionDetail,
  WorkOrderSubmissionListParams,
} from '../types/execution.types';
import type {
  PaginatedWorkOrderListResponse,
  WorkOrderDetail,
  WorkOrderListParams,
} from '../types/workOrder.types';

export const workOrdersApi = {
  list: async (
    params: WorkOrderListParams,
    signal?: AbortSignal
  ): Promise<PaginatedWorkOrderListResponse> => {
    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.statuses) {
      for (const s of params.statuses) {
        query.append('statuses', s);
      }
    }
    if (params.priority) query.set('priority', params.priority);
    if (params.work_type) query.set('work_type', params.work_type);
    if (params.source_type) query.set('source_type', params.source_type);
    if (params.asset_id) query.set('asset_id', params.asset_id);
    if (params.location_id) query.set('location_id', params.location_id);
    if (params.assignee_user_id) query.set('assignee_user_id', params.assignee_user_id);
    if (params.assignee_team_id) query.set('assignee_team_id', params.assignee_team_id);
    if (params.assignee_type) query.set('assignee_type', params.assignee_type);
    if (params.due_from) query.set('due_from', params.due_from);
    if (params.due_to) query.set('due_to', params.due_to);
    if (params.search?.trim()) query.set('search', params.search.trim());
    if (params.sort_by) query.set('sort_by', params.sort_by);
    if (params.sort_dir) query.set('sort_dir', params.sort_dir);
    query.set('page', String(params.page ?? 1));
    query.set('page_size', String(params.page_size ?? 25));

    const res = await apiClient.get<PaginatedWorkOrderListResponse>(
      `/work-orders?${query.toString()}`,
      { signal }
    );
    return res.data;
  },

  getById: async (workOrderId: string, signal?: AbortSignal): Promise<WorkOrderDetail> => {
    const res = await apiClient.get<WorkOrderDetail>(`/work-orders/${workOrderId}`, { signal });
    return res.data;
  },

  approve: async (workOrderId: string, notes?: string): Promise<WorkOrderDetail> => {
    const res = await apiClient.post<WorkOrderDetail>(
      `/work-orders/${workOrderId}/approve`,
      notes ? { notes } : undefined
    );
    return res.data;
  },

  start: async (workOrderId: string, notes?: string): Promise<WorkOrderDetail> => {
    const res = await apiClient.post<WorkOrderDetail>(
      `/work-orders/${workOrderId}/start`,
      notes ? { notes } : undefined
    );
    return res.data;
  },

  hold: async (workOrderId: string, reason: string): Promise<WorkOrderDetail> => {
    const res = await apiClient.post<WorkOrderDetail>(`/work-orders/${workOrderId}/hold`, {
      reason,
    });
    return res.data;
  },

  resume: async (workOrderId: string, notes?: string): Promise<WorkOrderDetail> => {
    const res = await apiClient.post<WorkOrderDetail>(
      `/work-orders/${workOrderId}/resume`,
      notes ? { notes } : undefined
    );
    return res.data;
  },

  complete: async (workOrderId: string, notes?: string): Promise<WorkOrderDetail> => {
    const res = await apiClient.post<WorkOrderDetail>(
      `/work-orders/${workOrderId}/completion`,
      notes ? { notes } : undefined
    );
    return res.data;
  },

  verify: async (workOrderId: string, notes?: string): Promise<WorkOrderDetail> => {
    const res = await apiClient.post<WorkOrderDetail>(
      `/work-orders/${workOrderId}/verification`,
      notes ? { notes } : undefined
    );
    return res.data;
  },

  close: async (workOrderId: string, notes?: string): Promise<WorkOrderDetail> => {
    const res = await apiClient.post<WorkOrderDetail>(
      `/work-orders/${workOrderId}/close`,
      notes ? { notes } : undefined
    );
    return res.data;
  },

  cancel: async (workOrderId: string, reason: string): Promise<WorkOrderDetail> => {
    const res = await apiClient.post<WorkOrderDetail>(`/work-orders/${workOrderId}/cancel`, {
      reason,
    });
    return res.data;
  },

  getExecution: async (
    workOrderId: string,
    signal?: AbortSignal
  ): Promise<WorkOrderExecutionDetail> => {
    const res = await apiClient.get<WorkOrderExecutionDetail>(
      `/work-orders/${workOrderId}/execution`,
      { signal }
    );
    return res.data;
  },

  saveExecutionResponses: async (
    workOrderId: string,
    payload: BatchSaveCheckpointResponsesRequest
  ): Promise<BatchSaveCheckpointResponsesResponse> => {
    const res = await apiClient.put<BatchSaveCheckpointResponsesResponse>(
      `/work-orders/${workOrderId}/execution/responses`,
      payload
    );
    return res.data;
  },

  uploadExecutionEvidence: async (
    input: UploadCheckpointEvidenceInput
  ): Promise<WorkOrderCheckpointEvidence> => {
    const formData = new FormData();
    formData.append('checklist_template_version_id', input.checklistTemplateVersionId);
    formData.append('template_checkpoint_id', input.templateCheckpointId);
    formData.append('evidence_type', input.evidenceType);
    formData.append('file', input.file);

    const res = await apiClient.post<WorkOrderCheckpointEvidence>(
      `/work-orders/${input.workOrderId}/execution/evidence`,
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (evt) => {
          if (input.onProgress && evt.total) {
            input.onProgress(Math.round((evt.loaded * 100) / evt.total));
          }
        },
      }
    );
    return res.data;
  },

  downloadExecutionEvidence: async (
    workOrderId: string,
    evidenceId: string,
    signal?: AbortSignal
  ): Promise<Blob> => {
    const res = await apiClient.get<Blob>(
      `/work-orders/${workOrderId}/execution/evidence/${evidenceId}/download`,
      { responseType: 'blob', signal }
    );
    return res.data;
  },

  deleteExecutionEvidence: async (
    workOrderId: string,
    evidenceId: string
  ): Promise<WorkOrderExecutionCompleteness> => {
    const res = await apiClient.delete<WorkOrderExecutionCompleteness>(
      `/work-orders/${workOrderId}/execution/evidence/${evidenceId}`
    );
    return res.data;
  },

  submitExecution: async (workOrderId: string, notes?: string): Promise<WorkOrderDetail> => {
    const res = await apiClient.post<WorkOrderDetail>(
      `/work-orders/${workOrderId}/execution/submit`,
      notes ? { notes } : undefined
    );
    return res.data;
  },

  listSubmissions: async (
    params: WorkOrderSubmissionListParams,
    signal?: AbortSignal
  ): Promise<PaginatedWorkOrderSubmissionResponse> => {
    const query = new URLSearchParams();
    if (params.search) query.set('search', params.search);
    if (params.asset_id) query.set('asset_id', params.asset_id);
    if (params.submitted_by_user_id) {
      query.set('submitted_by_user_id', params.submitted_by_user_id);
    }
    if (params.assignee_team_id) query.set('assignee_team_id', params.assignee_team_id);
    if (params.assignee_type) query.set('assignee_type', params.assignee_type);
    if (params.status) query.set('status', params.status);
    if (params.checklist_template_id) {
      query.set('checklist_template_id', params.checklist_template_id);
    }
    if (params.submitted_from) query.set('submitted_from', params.submitted_from);
    if (params.submitted_to) query.set('submitted_to', params.submitted_to);
    if (params.page) query.set('page', String(params.page));
    if (params.page_size) query.set('page_size', String(params.page_size));

    const res = await apiClient.get<PaginatedWorkOrderSubmissionResponse>(
      `/work-orders/submissions?${query.toString()}`,
      { signal }
    );
    return res.data;
  },
};

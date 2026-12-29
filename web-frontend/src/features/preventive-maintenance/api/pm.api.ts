import apiClient from '@/lib/axios/client';

import type {
  AssignmentBatchCreateRequest,
  AssignmentBatchDetail,
  AssignmentBatchListResponse,
  AssignmentBatchUpdateRequest,
  AssignmentBatchValidationResponse,
  PmCalendarFilterParams,
  PmCalendarResponse,
  PmIntervalUnit,
  PmScheduleDetail,
  PmTodaySummaryResponse,
} from '../types/pm.types';

const PM_BASE = '/pm';

export const pmApi = {
  async listAssignmentBatches(
    params: { status?: string; search?: string; page?: number; page_size?: number } = {},
    signal?: AbortSignal
  ): Promise<AssignmentBatchListResponse> {
    const res = await apiClient.get<AssignmentBatchListResponse>(`${PM_BASE}/assignments`, {
      params,
      signal,
    });
    return res.data;
  },

  async getAssignmentBatch(batchId: string, signal?: AbortSignal): Promise<AssignmentBatchDetail> {
    const res = await apiClient.get<AssignmentBatchDetail>(`${PM_BASE}/assignments/${batchId}`, {
      signal,
    });
    return res.data;
  },

  async createAssignmentBatch(
    payload: AssignmentBatchCreateRequest
  ): Promise<AssignmentBatchDetail> {
    const res = await apiClient.post<AssignmentBatchDetail>(`${PM_BASE}/assignments`, payload);
    return res.data;
  },

  async updateAssignmentBatch(
    batchId: string,
    payload: AssignmentBatchUpdateRequest
  ): Promise<AssignmentBatchDetail> {
    const res = await apiClient.patch<AssignmentBatchDetail>(
      `${PM_BASE}/assignments/${batchId}`,
      payload
    );
    return res.data;
  },

  async validateAssignmentBatch(batchId: string): Promise<AssignmentBatchValidationResponse> {
    const res = await apiClient.post<AssignmentBatchValidationResponse>(
      `${PM_BASE}/assignments/${batchId}/validate`
    );
    return res.data;
  },

  async activateAssignmentBatch(
    batchId: string,
    allowPartialActivation = false
  ): Promise<AssignmentBatchDetail> {
    const res = await apiClient.post<AssignmentBatchDetail>(
      `${PM_BASE}/assignments/${batchId}/activate`,
      { allow_partial_activation: allowPartialActivation }
    );
    return res.data;
  },

  async pauseAssignmentBatch(batchId: string): Promise<AssignmentBatchDetail> {
    const res = await apiClient.post<AssignmentBatchDetail>(
      `${PM_BASE}/assignments/${batchId}/pause`
    );
    return res.data;
  },

  async resumeAssignmentBatch(batchId: string): Promise<AssignmentBatchDetail> {
    const res = await apiClient.post<AssignmentBatchDetail>(
      `${PM_BASE}/assignments/${batchId}/resume`
    );
    return res.data;
  },

  async archiveAssignmentBatch(batchId: string): Promise<AssignmentBatchDetail> {
    const res = await apiClient.post<AssignmentBatchDetail>(
      `${PM_BASE}/assignments/${batchId}/archive`
    );
    return res.data;
  },

  async pauseSchedule(scheduleId: string): Promise<PmScheduleDetail> {
    const res = await apiClient.post<PmScheduleDetail>(`${PM_BASE}/schedules/${scheduleId}/pause`);
    return res.data;
  },

  async resumeSchedule(scheduleId: string): Promise<PmScheduleDetail> {
    const res = await apiClient.post<PmScheduleDetail>(`${PM_BASE}/schedules/${scheduleId}/resume`);
    return res.data;
  },

  async getCalendar(
    params: PmCalendarFilterParams,
    signal?: AbortSignal
  ): Promise<PmCalendarResponse> {
    const res = await apiClient.get<PmCalendarResponse>(`${PM_BASE}/calendar`, {
      params,
      signal,
    });
    return res.data;
  },

  async exportCalendarCsv(params: Omit<PmCalendarFilterParams, 'page' | 'page_size'>): Promise<Blob> {
    const res = await apiClient.get<Blob>(`${PM_BASE}/calendar/export`, {
      params,
      responseType: 'blob',
    });
    return res.data;
  },

  async getTodaySummary(
    params: {
      asset_id?: string;
      checklist_template_id?: string;
      interval_unit?: PmIntervalUnit;
      assignee_user_id?: string;
      from_at?: string;
      to_at?: string;
    } = {},
    signal?: AbortSignal
  ): Promise<PmTodaySummaryResponse> {
    const res = await apiClient.get<PmTodaySummaryResponse>(
      `${PM_BASE}/assignments/today-summary`,
      { params, signal }
    );
    return res.data;
  },
};

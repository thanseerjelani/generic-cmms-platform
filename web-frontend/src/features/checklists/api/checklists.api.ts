/**
 * Checklists API Service — flat Checklist -> Version -> Checkpoints endpoints.
 * Uses the centralized Axios client (`apiClient`) exclusively.
 */
import apiClient from '@/lib/axios/client';

import type {
  ChecklistCreateRequest,
  ChecklistDetail,
  ChecklistDraftUpdateRequest,
  ChecklistExportParams,
  ChecklistListParams,
  ChecklistListResponse,
  ChecklistVersionDetail,
  ChecklistVersionPreview,
  CheckpointAddRequest,
  CheckpointReorderRequest,
  CheckpointUpdateRequest,
  CreateDraftFromPublishedRequest,
  PublishVersionRequest,
  RetireRequest,
} from '@/features/checklists/types/checklist.types';

const TEMPLATES_BASE = '/checklist-templates';
const VERSIONS_BASE = '/checklist-template-versions';

export const checklistsApi = {
  async listChecklists(
    params: ChecklistListParams = {},
    signal?: AbortSignal
  ): Promise<ChecklistListResponse> {
    const response = await apiClient.get<ChecklistListResponse>(TEMPLATES_BASE, {
      params,
      signal,
    });
    return response.data;
  },

  async exportChecklistsCsv(params: ChecklistExportParams = {}): Promise<Blob> {
    const response = await apiClient.get<Blob>(`${TEMPLATES_BASE}/export`, {
      params,
      responseType: 'blob',
    });
    return response.data;
  },

  async getChecklistDetail(checklistId: string, signal?: AbortSignal): Promise<ChecklistDetail> {
    const response = await apiClient.get<ChecklistDetail>(`${TEMPLATES_BASE}/${checklistId}`, {
      signal,
    });
    return response.data;
  },

  async createChecklist(payload: ChecklistCreateRequest): Promise<ChecklistDetail> {
    const response = await apiClient.post<ChecklistDetail>(TEMPLATES_BASE, payload);
    return response.data;
  },

  async deleteDraftChecklist(checklistId: string): Promise<void> {
    await apiClient.delete(`${TEMPLATES_BASE}/${checklistId}`);
  },

  async retireChecklist(
    checklistId: string,
    payload?: RetireRequest
  ): Promise<ChecklistDetail> {
    const response = await apiClient.post<ChecklistDetail>(
      `${TEMPLATES_BASE}/${checklistId}/retire`,
      payload ?? {}
    );
    return response.data;
  },

  async restoreChecklist(checklistId: string): Promise<ChecklistDetail> {
    const response = await apiClient.post<ChecklistDetail>(
      `${TEMPLATES_BASE}/${checklistId}/restore`
    );
    return response.data;
  },

  async createDraftFromPublished(
    checklistId: string,
    payload?: CreateDraftFromPublishedRequest
  ): Promise<ChecklistVersionDetail> {
    const response = await apiClient.post<ChecklistVersionDetail>(
      `${TEMPLATES_BASE}/${checklistId}/draft-versions`,
      payload ?? {}
    );
    return response.data;
  },

  async getVersionDetail(
    versionId: string,
    signal?: AbortSignal
  ): Promise<ChecklistVersionDetail> {
    const response = await apiClient.get<ChecklistVersionDetail>(
      `${VERSIONS_BASE}/${versionId}`,
      { signal }
    );
    return response.data;
  },

  async previewVersion(
    versionId: string,
    signal?: AbortSignal
  ): Promise<ChecklistVersionPreview> {
    const response = await apiClient.get<ChecklistVersionPreview>(
      `${VERSIONS_BASE}/${versionId}/preview`,
      { signal }
    );
    return response.data;
  },

  async updateDraftVersion(
    versionId: string,
    payload: ChecklistDraftUpdateRequest
  ): Promise<ChecklistVersionDetail> {
    const response = await apiClient.put<ChecklistVersionDetail>(
      `${VERSIONS_BASE}/${versionId}`,
      payload
    );
    return response.data;
  },

  async publishVersion(
    versionId: string,
    payload?: PublishVersionRequest
  ): Promise<ChecklistVersionDetail> {
    const response = await apiClient.post<ChecklistVersionDetail>(
      `${VERSIONS_BASE}/${versionId}/publish`,
      payload ?? {}
    );
    return response.data;
  },

  async addCheckpointToDraft(
    versionId: string,
    payload: CheckpointAddRequest
  ): Promise<ChecklistVersionDetail> {
    const response = await apiClient.post<ChecklistVersionDetail>(
      `${VERSIONS_BASE}/${versionId}/checkpoints`,
      payload
    );
    return response.data;
  },

  async updateCheckpointInDraft(
    versionId: string,
    checkpointId: string,
    payload: CheckpointUpdateRequest
  ): Promise<ChecklistVersionDetail> {
    const response = await apiClient.put<ChecklistVersionDetail>(
      `${VERSIONS_BASE}/${versionId}/checkpoints/${checkpointId}`,
      payload
    );
    return response.data;
  },

  async removeCheckpointFromDraft(
    versionId: string,
    checkpointId: string
  ): Promise<ChecklistVersionDetail> {
    const response = await apiClient.delete<ChecklistVersionDetail>(
      `${VERSIONS_BASE}/${versionId}/checkpoints/${checkpointId}`
    );
    return response.data;
  },

  async reorderCheckpointsInDraft(
    versionId: string,
    payload: CheckpointReorderRequest
  ): Promise<ChecklistVersionDetail> {
    const response = await apiClient.put<ChecklistVersionDetail>(
      `${VERSIONS_BASE}/${versionId}/checkpoints/reorder`,
      payload
    );
    return response.data;
  },
};

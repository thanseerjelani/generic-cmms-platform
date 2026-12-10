/**
 * Authoritative Location Domain API Service.
 * Consumes centralized Axios client with automatic Bearer token injection.
 * Supports AbortSignal for query cancellation in TanStack Query.
 */

import { apiClient } from '@/lib/axios/client';
import { isUuid } from '@/lib/utils';
import type {
  LocationArchiveRequest,
  LocationAttachment,
  LocationCreateRequest,
  LocationDeactivateRequest,
  LocationDetail,
  LocationListParams,
  LocationListResponse,
  LocationMoveRequest,
  LocationReactivateRequest,
  LocationSummaryReportOut,
  LocationTeamAssignRequest,
  LocationTreeNode,
  LocationTreeParams,
  LocationType,
  LocationUpdateRequest,
  ImportDryRunResponse,
  ImportCommitResponse,
  SubtreeDryRunOut,
  SubtreeExecuteRequest,
  SubtreeExecuteOut,
  TransitionMatrixOut,
  TransitionMatrixUpdateRequest,
} from '@/features/locations/types/location.types';

export const locationsApi = {
  /**
   * Search and filter locations with pagination.
   * GET /api/v1/locations
   */
  listLocations: async (
    params?: LocationListParams,
    signal?: AbortSignal,
  ): Promise<LocationListResponse> => {
    const res = await apiClient.get<LocationListResponse>('/locations', {
      params,
      signal,
    });
    return res.data;
  },

  /**
   * Fetch recursive hierarchical tree of locations up to max depth.
   * GET /api/v1/locations/tree
   */
  getLocationTree: async (
    params?: LocationTreeParams,
    signal?: AbortSignal,
  ): Promise<LocationTreeNode[]> => {
    const res = await apiClient.get<LocationTreeNode[]>('/locations/tree', {
      params,
      signal,
    });
    return res.data;
  },

  /**
   * List location types ordered by sort_order.
   * GET /api/v1/location-types
   */
  listLocationTypes: async (
    params?: { include_inactive?: boolean },
    signal?: AbortSignal,
  ): Promise<LocationType[]> => {
    const res = await apiClient.get<LocationType[]>('/location-types', {
      params,
      signal,
    });
    return res.data;
  },

  /**
   * Get single location detailed record by ID or location_code.
   * GET /api/v1/locations/:locationId
   */
  getLocationDetail: async (
    locationIdOrCode: string,
    signal?: AbortSignal,
  ): Promise<LocationDetail> => {
    let targetId = locationIdOrCode;
    if (!isUuid(locationIdOrCode)) {
      const decoded = decodeURIComponent(locationIdOrCode);
      const list = await locationsApi.listLocations(
        { search: decoded, page_size: 50 },
        signal,
      );
      const matched = list.items.find(
        (item) =>
          item.location_code.toLowerCase() === decoded.toLowerCase() ||
          item.id === decoded,
      );
      if (!matched) {
        throw new Error(`Location "${decoded}" not found`);
      }
      targetId = matched.id;
    }
    const res = await apiClient.get<LocationDetail>(`/locations/${targetId}`, {
      signal,
    });
    return res.data;
  },

  /**
   * Create a new root or child location.
   * POST /api/v1/locations
   */
  createLocation: async (
    payload: LocationCreateRequest,
  ): Promise<LocationDetail> => {
    const res = await apiClient.post<LocationDetail>('/locations', payload);
    return res.data;
  },

  /**
   * Move (reparent) a location with optimistic concurrency check.
   * PATCH /api/v1/locations/:locationId/parent
   */
  moveLocation: async (
    locationId: string,
    payload: LocationMoveRequest,
  ): Promise<LocationDetail> => {
    const res = await apiClient.patch<LocationDetail>(
      `/locations/${locationId}/parent`,
      payload,
    );
    return res.data;
  },

  /**
   * Update location metadata with optimistic concurrency check.
   * PATCH /api/v1/locations/:locationId
   */
  updateLocation: async (
    locationId: string,
    payload: LocationUpdateRequest,
  ): Promise<LocationDetail> => {
    const res = await apiClient.patch<LocationDetail>(
      `/locations/${locationId}`,
      payload,
    );
    return res.data;
  },

  /**
   * Assign or update a team responsibility (PRIMARY or SUPPORTING).
   * POST /api/v1/locations/:locationId/teams
   */
  assignLocationTeam: async (
    locationId: string,
    payload: LocationTeamAssignRequest,
  ): Promise<LocationDetail> => {
    const res = await apiClient.post<LocationDetail>(
      `/locations/${locationId}/teams`,
      payload,
    );
    return res.data;
  },

  /**
   * Remove team assignment from location.
   * DELETE /api/v1/locations/:locationId/teams/:teamId
   */
  removeLocationTeam: async (
    locationId: string,
    teamId: string,
  ): Promise<LocationDetail> => {
    const res = await apiClient.delete<LocationDetail>(
      `/locations/${locationId}/teams/${teamId}`,
    );
    return res.data;
  },

  /**
   * List document attachment metadata for a location.
   * GET /api/v1/locations/:locationId/documents
   */
  listLocationDocuments: async (
    locationId: string,
    signal?: AbortSignal,
  ): Promise<LocationAttachment[]> => {
    const res = await apiClient.get<LocationAttachment[]>(
      `/locations/${locationId}/documents`,
      { signal },
    );
    return res.data;
  },

  /**
   * Upload and attach a document to a location.
   * POST /api/v1/locations/:locationId/documents
   */
  uploadLocationDocument: async (
    locationId: string,
    formData: FormData,
    signal?: AbortSignal,
  ): Promise<LocationAttachment> => {
    const res = await apiClient.post<LocationAttachment>(
      `/locations/${locationId}/documents`,
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
        signal,
      },
    );
    return res.data;
  },

  /**
   * Stream / download binary document content as Blob.
   * GET /api/v1/locations/:locationId/documents/:attachmentId/content
   */
  downloadLocationDocument: async (
    locationId: string,
    attachmentId: string,
    signal?: AbortSignal,
  ): Promise<Blob> => {
    const res = await apiClient.get<Blob>(
      `/locations/${locationId}/documents/${attachmentId}/content`,
      {
        responseType: 'blob',
        signal,
      },
    );
    return res.data;
  },

  /**
   * Delete a location document attachment.
   * DELETE /api/v1/locations/:locationId/documents/:attachmentId
   */
  deleteLocationDocument: async (
    locationId: string,
    attachmentId: string,
  ): Promise<void> => {
    await apiClient.delete(
      `/locations/${locationId}/documents/${attachmentId}`,
    );
  },

  // ── Individual Lifecycle Operations (Phase 5E) ───────────────────────────

  /**
   * Transition an active location to inactive.
   * POST /api/v1/locations/:locationId/deactivate
   */
  deactivateLocation: async (
    locationId: string,
    payload: LocationDeactivateRequest,
  ): Promise<LocationDetail> => {
    const res = await apiClient.post<LocationDetail>(
      `/locations/${locationId}/deactivate`,
      payload,
    );
    return res.data;
  },

  /**
   * Transition an inactive location back to active.
   * POST /api/v1/locations/:locationId/reactivate
   */
  reactivateLocation: async (
    locationId: string,
    payload: LocationReactivateRequest,
  ): Promise<LocationDetail> => {
    const res = await apiClient.post<LocationDetail>(
      `/locations/${locationId}/reactivate`,
      payload,
    );
    return res.data;
  },

  /**
   * Permanently archive an inactive location.
   * POST /api/v1/locations/:locationId/archive
   */
  archiveLocation: async (
    locationId: string,
    payload: LocationArchiveRequest,
  ): Promise<LocationDetail> => {
    const res = await apiClient.post<LocationDetail>(
      `/locations/${locationId}/archive`,
      payload,
    );
    return res.data;
  },

  /**
   * Retrieve comprehensive summary metrics for a location.
   * GET /api/v1/locations/:locationId/summary
   */
  getLocationSummary: async (
    locationId: string,
    signal?: AbortSignal,
  ): Promise<LocationSummaryReportOut> => {
    const res = await apiClient.get<LocationSummaryReportOut>(
      `/locations/${locationId}/summary`,
      { signal },
    );
    return res.data;
  },

  // ── Subtree Lifecycle Operations (Phase 5E) ──────────────────────────────

  /**
   * Dry-run preview for subtree deactivation.
   * POST /api/v1/locations/:locationId/deactivate-subtree/dry-run
   */
  dryRunDeactivateSubtree: async (
    locationId: string,
    signal?: AbortSignal,
  ): Promise<SubtreeDryRunOut> => {
    const res = await apiClient.post<SubtreeDryRunOut>(
      `/locations/${locationId}/deactivate-subtree/dry-run`,
      {},
      { signal },
    );
    return res.data;
  },

  /**
   * Execute atomic subtree deactivation.
   * POST /api/v1/locations/:locationId/deactivate-subtree/execute
   */
  executeDeactivateSubtree: async (
    locationId: string,
    payload: SubtreeExecuteRequest,
  ): Promise<SubtreeExecuteOut> => {
    const res = await apiClient.post<SubtreeExecuteOut>(
      `/locations/${locationId}/deactivate-subtree/execute`,
      payload,
    );
    return res.data;
  },

  /**
   * Dry-run preview for subtree archival.
   * POST /api/v1/locations/:locationId/archive-subtree/dry-run
   */
  dryRunArchiveSubtree: async (
    locationId: string,
    signal?: AbortSignal,
  ): Promise<SubtreeDryRunOut> => {
    const res = await apiClient.post<SubtreeDryRunOut>(
      `/locations/${locationId}/archive-subtree/dry-run`,
      {},
      { signal },
    );
    return res.data;
  },

  /**
   * Execute atomic subtree archival.
   * POST /api/v1/locations/:locationId/archive-subtree/execute
   */
  executeArchiveSubtree: async (
    locationId: string,
    payload: SubtreeExecuteRequest,
  ): Promise<SubtreeExecuteOut> => {
    const res = await apiClient.post<SubtreeExecuteOut>(
      `/locations/${locationId}/archive-subtree/execute`,
      payload,
    );
    return res.data;
  },

  // ── Bulk Import & Transition Matrix (Phase 5F) ─────────────────────────────

  /**
   * Download a blank bulk import template in CSV or XLSX format.
   * GET /api/v1/locations/import/template
   */
  downloadImportTemplate: async (
    format: 'csv' | 'xlsx' = 'csv',
    signal?: AbortSignal,
  ): Promise<{ blob: Blob; filename: string }> => {
    const res = await apiClient.get<Blob>('/locations/import/template', {
      params: { format },
      responseType: 'blob',
      signal,
    });
    const headers = res?.headers ?? {};
    const disposition = (headers['content-disposition'] as string) || '';
    let filename = `locations_import_template.${format}`;
    const match = disposition.match(/filename="?([^";]+)"?/i);
    if (match && match[1]) {
      filename = match[1].trim();
    }
    return { blob: res?.data ?? new Blob(), filename };
  },

  /**
   * Stateless dry-run validation of uploaded location import file.
   * POST /api/v1/locations/import/validate
   */
  validateLocationImport: async (
    file: File,
    signal?: AbortSignal,
  ): Promise<ImportDryRunResponse> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiClient.post<ImportDryRunResponse>(
      '/locations/import/validate',
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        signal,
      },
    );
    return res.data;
  },

  /**
   * Atomic commit of validated bulk location import using single-use validation token.
   * POST /api/v1/locations/import/commit
   */
  commitLocationImport: async (
    file: File,
    validationToken: string,
    signal?: AbortSignal,
  ): Promise<ImportCommitResponse> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('validation_token', validationToken);
    const res = await apiClient.post<ImportCommitResponse>(
      '/locations/import/commit',
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        signal,
      },
    );
    return res.data;
  },

  /**
   * Replace permitted parent-child location type transitions.
   * PUT /api/v1/location-types/transitions
   */
  updateTransitionMatrix: async (
    payload: TransitionMatrixUpdateRequest,
  ): Promise<TransitionMatrixOut> => {
    const res = await apiClient.put<TransitionMatrixOut>(
      '/location-types/transitions',
      payload,
    );
    return res.data;
  },
};



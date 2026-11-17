/**
 * Authoritative Location Domain API Service.
 * Consumes centralized Axios client with automatic Bearer token injection.
 * Supports AbortSignal for query cancellation in TanStack Query.
 */

import { apiClient } from '@/lib/axios/client';
import type {
  LocationAttachment,
  LocationCreateRequest,
  LocationDetail,
  LocationListParams,
  LocationListResponse,
  LocationMoveRequest,
  LocationTeamAssignRequest,
  LocationTreeNode,
  LocationTreeParams,
  LocationType,
  LocationUpdateRequest,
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
   * Get single location detailed record by ID.
   * GET /api/v1/locations/:locationId
   */
  getLocationDetail: async (
    locationId: string,
    signal?: AbortSignal,
  ): Promise<LocationDetail> => {
    const res = await apiClient.get<LocationDetail>(`/locations/${locationId}`, {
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
};



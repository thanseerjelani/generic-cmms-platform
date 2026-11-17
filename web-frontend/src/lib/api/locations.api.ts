/**
 * Authoritative Location Domain API Service.
 * Consumes centralized Axios client with automatic Bearer token injection.
 * Supports AbortSignal for query cancellation in TanStack Query.
 */

import { apiClient } from '@/lib/axios/client';
import type {
  LocationListParams,
  LocationListResponse,
  LocationTreeNode,
  LocationTreeParams,
  LocationType,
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
};


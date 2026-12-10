/**
 * Hierarchical TanStack Query Key Factory for Locations feature.
 * Ensures stable query key construction, deduplication, and surgical cache invalidation.
 */

import type {
  LocationListParams,
  LocationTreeParams,
} from '@/features/locations/types/location.types';

export const locationKeys = {
  all: ['locations'] as const,

  // Lists
  lists: () => [...locationKeys.all, 'list'] as const,
  list: (params?: LocationListParams) =>
    [...locationKeys.lists(), params ?? {}] as const,

  // Hierarchy Tree
  trees: () => [...locationKeys.all, 'tree'] as const,
  tree: (params?: LocationTreeParams) =>
    [...locationKeys.trees(), params ?? {}] as const,

  // Single entity details
  details: () => [...locationKeys.all, 'detail'] as const,
  detail: (id: string) => [...locationKeys.details(), id] as const,
  teams: (id: string) => [...locationKeys.detail(id), 'teams'] as const,
  documents: (id: string) => [...locationKeys.detail(id), 'documents'] as const,
  summary: (id: string) => [...locationKeys.detail(id), 'summary'] as const,
  subtreeDryRun: (id: string, operation: string) =>
    [...locationKeys.detail(id), 'subtree-dry-run', operation] as const,

  // Location Types
  types: ['location-types'] as const,
  typeList: (params?: { include_inactive?: boolean }) =>
    [...locationKeys.types, params ?? {}] as const,

  // Isometric & 3D Shopfloor Assets Scopes
  isometricAssetsScope: (focusLocationId: string | null) =>
    [...locationKeys.all, 'isometric-assets-scope', focusLocationId ?? 'all'] as const,
  floor3dAssets: (focusLocationId: string | null) =>
    [...locationKeys.all, 'floor-3d-assets', focusLocationId ?? 'all'] as const,
};


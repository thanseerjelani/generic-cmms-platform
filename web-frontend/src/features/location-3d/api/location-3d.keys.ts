/**
 * Centralized TanStack Query key factory for the 3D Location Floor module.
 */

export const location3dKeys = {
  all: ['location-3d'] as const,
  floorAssets: (focusLocationId: string | null) =>
    [...location3dKeys.all, 'assets', focusLocationId ?? 'all'] as const,
};

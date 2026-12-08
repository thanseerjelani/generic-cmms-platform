/**
 * Centralized TanStack Query key factory for the Isometric Location Floor module.
 */

export const isometricKeys = {
  all: ['location-isometric'] as const,
  assetsScope: (focusLocationId: string | null) =>
    [...isometricKeys.all, 'assets', focusLocationId ?? 'all'] as const,
};

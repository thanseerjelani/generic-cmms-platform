/**
 * Query Key Factory for User Location Scope Administration.
 * Provides hierarchical, stable query keys for TanStack Query caching and invalidation.
 */

export const userScopeKeys = {
  all: ['users', 'location-scopes'] as const,
  user: (userId: string) => [...userScopeKeys.all, userId] as const,
};

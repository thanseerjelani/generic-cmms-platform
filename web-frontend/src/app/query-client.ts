/**
 * TanStack Query client configuration.
 *
 * Global defaults:
 * - staleTime: 60 s — data is considered fresh for 1 minute after fetch.
 * - retry: 1 — retry failed requests once before surfacing the error.
 * - refetchOnWindowFocus: false — avoids unexpected re-fetches during active work.
 *
 * Feature modules may override these per-query using individual QueryOptions.
 * Do not create additional QueryClient instances; import this singleton.
 */
import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1_000, // 60 seconds
      retry: 1,
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: 0,
    },
  },
});

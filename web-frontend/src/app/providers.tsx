/**
 * Application-wide React provider composition.
 *
 * Providers are ordered from outermost (least specific) to innermost:
 * 1. ErrorBoundary — catches any render error anywhere in the tree.
 * 2. QueryClientProvider — TanStack Query context.
 * 3. ReactQueryDevtools — visible only in local development builds.
 *
 * Router context is set up in router.tsx and wrapped here in Milestone 2.
 * Auth context and theme context will be added in their respective milestones.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { GlobalErrorBoundary } from '@/error-boundaries/GlobalErrorBoundary';
import { queryClient } from './query-client';

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <GlobalErrorBoundary>
      <QueryClientProvider client={queryClient}>
        {children}
        {import.meta.env.DEV && <ReactQueryDevtools initialIsOpen={false} />}
      </QueryClientProvider>
    </GlobalErrorBoundary>
  );
}

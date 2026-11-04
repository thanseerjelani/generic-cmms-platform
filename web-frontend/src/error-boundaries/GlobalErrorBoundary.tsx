import type { ReactNode } from 'react';
import { AlertOctagon, LogIn, RefreshCw, RotateCcw } from 'lucide-react';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';

import { Button } from '@/components/ui/Button';

function GlobalErrorFallback({ error, resetErrorBoundary }: FallbackProps) {
  const isDev = import.meta.env.DEV;

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-lg rounded-xl border border-destructive/30 bg-card p-8 shadow-md space-y-6">
        <div className="flex items-center gap-3.5 text-destructive">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-destructive/10">
            <AlertOctagon className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-foreground">
              Critical System Error
            </h1>
            <p className="font-mono text-xs text-muted-foreground uppercase tracking-wider">
              Application Invariant Protection
            </p>
          </div>
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed">
          The client interface encountered an unhandled execution exception. The platform
          session has been halted to prevent invariant drift or inconsistent local state.
        </p>

        {isDev && error?.message && (
          <div className="rounded-md border border-border bg-muted/60 p-3 font-mono text-xs text-foreground break-all max-h-36 overflow-y-auto">
            {error.message}
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-2">
          <Button
            variant="primary"
            size="sm"
            onClick={resetErrorBoundary}
            leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
          >
            Try Again
          </Button>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => window.location.reload()}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            Reload Application
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              window.location.href = '/login';
            }}
            leftIcon={<LogIn className="h-3.5 w-3.5" />}
          >
            Sign In
          </Button>
        </div>
      </div>
    </div>
  );
}

export function GlobalErrorBoundary({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary
      FallbackComponent={GlobalErrorFallback}
      onError={(error, info) => {
        if (import.meta.env.DEV) {
          console.error('[GlobalErrorBoundary]', error, info);
        }
      }}
    >
      {children}
    </ErrorBoundary>
  );
}

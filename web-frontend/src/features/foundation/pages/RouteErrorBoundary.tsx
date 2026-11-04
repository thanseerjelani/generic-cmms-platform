import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';

import { Button } from '@/components/ui/Button';

export function RouteErrorBoundary() {
  const error = useRouteError();

  let errorMessage = 'An unexpected application error occurred.';
  let errorStatus: number | undefined;

  if (isRouteErrorResponse(error)) {
    errorMessage = error.data?.message || error.statusText;
    errorStatus = error.status;
  } else if (error instanceof Error) {
    errorMessage = error.message;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-lg rounded-xl border border-destructive/30 bg-card p-8 shadow-sm space-y-6">
        <div className="flex items-center gap-3 text-destructive">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-destructive/10">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-foreground">
              {errorStatus ? `Error ${errorStatus}` : 'Application Exception'}
            </h1>
            <p className="font-mono text-xs text-muted-foreground uppercase tracking-wider">
              System Invariant Protection
            </p>
          </div>
        </div>

        <div className="rounded-md border border-border bg-muted/50 p-4 font-mono text-xs text-foreground break-all">
          {errorMessage}
        </div>

        <div className="flex items-center gap-3 pt-2">
          <Button
            variant="primary"
            size="md"
            onClick={() => window.location.reload()}
            leftIcon={<RotateCcw className="h-4 w-4" />}
          >
            Reload Workspace
          </Button>
          <Button
            variant="secondary"
            size="md"
            onClick={() => {
              window.location.href = '/';
            }}
            leftIcon={<Home className="h-4 w-4" />}
          >
            Return to Dashboard
          </Button>
        </div>
      </div>
    </div>
  );
}

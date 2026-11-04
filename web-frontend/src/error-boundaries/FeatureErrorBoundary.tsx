import type { ReactNode } from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { Link, useLocation } from 'react-router-dom';

import { Button } from '@/components/ui/Button';

interface FeatureErrorFallbackProps extends FallbackProps {
  featureName?: string;
}

function FeatureFallback({
  error,
  resetErrorBoundary,
  featureName = 'Feature Module',
}: FeatureErrorFallbackProps) {
  const isDev = import.meta.env.DEV;

  return (
    <div className="rounded-xl border border-destructive/30 bg-card p-6 sm:p-8 space-y-4 my-4 max-w-3xl">
      <div className="flex items-center gap-3 text-destructive">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-destructive/10">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div>
          <h2 className="font-display text-base font-bold text-foreground">
            {featureName} Execution Error
          </h2>
          <p className="font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
            Feature Boundary Isolated
          </p>
        </div>
      </div>

      <p className="text-xs text-muted-foreground leading-relaxed">
        A rendering or state exception occurred inside this workspace view. The global application
        shell and navigation remain operational.
      </p>

      {isDev && error?.message && (
        <div className="rounded border border-border bg-muted/50 p-2.5 font-mono text-[11px] text-foreground break-all max-h-28 overflow-y-auto">
          {error.message}
        </div>
      )}

      <div className="flex items-center gap-2.5 pt-2">
        <Button
          variant="primary"
          size="sm"
          onClick={resetErrorBoundary}
          leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
        >
          Retry View
        </Button>

        <Button variant="secondary" size="sm" asChild>
          <Link to="/">
            <Home className="mr-1.5 h-3.5 w-3.5" />
            Dashboard
          </Link>
        </Button>
      </div>
    </div>
  );
}

export function FeatureErrorBoundary({
  children,
  featureName,
}: {
  children: ReactNode;
  featureName?: string;
}) {
  const location = useLocation();

  return (
    <ErrorBoundary
      key={location.pathname}
      FallbackComponent={(props) => <FeatureFallback {...props} featureName={featureName} />}
      onError={(error, info) => {
        if (import.meta.env.DEV) {
          console.error(`[FeatureErrorBoundary:${featureName || 'Component'}]`, error, info);
        }
      }}
    >
      {children}
    </ErrorBoundary>
  );
}

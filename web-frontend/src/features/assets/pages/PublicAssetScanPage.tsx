/**
 * Public QR scan landing page at /a/:assetCode.
 * Basic identity is visible without login; maintenance actions require auth.
 */

import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ClipboardList,
  FileText,
  Lock,
  LogIn,
  MapPin,
  Wrench,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';

import { MaintOpsLogo } from '@/components/branding';
import { Button } from '@/components/ui/Button';
import { publicAssetsApi } from '@/lib/api/public-assets.api';
import { useAuthStore } from '@/store/auth.store';

function DetailRow({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-border/60 py-2.5 last:border-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd className="text-sm text-foreground sm:text-right">{value?.trim() ? value : '—'}</dd>
    </div>
  );
}

export function PublicAssetScanPage() {
  const { assetCode = '' } = useParams<{ assetCode: string }>();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['public-asset', assetCode],
    queryFn: ({ signal }) => publicAssetsApi.getByCode(assetCode, signal),
    enabled: assetCode.trim().length > 0,
    retry: false,
  });

  const loginRedirect = `/login?next=${encodeURIComponent(`/a/${assetCode}`)}`;
  const detailPath = data ? `/assets/${data.id}` : '/assets';

  return (
    <div
      className="min-h-screen bg-background text-foreground"
      data-testid="public-asset-scan-page"
    >
      <header className="mx-auto flex max-w-lg items-center justify-between px-4 py-5">
        <MaintOpsLogo variant="compact" size="sm" />
        {!isAuthenticated && (
          <Button variant="outline" size="sm" asChild>
            <Link to={loginRedirect}>
              <LogIn className="mr-1.5 h-3.5 w-3.5" />
              Sign in
            </Link>
          </Button>
        )}
      </header>

      <main className="mx-auto max-w-lg px-4 pb-16">
        {isLoading && (
          <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground shadow-card">
            Loading asset…
          </div>
        )}

        {isError && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-8 text-center">
            <AlertTriangle className="mx-auto h-8 w-8 text-destructive" />
            <h1 className="mt-3 font-display text-lg font-semibold text-foreground">
              Asset not found
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              No active asset matches code{' '}
              <span className="font-mono font-semibold text-foreground">{assetCode}</span>.
            </p>
            <p className="mt-3 text-xs text-muted-foreground">
              {(error as { response?: { data?: { message?: string } } })?.response?.data
                ?.message ?? 'Check the label or ask an administrator.'}
            </p>
          </div>
        )}

        {data && (
          <div className="space-y-4">
            <section className="rounded-xl border border-border bg-card p-5 shadow-card">
              <p className="font-mono text-xs font-semibold text-primary">{data.asset_code}</p>
              <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-foreground">
                {data.name}
              </h1>
              {data.description && (
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {data.description}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <span className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground">
                  {data.status.replaceAll('_', ' ')}
                </span>
                <span className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground">
                  {data.asset_level}
                </span>
                {data.criticality_rating && (
                  <span className="rounded-full border border-warning/30 bg-warning/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-warning">
                    {data.criticality_rating}
                  </span>
                )}
              </div>

              <dl className="mt-4">
                <DetailRow label="Category" value={data.category?.name} />
                <DetailRow
                  label="Location"
                  value={
                    data.location
                      ? `${data.location.name} (${data.location.location_code})`
                      : null
                  }
                />
                <DetailRow label="Manufacturer" value={data.manufacturer} />
                <DetailRow label="Model" value={data.model} />
                <DetailRow label="Serial" value={data.serial_number} />
              </dl>

              {data.location && (
                <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  {data.location.name}
                </p>
              )}
            </section>

            <section className="rounded-xl border border-border bg-card p-5 shadow-card">
              <div className="mb-3 flex items-center gap-2">
                <Lock className="h-4 w-4 text-primary" />
                <h2 className="font-display text-sm font-semibold text-foreground">
                  Maintenance actions
                </h2>
              </div>
              <p className="mb-4 text-xs text-muted-foreground">
                Work orders, PM, breakdowns, and documents require a MaintOps account.
              </p>

              <div className="grid gap-2 sm:grid-cols-2">
                {isAuthenticated ? (
                  <>
                    <Button variant="primary" size="sm" asChild className="justify-start">
                      <Link to={detailPath}>
                        <Wrench className="mr-2 h-3.5 w-3.5" />
                        Open asset
                      </Link>
                    </Button>
                    <Button variant="secondary" size="sm" asChild className="justify-start">
                      <Link to={detailPath}>
                        <ClipboardList className="mr-2 h-3.5 w-3.5" />
                        Work orders
                      </Link>
                    </Button>
                    <Button variant="secondary" size="sm" asChild className="justify-start">
                      <Link to={detailPath}>
                        <AlertTriangle className="mr-2 h-3.5 w-3.5" />
                        Report breakdown
                      </Link>
                    </Button>
                    <Button variant="secondary" size="sm" asChild className="justify-start">
                      <Link to={detailPath}>
                        <FileText className="mr-2 h-3.5 w-3.5" />
                        Documents
                      </Link>
                    </Button>
                  </>
                ) : (
                  <Button variant="primary" size="sm" asChild className="sm:col-span-2">
                    <Link to={loginRedirect}>
                      <LogIn className="mr-2 h-3.5 w-3.5" />
                      Sign in to continue
                    </Link>
                  </Button>
                )}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

import { Barcode, QrCode, ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/Button';

/**
 * Asset QR & Barcode placeholder view for the Assets -> Assets QR sidebar route.
 */
export function AssetQrPage() {
  return (
    <div className="space-y-6" data-testid="asset-qr-page">
      <div className="rounded-lg border border-border bg-card p-6 sm:p-8">
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-foreground">
                Assets QR &amp; Barcode Labels
              </h2>
              <p className="mt-1 text-xs text-muted-foreground max-w-xl">
                QR label generation, batch printing, and mobile field scanning will be available here.
                Manage and inspect individual assets from Assets Master in the meantime.
              </p>
            </div>
          </div>

          <Link to="/assets">
            <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
              Go to Assets Master
            </Button>
          </Link>
        </div>

        <div className="mt-6 flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
          <Barcode className="h-4 w-4 text-primary shrink-0" />
          <span>Asset QR scanning &amp; label printing is scheduled for Milestone M14.</span>
        </div>
      </div>
    </div>
  );
}

/**
 * Asset QR preview with the project MaintOps logo centered.
 * Uses high error correction so the logo does not break scanning.
 */

import { QRCodeCanvas } from 'qrcode.react';

/** Same logo asset as MaintOpsLogo (`/branding/maintops-logo-2.png`). */
export const MAINTOPS_QR_LOGO_SRC = '/branding/maintops-logo-2.png';

export interface AssetQrCodeProps {
  value: string;
  size?: number;
  className?: string;
  /** Accessible label for the canvas. */
  title?: string;
  /** Machine / asset name rendered below the QR code. */
  assetName?: string;
  /** Asset code rendered below the machine name. */
  assetCode?: string;
}

export function AssetQrCode({
  value,
  size = 240,
  className = '',
  title = 'Asset QR code',
  assetName,
  assetCode,
}: AssetQrCodeProps) {
  const logoSize = Math.max(40, Math.round(size * 0.22));

  return (
    <div
      className={`inline-flex flex-col items-center rounded-lg border border-border bg-white p-4 shadow-sm ${className}`}
    >
      <QRCodeCanvas
        value={value}
        size={size}
        level="H"
        includeMargin={false}
        bgColor="#ffffff"
        fgColor="#0f172a"
        title={title}
        imageSettings={{
          src: MAINTOPS_QR_LOGO_SRC,
          height: logoSize,
          width: logoSize,
          excavate: true,
          crossOrigin: 'anonymous',
        }}
        data-testid="asset-qr-canvas"
      />
      {(assetName || assetCode) && (
        <div className="mt-3 text-center">
          {assetName && (
            <div className="max-w-[240px] truncate text-sm font-bold text-slate-900">
              {assetName}
            </div>
          )}
          {assetCode && (
            <div className="mt-0.5 font-mono text-xs font-semibold text-slate-600">
              {assetCode}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Download the QR canvas as a PNG named `{assetCode}-qr.png`. */
export function downloadQrCanvas(canvas: HTMLCanvasElement | null, assetCode: string) {
  if (!canvas) return;
  const link = document.createElement('a');
  link.download = `${assetCode}-qr.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function getQrCanvasFromContainer(container: HTMLElement | null): HTMLCanvasElement | null {
  return container?.querySelector('canvas') ?? null;
}

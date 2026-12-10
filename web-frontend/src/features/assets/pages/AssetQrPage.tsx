/**
 * Assets QR admin page — select an asset, preview a MaintOps-branded QR label,
 * copy the public scan URL, and download a printable PNG.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, Download, ExternalLink, Info, Loader2, QrCode, Search, X } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/Button';
import { Tooltip } from '@/components/ui/Tooltip';
import {
  AssetQrCode,
  downloadQrCanvas,
  getQrCanvasFromContainer,
} from '@/features/assets/components/AssetQrCode';
import { useAssetsQuery } from '@/features/assets/hooks/useAssets';
import type { AssetListItem } from '@/features/assets/types/asset.types';
import { assetsApi } from '@/lib/api/assets.api';
import { toast } from '@/store/toast.store';

function buildPublicScanUrl(assetCode: string): string {
  return `${window.location.origin}/a/${encodeURIComponent(assetCode)}`;
}

export function AssetQrPage() {
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selected, setSelected] = useState<AssetListItem | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [bulkDownloading, setBulkDownloading] = useState(false);
  const qrWrapRef = useRef<HTMLDivElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const { data, isFetching } = useAssetsQuery({
    params: {
      search: debouncedSearch || undefined,
      page: 1,
      page_size: 12,
      is_archived: false,
      sort_by: 'name',
      sort_desc: false,
    },
    enabled: pickerOpen || debouncedSearch.length > 0,
  });

  const items = data?.items ?? [];
  const scanUrl = selected ? buildPublicScanUrl(selected.asset_code) : '';

  useEffect(() => {
    if (!pickerOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [pickerOpen]);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(t);
  }, [copied]);

  const statusTone = useMemo(() => {
    if (!selected) return '';
    switch (selected.status) {
      case 'ACTIVE':
        return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400';
      case 'UNDER_MAINTENANCE':
        return 'bg-amber-500/15 text-amber-700 dark:text-amber-400';
      case 'INACTIVE':
        return 'bg-slate-500/15 text-slate-600 dark:text-slate-300';
      case 'DECOMMISSIONED':
        return 'bg-rose-500/15 text-rose-700 dark:text-rose-400';
      default:
        return 'bg-muted text-muted-foreground';
    }
  }, [selected]);

  const handleCopy = async () => {
    if (!scanUrl) return;
    try {
      await navigator.clipboard.writeText(scanUrl);
      setCopied(true);
    } catch {
      // Fallback for older browsers / denied clipboard
      const ta = document.createElement('textarea');
      ta.value = scanUrl;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
    }
  };

  const handleDownload = async () => {
    if (!selected) return;
    setDownloading(true);
    try {
      // Prefer server PNG (MaintOps logo + asset name/code baked in) for crisp print labels.
      const blob = await assetsApi.downloadAssetQrPng(selected.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${selected.asset_code}-qr.png`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Fallback to on-screen canvas if API download fails.
      downloadQrCanvas(getQrCanvasFromContainer(qrWrapRef.current), selected.asset_code);
    } finally {
      setDownloading(false);
    }
  };

  const handleBulkDownloadZip = async () => {
    setBulkDownloading(true);
    try {
      const blob = await assetsApi.downloadBulkAssetQrZip();
      const url = URL.createObjectURL(blob);
      const today = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bulk_asset_qr_codes_${today}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('All asset QR codes downloaded as ZIP.');
    } catch {
      toast.error('Failed to download bulk asset QR ZIP.');
    } finally {
      setBulkDownloading(false);
    }
  };

  const selectAsset = (asset: AssetListItem) => {
    setSelected(asset);
    setSearchInput(`${asset.asset_code} — ${asset.name}`);
    setPickerOpen(false);
  };

  return (
    <div className="space-y-6" data-testid="asset-qr-page">
      <div className="rounded-lg border border-border bg-card p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-foreground">
                Assets QR &amp; Barcode Labels
              </h2>
              <p className="mt-1 max-w-xl text-xs text-muted-foreground">
                Generate a print-ready QR label for any asset. Scanning opens a public identity page;
                maintenance actions still require login.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {/* Left: asset picker + info */}
          <div className="space-y-4">
            <div ref={pickerRef} className="relative">
              <label className="mb-1.5 block text-xs font-medium text-foreground">
                Select asset
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    setPickerOpen(true);
                    if (selected) setSelected(null);
                  }}
                  onFocus={() => setPickerOpen(true)}
                  placeholder="Search by code or name…"
                  aria-label="Search assets for QR label"
                  data-testid="asset-qr-search"
                  className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-9 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {searchInput.length > 0 && (
                  <button
                    type="button"
                    aria-label="Clear selection"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    onClick={() => {
                      setSearchInput('');
                      setSelected(null);
                      setPickerOpen(true);
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {pickerOpen && (
                <div
                  className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border border-border bg-popover shadow-lg"
                  data-testid="asset-qr-picker"
                >
                  {isFetching && items.length === 0 ? (
                    <div className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Searching…
                    </div>
                  ) : items.length === 0 ? (
                    <div className="px-3 py-3 text-xs text-muted-foreground">
                      {debouncedSearch
                        ? 'No assets match that search.'
                        : 'Type to search assets, or browse recent results.'}
                    </div>
                  ) : (
                    <ul className="py-1">
                      {items.map((asset) => (
                        <li key={asset.id}>
                          <button
                            type="button"
                            className="flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-muted"
                            onClick={() => selectAsset(asset)}
                          >
                            <span className="font-mono text-xs text-primary">{asset.asset_code}</span>
                            <span className="truncate text-sm text-foreground">{asset.name}</span>
                            {asset.location && (
                              <span className="truncate text-[11px] text-muted-foreground">
                                {asset.location.name}
                              </span>
                            )}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <AnimatePresence mode="wait">
              {selected ? (
                <motion.div
                  key="qr-info-card"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2 }}
                  className="rounded-lg border border-border bg-muted/20 p-4"
                  data-testid="asset-qr-info-card"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs text-primary">{selected.asset_code}</p>
                      <h3 className="mt-0.5 font-display text-base font-semibold text-foreground">
                        {selected.name}
                      </h3>
                    </div>
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${statusTone}`}
                    >
                      {selected.status.replaceAll('_', ' ')}
                    </span>
                  </div>
                  <dl className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                    <div>
                      <dt className="text-muted-foreground">Category</dt>
                      <dd className="text-foreground">{selected.category?.name ?? '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Location</dt>
                      <dd className="text-foreground">{selected.location?.name ?? '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Level</dt>
                      <dd className="text-foreground">{selected.asset_level}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Criticality</dt>
                      <dd className="text-foreground">{selected.criticality_rating ?? '—'}</dd>
                    </div>
                  </dl>
                  <div className="mt-3">
                    <Link
                      to={`/assets/${encodeURIComponent(selected.asset_code)}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      Open asset detail
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="qr-instructions"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2 }}
                  className="rounded-lg border border-info/30 bg-info/5 p-4 text-xs"
                  data-testid="asset-qr-instructions"
                >
                  <div className="flex items-start gap-2.5">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden="true" />
                    <div className="space-y-2">
                      <h3 className="font-semibold text-foreground">How Asset QR Codes Work</h3>
                      <ul className="space-y-1 text-muted-foreground">
                        <li>• Select an asset from the dropdown above to generate its QR code</li>
                        <li>• Each QR code is unique to the selected asset</li>
                        <li>• When scanned, the asset detail &amp; maintenance scan page opens pre-filled</li>
                        <li>• Print and attach QR labels directly to your equipment for shop-floor access</li>
                        <li>• Technicians and operators can scan codes to inspect or report issues quickly</li>
                      </ul>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Right: QR preview + actions */}
          <div className="flex flex-col items-center justify-center rounded-lg border border-border bg-muted/10 p-6">
            {selected ? (
              <>
                <div ref={qrWrapRef}>
                  <AssetQrCode
                    value={scanUrl}
                    size={220}
                    title={`QR for ${selected.asset_code}`}
                    assetName={selected.name}
                    assetCode={selected.asset_code}
                  />
                </div>
                <div className="mt-4 flex max-w-full items-center justify-center gap-2">
                  <span
                    className="max-w-[280px] truncate font-mono text-xs text-foreground"
                    title={scanUrl}
                  >
                    {scanUrl}
                  </span>
                  <Tooltip title={copied ? 'Copied' : 'Copy URL'}>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-8 w-8 shrink-0"
                      onClick={handleCopy}
                      aria-label={copied ? 'Copied' : 'Copy URL'}
                      data-testid="asset-qr-copy-url"
                    >
                      {copied ? (
                        <Check className="h-4 w-4 text-success" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </Button>
                  </Tooltip>
                </div>
                <div className="mt-4 flex w-full items-center gap-3 rounded-lg border border-info/30 bg-info/10 px-4 py-3 text-left">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                    i
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-primary">
                      Scan this QR code to view asset information
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      Public users can see basic details. Login is required for full maintenance history.
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    isLoading={downloading}
                    leftIcon={<Download className="h-3.5 w-3.5" />}
                    onClick={handleDownload}
                    data-testid="asset-qr-download"
                  >
                    Download PNG
                  </Button>
                  <Button type="button" variant="ghost" size="sm" asChild>
                    <a href={scanUrl} target="_blank" rel="noreferrer">
                      Open scan page
                    </a>
                  </Button>
                </div>
              </>
            ) : (
              <div className="flex w-full max-w-sm flex-col items-center gap-4 py-6 text-center">
                <QrCode className="h-12 w-12 text-muted-foreground opacity-30" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">No Asset Selected</p>
                  <p className="text-xs text-muted-foreground">
                    Select an asset from the left to preview its QR code, or download all QR codes
                    below.
                  </p>
                </div>

                <div className="w-full rounded-lg border border-border bg-card p-5 text-left shadow-card">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <QrCode className="h-4 w-4 text-primary" />
                    <span>Bulk QR Download</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Download all asset QR codes as a single ZIP archive.
                  </p>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    className="mt-4 w-full"
                    isLoading={bulkDownloading}
                    leftIcon={<Download className="h-3.5 w-3.5" />}
                    onClick={handleBulkDownloadZip}
                    data-testid="asset-qr-bulk-zip-btn"
                  >
                    Download All QR Codes (ZIP)
                  </Button>
                  <ul className="mt-3 space-y-1 text-[11px] text-muted-foreground">
                    <li className="flex items-center gap-1.5">
                      <Check className="h-3 w-3 text-primary" />
                      High-resolution PNG images
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="h-3 w-3 text-primary" />
                      Includes asset name, code &amp; MaintOps branding
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="h-3 w-3 text-primary" />
                      Organized by category folders
                    </li>
                  </ul>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Film,
  Image as ImageIcon,
  Maximize2,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { cn } from '@/lib/utils';

import { workOrdersApi } from '../api/workOrders.api';
import type { WorkOrderCheckpointEvidence } from '../types/execution.types';
import {
  extractDocxParagraphs,
  formatEvidenceSize,
  getEvidenceExtensionLabel,
  getEvidencePreviewKind,
  parseXlsxSheets,
  resolveEvidenceMimeType,
  triggerEvidenceDownload,
  type EvidencePreviewKind,
  type ParsedSpreadsheetSheet,
} from '../utils/evidenceMedia';
import { formatDateTime } from '../utils/workOrderStatus';

interface CachedPreviewEntry {
  url: string;
  blob: Blob;
  mime: string;
  kind: EvidencePreviewKind;
  sheets?: ParsedSpreadsheetSheet[];
  docxParagraphs?: string[];
  textContent?: string;
}

interface EvidencePreviewModalProps {
  workOrderId: string;
  items: WorkOrderCheckpointEvidence[];
  activeEvidenceId: string | null;
  onSelectEvidence: (evidenceId: string) => void;
  onClose: () => void;
}

function TypeBadgeIcon({ kind }: { kind: EvidencePreviewKind }) {
  if (kind === 'image') return <ImageIcon className="h-4 w-4 text-info" />;
  if (kind === 'video') return <Film className="h-4 w-4 text-warning" />;
  if (kind === 'xlsx') return <FileSpreadsheet className="h-4 w-4 text-success" />;
  return <FileText className="h-4 w-4 text-primary" />;
}

export function EvidencePreviewModal({
  workOrderId,
  items,
  activeEvidenceId,
  onSelectEvidence,
  onClose,
}: EvidencePreviewModalProps) {
  const isOpen = Boolean(activeEvidenceId && items.length > 0);
  const activeIndex = useMemo(
    () => items.findIndex((item) => item.id === activeEvidenceId),
    [items, activeEvidenceId]
  );
  const activeEvidence = activeIndex >= 0 ? items[activeIndex] : null;

  const cacheRef = useRef<Map<string, CachedPreviewEntry>>(new Map());
  const [cachedVersion, setCachedVersion] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [zoomPct, setZoomPct] = useState(100);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [videoPlaybackError, setVideoPlaybackError] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  // Revoke all cached object URLs on unmount or when modal closes
  useEffect(() => {
    const cache = cacheRef.current;
    return () => {
      for (const entry of cache.values()) {
        URL.revokeObjectURL(entry.url);
      }
      cache.clear();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      for (const entry of cacheRef.current.values()) {
        URL.revokeObjectURL(entry.url);
      }
      cacheRef.current.clear();
      setErrorMsg(null);
      setZoomPct(100);
      setRotationDeg(0);
      setActiveSheetIdx(0);
      setVideoPlaybackError(false);
    }
  }, [isOpen]);

  // Reset per-item viewer controls when switching evidence
  useEffect(() => {
    setZoomPct(100);
    setRotationDeg(0);
    setActiveSheetIdx(0);
    setVideoPlaybackError(false);
    setErrorMsg(null);
  }, [activeEvidenceId]);

  // Keyboard navigation inside lightbox (ArrowLeft / ArrowRight / +/-)
  useEffect(() => {
    if (!isOpen || items.length === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && activeIndex > 0) {
        e.preventDefault();
        onSelectEvidence(items[activeIndex - 1].id);
      } else if (e.key === 'ArrowRight' && activeIndex >= 0 && activeIndex < items.length - 1) {
        e.preventDefault();
        onSelectEvidence(items[activeIndex + 1].id);
      } else if (e.key === '+' || e.key === '=') {
        setZoomPct((prev) => Math.min(300, prev + 25));
      } else if (e.key === '-') {
        setZoomPct((prev) => Math.max(50, prev - 25));
      } else if (e.key === '0') {
        setZoomPct(100);
        setRotationDeg(0);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, items, activeIndex, onSelectEvidence]);

  // Fetch active item on demand if not already cached
  useEffect(() => {
    if (!isOpen || !activeEvidence) return;
    if (cacheRef.current.has(activeEvidence.id)) {
      setIsLoading(false);
      setErrorMsg(null);
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setErrorMsg(null);

    void workOrdersApi
      .downloadExecutionEvidence(workOrderId, activeEvidence.id, controller.signal)
      .then(async (rawBlob) => {
        if (controller.signal.aborted) return;

        const mime = resolveEvidenceMimeType(activeEvidence, rawBlob);
        const typedBlob = rawBlob.type === mime ? rawBlob : new Blob([rawBlob], { type: mime });
        const kind = getEvidencePreviewKind(
          mime,
          activeEvidence.file_name,
          activeEvidence.evidence_type
        );
        const url = URL.createObjectURL(typedBlob);

        const entry: CachedPreviewEntry = { url, blob: typedBlob, mime, kind };

        if (kind === 'xlsx') {
          try {
            const buf = await typedBlob.arrayBuffer();
            if (!controller.signal.aborted) {
              entry.sheets = await parseXlsxSheets(buf);
            }
          } catch {
            entry.kind = 'unsupported';
          }
        } else if (kind === 'docx') {
          try {
            const buf = await typedBlob.arrayBuffer();
            if (!controller.signal.aborted) {
              entry.docxParagraphs = await extractDocxParagraphs(buf);
            }
          } catch {
            entry.kind = 'unsupported';
          }
        } else if (kind === 'text') {
          try {
            entry.textContent = await typedBlob.text();
          } catch {
            entry.kind = 'unsupported';
          }
        }

        if (controller.signal.aborted) {
          URL.revokeObjectURL(url);
          return;
        }

        cacheRef.current.set(activeEvidence.id, entry);
        setCachedVersion((v) => v + 1);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Unable to load evidence preview. Verify permissions and try again.';
        setErrorMsg(msg);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [isOpen, workOrderId, activeEvidence]);

  const activeEntry = useMemo(() => {
    void cachedVersion;
    return activeEvidence ? cacheRef.current.get(activeEvidence.id) ?? null : null;
  }, [activeEvidence, cachedVersion]);

  const previewKind: EvidencePreviewKind = activeEntry
    ? activeEntry.kind
    : activeEvidence
      ? getEvidencePreviewKind(
          resolveEvidenceMimeType(activeEvidence),
          activeEvidence.file_name,
          activeEvidence.evidence_type
        )
      : 'unsupported';

  const handleDownloadCurrent = async () => {
    if (!activeEvidence) return;
    setErrorMsg(null);
    if (activeEntry) {
      triggerEvidenceDownload(activeEntry.blob, activeEvidence.file_name);
      return;
    }
    try {
      setIsDownloading(true);
      const blob = await workOrdersApi.downloadExecutionEvidence(workOrderId, activeEvidence.id);
      triggerEvidenceDownload(blob, activeEvidence.file_name);
    } catch {
      setErrorMsg(`Unable to download "${activeEvidence.file_name}".`);
    } finally {
      setIsDownloading(false);
    }
  };

  const handleOpenInNewTab = () => {
    if (!activeEntry) return;
    window.open(activeEntry.url, '_blank', 'noopener,noreferrer');
  };

  const canNavigatePrev = activeIndex > 0;
  const canNavigateNext = activeIndex >= 0 && activeIndex < items.length - 1;
  const canOpenInNewTab = Boolean(
    activeEntry && (previewKind === 'image' || previewKind === 'pdf' || previewKind === 'video')
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-5xl p-0 overflow-hidden flex flex-col max-h-[92vh]"
      data-testid="evidence-preview-modal"
    >
      {/* Top Lightbox Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-5 py-3.5 shrink-0">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/50">
            <TypeBadgeIcon kind={previewKind} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-sm font-semibold text-foreground max-w-[360px] sm:max-w-[460px]">
                {activeEvidence?.file_name}
              </h3>
              {activeEvidence && (
                <span className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                  {getEvidenceExtensionLabel(activeEvidence.file_name)}
                </span>
              )}
              {items.length > 1 && activeIndex >= 0 && (
                <span className="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary tabular-nums">
                  {activeIndex + 1} / {items.length}
                </span>
              )}
            </div>
            {activeEvidence && (
              <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                <span>{activeEvidence.evidence_type}</span>
                <span>·</span>
                <span>{formatEvidenceSize(activeEvidence.file_size_bytes)}</span>
                <span>·</span>
                <span>Uploaded {formatDateTime(activeEvidence.created_at)}</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {canOpenInNewTab && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleOpenInNewTab}
              title="Open in new tab"
            >
              <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
              New Tab
            </Button>
          )}
          <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={isDownloading}
            onClick={() => void handleDownloadCurrent()}
          >
            <Download className="mr-1.5 h-3.5 w-3.5" />
            Download
          </Button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close evidence preview"
            className="ml-1 rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Inspection Viewport */}
      <div className="relative flex-1 min-h-[420px] max-h-[68vh] overflow-auto bg-muted/40 flex items-center justify-center p-4">
        {canNavigatePrev && (
          <button
            type="button"
            onClick={() => onSelectEvidence(items[activeIndex - 1].id)}
            aria-label="Previous evidence"
            className="absolute left-3 top-1/2 z-20 -translate-y-1/2 rounded-full border border-border bg-card/90 p-2 text-foreground shadow-card-elevated backdrop-blur hover:bg-card transition-colors"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        {canNavigateNext && (
          <button
            type="button"
            onClick={() => onSelectEvidence(items[activeIndex + 1].id)}
            aria-label="Next evidence"
            className="absolute right-3 top-1/2 z-20 -translate-y-1/2 rounded-full border border-border bg-card/90 p-2 text-foreground shadow-card-elevated backdrop-blur hover:bg-card transition-colors"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}

        {isLoading ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            <p className="font-mono text-xs text-muted-foreground">
              Loading evidence preview...
            </p>
          </div>
        ) : errorMsg ? (
          <div className="max-w-md w-full space-y-3">
            <Alert type="error" title="Preview unavailable">
              {errorMsg}
            </Alert>
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleDownloadCurrent()}
              >
                <Download className="mr-1.5 h-3.5 w-3.5" />
                Download Instead
              </Button>
            </div>
          </div>
        ) : activeEntry ? (
          <>
            {previewKind === 'image' && (
              <div className="flex flex-col items-center justify-center w-full h-full gap-3">
                <div className="overflow-auto max-h-[56vh] max-w-full flex items-center justify-center rounded-lg border border-border bg-card/60 p-2 shadow-card">
                  <img
                    src={activeEntry.url}
                    alt={activeEvidence?.file_name ?? 'Evidence photo'}
                    onClick={() => setZoomPct((prev) => (prev === 100 ? 175 : 100))}
                    style={{
                      transform: `scale(${zoomPct / 100}) rotate(${rotationDeg}deg)`,
                      transformOrigin: 'center center',
                    }}
                    className="max-h-[52vh] max-w-full cursor-zoom-in rounded object-contain transition-transform duration-150"
                  />
                </div>

                {/* Floating Image Telemetry Controls */}
                <div className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 shadow-card text-xs">
                  <button
                    type="button"
                    onClick={() => setZoomPct((z) => Math.max(50, z - 25))}
                    aria-label="Zoom out"
                    className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-[44px] text-center font-mono text-[11px] font-semibold tabular-nums text-foreground">
                    {zoomPct}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoomPct((z) => Math.min(300, z + 25))}
                    aria-label="Zoom in"
                    className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                  <span className="mx-1 h-3.5 w-px bg-border" />
                  <button
                    type="button"
                    onClick={() => setRotationDeg((deg) => (deg + 90) % 360)}
                    aria-label="Rotate 90 degrees"
                    className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    title="Rotate 90°"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoomPct(100);
                      setRotationDeg(0);
                    }}
                    aria-label="Reset zoom and rotation"
                    className="rounded-full px-2 py-0.5 font-mono text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Maximize2 className="inline h-3 w-3 mr-1" />
                    Reset
                  </button>
                </div>
              </div>
            )}

            {previewKind === 'video' &&
              (videoPlaybackError ? (
                <div className="max-w-md w-full rounded-lg border border-border bg-card p-6 text-center space-y-3 shadow-card">
                  <Film className="mx-auto h-10 w-10 text-warning" />
                  <div className="text-sm font-semibold text-foreground">
                    Video codec not natively playable in this browser
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Some device-recorded formats (for example HEVC `.mov`) require downloading to play
                    in your system media player.
                  </p>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => void handleDownloadCurrent()}
                  >
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                    Download Video
                  </Button>
                </div>
              ) : (
                <div className="w-full max-w-4xl flex flex-col items-center">
                  <video
                    key={activeEntry.url}
                    controls
                    playsInline
                    preload="metadata"
                    onError={() => setVideoPlaybackError(true)}
                    className="max-h-[60vh] w-full rounded-lg border border-border bg-black shadow-card"
                  >
                    <source src={activeEntry.url} type={activeEntry.mime} />
                    {activeEntry.mime === 'video/quicktime' && (
                      <source src={activeEntry.url} type="video/mp4" />
                    )}
                  </video>
                </div>
              ))}

            {previewKind === 'pdf' && (
              <iframe
                src={activeEntry.url}
                title={activeEvidence?.file_name ?? 'PDF evidence'}
                className="h-[62vh] w-full rounded-lg border border-border bg-background shadow-card"
              />
            )}

            {previewKind === 'xlsx' && (
              <div className="w-full h-[60vh] flex flex-col rounded-lg border border-border bg-card shadow-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {(activeEntry.sheets ?? []).map((sheet, idx) => (
                      <button
                        key={sheet.sheetName}
                        type="button"
                        onClick={() => setActiveSheetIdx(idx)}
                        className={cn(
                          'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                          idx === activeSheetIdx
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                        )}
                      >
                        {sheet.sheetName}
                      </button>
                    ))}
                  </div>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    Inline Spreadsheet Preview
                  </span>
                </div>

                <div className="flex-1 overflow-auto">
                  {(() => {
                    const sheet = activeEntry.sheets?.[activeSheetIdx];
                    if (!sheet || sheet.rows.length === 0) {
                      return (
                        <div className="p-8 text-center text-xs text-muted-foreground">
                          This worksheet has no visible rows.
                        </div>
                      );
                    }
                    const maxCols = Math.max(...sheet.rows.map((r) => r.length), 1);
                    const [headerRow, ...bodyRows] = sheet.rows;
                    return (
                      <table className="w-full border-collapse text-left text-xs font-mono tabular-nums">
                        <thead className="sticky top-0 bg-muted/90 backdrop-blur border-b border-border">
                          <tr>
                            <th className="border-r border-border px-2.5 py-1.5 text-[10px] text-muted-foreground w-10">
                              #
                            </th>
                            {Array.from({ length: maxCols }).map((_, cIdx) => (
                              <th
                                key={cIdx}
                                className="border-r border-border px-3 py-1.5 font-semibold text-foreground whitespace-nowrap"
                              >
                                {headerRow[cIdx] || `Col ${cIdx + 1}`}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {bodyRows.map((row, rIdx) => (
                            <tr key={rIdx} className="hover:bg-muted/30">
                              <td className="border-r border-border bg-muted/20 px-2.5 py-1 text-[10px] text-muted-foreground">
                                {rIdx + 2}
                              </td>
                              {Array.from({ length: maxCols }).map((_, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="border-r border-border px-3 py-1 text-foreground whitespace-nowrap"
                                >
                                  {row[cIdx] ?? ''}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    );
                  })()}
                </div>
              </div>
            )}

            {previewKind === 'docx' && (
              <div className="w-full max-w-3xl max-h-[60vh] overflow-y-auto rounded-lg border border-border bg-background p-6 shadow-card space-y-3">
                <div className="flex items-center justify-between border-b border-border pb-2 text-[11px] font-mono text-muted-foreground">
                  <span>DOCX Inline Document Reader</span>
                  <span>Download original for full layout & styling</span>
                </div>
                {(activeEntry.docxParagraphs ?? []).length > 0 ? (
                  <div className="space-y-2.5 text-sm leading-relaxed text-foreground">
                    {activeEntry.docxParagraphs?.map((para, idx) => (
                      <p key={idx}>{para}</p>
                    ))}
                  </div>
                ) : (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No readable text paragraphs found in this document.
                  </p>
                )}
              </div>
            )}

            {previewKind === 'text' && (
              <pre className="w-full max-w-4xl max-h-[60vh] overflow-auto rounded-lg border border-border bg-background p-4 font-mono text-xs text-foreground shadow-card whitespace-pre-wrap">
                {activeEntry.textContent}
              </pre>
            )}

            {previewKind === 'unsupported' && (
              <div className="max-w-md w-full rounded-lg border border-border bg-card p-6 text-center space-y-3 shadow-card">
                <FileText className="mx-auto h-10 w-10 text-muted-foreground" />
                <div className="text-sm font-semibold text-foreground">
                  Inline preview is unavailable for this file
                </div>
                <p className="text-xs text-muted-foreground">
                  You can download the original attachment to inspect it locally.
                </p>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => void handleDownloadCurrent()}
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  Download {activeEvidence?.file_name}
                </Button>
              </div>
            )}
          </>
        ) : null}
      </div>

      {/* Bottom Filmstrip Selector (when multiple attachments exist) */}
      {items.length > 1 && (
        <div className="border-t border-border bg-card px-4 py-2.5 shrink-0">
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            {items.map((item) => {
              const itemKind = getEvidencePreviewKind(
                resolveEvidenceMimeType(item),
                item.file_name,
                item.evidence_type
              );
              const isSelected = item.id === activeEvidence?.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectEvidence(item.id)}
                  className={cn(
                    'flex shrink-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-all',
                    isSelected
                      ? 'border-primary bg-primary/10 text-foreground ring-1 ring-primary'
                      : 'border-border bg-muted/30 text-muted-foreground hover:border-border/80 hover:bg-muted/60 hover:text-foreground'
                  )}
                >
                  <TypeBadgeIcon kind={itemKind} />
                  <span className="max-w-[140px] truncate font-medium">{item.file_name}</span>
                  <span className="font-mono text-[10px] opacity-75">
                    {getEvidenceExtensionLabel(item.file_name)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </Modal>
  );
}

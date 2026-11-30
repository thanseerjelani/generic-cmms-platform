/**
 * AssetExportModal — Modal dialog for exporting Asset Master records (AM-4D.2).
 * Reuses the authoritative Asset Master query/filter state (listParams) and page-local selection.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileBadge, FileSpreadsheet, FileText, Info, X } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useAssetExportMutation } from '@/features/assets/hooks/useAssetExportMutation';
import {
  ASSET_EXPORT_MAX_ROWS,
  buildAssetExportPayload,
} from '@/features/assets/utils/asset-export-import.utils';
import { toast } from '@/store/toast.store';
import type {
  AssetExportFormat,
  AssetExportScope,
  AssetListParams,
} from '@/features/assets/types/asset.types';

export interface AssetExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedIds: ReadonlySet<string>;
  listParams: AssetListParams;
  currentPageCount: number;
  totalMatchingCount: number;
  activeFilterCount: number;
}

export const AssetExportModal: React.FC<AssetExportModalProps> = ({
  isOpen,
  onClose,
  selectedIds,
  listParams,
  currentPageCount,
  totalMatchingCount,
  activeFilterCount,
}) => {
  const hasSelection = selectedIds.size > 0;
  const defaultScope: AssetExportScope = hasSelection ? 'selected' : 'all_matching';

  const [scope, setScope] = useState<AssetExportScope>(defaultScope);
  const [format, setFormat] = useState<AssetExportFormat>('csv');
  const exportInFlightRef = useRef(false);

  const { exportAssets, isExporting, error, reset } = useAssetExportMutation({
    onSuccess: ({ filename }) => {
      toast.success(`Export started: ${filename}`);
      onClose();
    },
    onError: (parsedErr) => {
      toast.error(parsedErr.message);
    },
  });

  // Reset modal selection and error state cleanly on each open
  useEffect(() => {
    if (isOpen) {
      setScope(selectedIds.size > 0 ? 'selected' : 'all_matching');
      setFormat('csv');
      reset();
    }
  }, [isOpen, selectedIds.size, reset]);

  const scopeOptions = useMemo(() => {
    if (hasSelection) {
      return [
        {
          value: 'selected' as const,
          title: `Export Selected Assets (${selectedIds.size.toLocaleString()})`,
          description: 'Exports only the assets currently checked on this page.',
          count: selectedIds.size,
        },
        {
          value: 'all_matching' as const,
          title: `Export All Matching Assets (${totalMatchingCount.toLocaleString()})`,
          description: 'Exports every asset across all pages matching your active filters and tab.',
          count: totalMatchingCount,
        },
      ];
    }

    return [
      {
        value: 'all_matching' as const,
        title: `Export All Matching Assets (${totalMatchingCount.toLocaleString()})`,
        description: 'Exports every asset across all pages matching your active filters and tab.',
        count: totalMatchingCount,
      },
      {
        value: 'current_page' as const,
        title: `Export Current Page Only (${currentPageCount.toLocaleString()})`,
        description: `Exports only page ${listParams.page ?? 1} (${currentPageCount.toLocaleString()} visible rows).`,
        count: currentPageCount,
      },
    ];
  }, [hasSelection, selectedIds.size, totalMatchingCount, currentPageCount, listParams.page]);

  const handleClose = () => {
    if (isExporting) return;
    onClose();
  };

  const handleExport = async () => {
    if (isExporting || exportInFlightRef.current) return;
    exportInFlightRef.current = true;
    const payload = buildAssetExportPayload({
      format,
      scope,
      selectedIds,
      listParams,
    });
    try {
      await exportAssets(payload);
    } catch {
      // Error state and toast are handled by useAssetExportMutation
    } finally {
      exportInFlightRef.current = false;
    }
  };

  const selectedScopeCount =
    scope === 'selected'
      ? selectedIds.size
      : scope === 'current_page'
        ? currentPageCount
        : totalMatchingCount;

  const isArchivedView = Boolean(listParams.is_archived);
  const exceedsClientHint =
    scope === 'all_matching' && totalMatchingCount > ASSET_EXPORT_MAX_ROWS;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      className="max-w-xl"
      data-testid="asset-export-modal"
    >
      <div className="space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
              <Download className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold tracking-tight text-foreground">
                Export Assets
              </h2>
              <p className="text-xs text-muted-foreground">
                Download authorized asset records respecting active filters and location scope.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            disabled={isExporting}
            aria-label="Close export modal"
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
            data-testid="export-modal-close-btn"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scope Selection */}
        <fieldset className="space-y-2.5" disabled={isExporting}>
          <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Export Scope
          </legend>

          <div className="space-y-2">
            {scopeOptions.map((option) => {
              const isChecked = scope === option.value;
              return (
                <label
                  key={option.value}
                  data-testid={`export-scope-option-${option.value}`}
                  className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                    isChecked
                      ? 'border-primary bg-primary/5'
                      : 'border-border bg-card hover:border-primary/40 hover:bg-muted/30'
                  } ${isExporting ? 'cursor-not-allowed opacity-60' : ''}`}
                >
                  <input
                    type="radio"
                    name="asset-export-scope"
                    value={option.value}
                    checked={isChecked}
                    onChange={() => setScope(option.value)}
                    data-testid={`export-scope-radio-${option.value}`}
                    className="mt-0.5 h-4 w-4 border-input text-primary focus:ring-ring"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-foreground">{option.title}</div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      {option.description}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>

          <div className="flex items-start gap-2 rounded-md border border-border/60 bg-muted/50 px-3 py-2 text-[11px] text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" aria-hidden="true" />
            <span>
              Checkbox selection applies to the current page only. Choose Export All Matching to
              export across all pages using your active filters.
            </span>
          </div>
        </fieldset>

        {/* Format Selection */}
        <fieldset className="space-y-2.5" disabled={isExporting}>
          <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            File Format
          </legend>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <label
              data-testid="export-format-option-csv"
              className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-3 transition-colors ${
                format === 'csv'
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-card hover:border-primary/40 hover:bg-muted/30'
              } ${isExporting ? 'cursor-not-allowed opacity-60' : ''}`}
            >
              <input
                type="radio"
                name="asset-export-format"
                value="csv"
                checked={format === 'csv'}
                onChange={() => setFormat('csv')}
                data-testid="export-format-radio-csv"
                className="h-4 w-4 border-input text-primary focus:ring-ring"
              />
              <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-foreground">CSV (.csv)</div>
                <div className="text-[11px] text-muted-foreground">Full data (UTF-8)</div>
              </div>
            </label>

            <label
              data-testid="export-format-option-xlsx"
              className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-3 transition-colors ${
                format === 'xlsx'
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-card hover:border-primary/40 hover:bg-muted/30'
              } ${isExporting ? 'cursor-not-allowed opacity-60' : ''}`}
            >
              <input
                type="radio"
                name="asset-export-format"
                value="xlsx"
                checked={format === 'xlsx'}
                onChange={() => setFormat('xlsx')}
                data-testid="export-format-radio-xlsx"
                className="h-4 w-4 border-input text-primary focus:ring-ring"
              />
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-foreground">Excel (.xlsx)</div>
                <div className="text-[11px] text-muted-foreground">Full workbook</div>
              </div>
            </label>

            <label
              data-testid="export-format-option-pdf"
              className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-3 transition-colors ${
                format === 'pdf'
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-card hover:border-primary/40 hover:bg-muted/30'
              } ${isExporting ? 'cursor-not-allowed opacity-60' : ''}`}
            >
              <input
                type="radio"
                name="asset-export-format"
                value="pdf"
                checked={format === 'pdf'}
                onChange={() => setFormat('pdf')}
                data-testid="export-format-radio-pdf"
                className="h-4 w-4 border-input text-primary focus:ring-ring"
              />
              <FileBadge className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-foreground">PDF (.pdf)</div>
                <div className="text-[11px] text-muted-foreground">Asset Register</div>
              </div>
            </label>
          </div>

          {format === 'pdf' && (
            <div
              className="flex items-start gap-2 rounded-md border border-border/60 bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground"
              data-testid="export-pdf-format-note"
            >
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" aria-hidden="true" />
              <span>
                PDF generates a print-ready landscape MaintOps Asset Register with key operational
                identifiers. Choose CSV or Excel (.xlsx) to export all 28 structured fields.
              </span>
            </div>
          )}
        </fieldset>

        {/* Active Context Summary */}
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
          <span>
            Tab:{' '}
            <strong className="font-mono text-foreground">
              {isArchivedView ? 'Archived' : 'Current Assets'}
            </strong>
          </span>
          <span aria-hidden="true">•</span>
          <span>
            Active filters:{' '}
            <strong className="font-mono tabular-nums text-foreground">{activeFilterCount}</strong>
          </span>
          <span aria-hidden="true">•</span>
          <span>
            Max export limit:{' '}
            <strong className="font-mono tabular-nums text-foreground">
              {ASSET_EXPORT_MAX_ROWS.toLocaleString()}
            </strong>{' '}
            rows
          </span>
        </div>

        {exceedsClientHint && !error && (
          <Alert
            type="warning"
            title="Matching Result Exceeds Export Ceiling"
            data-testid="export-limit-hint-alert"
          >
            Your current query matches{' '}
            <span className="font-mono tabular-nums font-semibold">
              {totalMatchingCount.toLocaleString()}
            </span>{' '}
            assets, which exceeds the {ASSET_EXPORT_MAX_ROWS.toLocaleString()}-row export limit.
            Narrow your search or filters before exporting.
          </Alert>
        )}

        {error && (
          <Alert type="error" title="Export Failed" data-testid="export-error-alert">
            {error.message}
          </Alert>
        )}

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleClose}
            disabled={isExporting}
            data-testid="export-cancel-btn"
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => void handleExport()}
            isLoading={isExporting}
            disabled={isExporting || selectedScopeCount === 0}
            leftIcon={<Download className="h-3.5 w-3.5" />}
            data-testid="export-submit-btn"
          >
            {isExporting
              ? 'Generating Export...'
              : `Export ${format.toUpperCase()} (${selectedScopeCount.toLocaleString()})`}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

/**
 * Step 2: Backend Dry-Run Validation (Bulk Asset Upload).
 * Aligned visually with LocationImportWizard's ImportStepValidate while retaining
 * Asset-specific row preview diagnostics and 50-row pagination for 1,000-row responsiveness.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
  Search,
  Upload,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import {
  formatTokenExpiry,
  type ParsedExportImportError,
} from '@/features/assets/utils/asset-export-import.utils';
import type {
  AssetImportRowDiagnostic,
  AssetImportRowStatus,
  AssetImportValidationResponse,
} from '@/features/assets/types/asset.types';

export interface AssetImportStepValidateProps {
  validationResult: AssetImportValidationResponse | null;
  isValidating: boolean;
  validationError: ParsedExportImportError | null;
  onProceedToCommit: () => void;
  onBackToUpload: () => void;
  onRevalidate: () => void;
}

type StatusFilter = 'ALL' | AssetImportRowStatus;

const PREVIEW_PAGE_SIZE = 50;

function formatRowPreviewSummary(row: AssetImportRowDiagnostic): string[] {
  const d = row.data ?? {};
  const parts: string[] = [];
  if (typeof d.status === 'string' && d.status.trim()) parts.push(`Status: ${d.status}`);
  if (typeof d.asset_level === 'string' && d.asset_level.trim()) {
    parts.push(`Level: ${d.asset_level}`);
  }
  if (typeof d.category_name === 'string' && d.category_name.trim()) {
    parts.push(`Category: ${d.category_name}`);
  }
  if (typeof d.location_code === 'string' && d.location_code.trim()) {
    parts.push(`Location: ${d.location_code}`);
  }
  if (typeof d.department_code === 'string' && d.department_code.trim()) {
    parts.push(`Dept: ${d.department_code}`);
  }
  if (typeof d.serial_number === 'string' && d.serial_number.trim()) {
    parts.push(`S/N: ${d.serial_number}`);
  }
  return parts;
}

export const AssetImportStepValidate: React.FC<AssetImportStepValidateProps> = ({
  validationResult,
  isValidating,
  validationError,
  onProceedToCommit,
  onBackToUpload,
  onRevalidate,
}) => {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewPage, setPreviewPage] = useState(1);

  useEffect(() => {
    if (validationResult) {
      setStatusFilter(validationResult.error_rows > 0 ? 'ERROR' : 'ALL');
      setSearchQuery('');
      setPreviewPage(1);
    }
  }, [validationResult]);

  const cleanOnlyCount = useMemo(() => {
    if (!validationResult) return 0;
    return validationResult.rows.filter((r) => r.status === 'VALID').length;
  }, [validationResult]);

  const filteredRows = useMemo(() => {
    if (!validationResult) return [];
    const term = searchQuery.trim().toLowerCase();

    return validationResult.rows.filter((row) => {
      if (statusFilter !== 'ALL' && row.status !== statusFilter) {
        return false;
      }
      if (!term) return true;

      if (String(row.row_number).includes(term)) return true;
      if (row.asset_name?.toLowerCase().includes(term)) return true;

      for (const issue of row.errors) {
        if (
          issue.message.toLowerCase().includes(term) ||
          issue.field?.toLowerCase().includes(term) ||
          issue.code?.toLowerCase().includes(term)
        ) {
          return true;
        }
      }
      for (const issue of row.warnings) {
        if (
          issue.message.toLowerCase().includes(term) ||
          issue.field?.toLowerCase().includes(term) ||
          issue.code?.toLowerCase().includes(term)
        ) {
          return true;
        }
      }
      for (const val of Object.values(row.data ?? {})) {
        if (val !== null && val !== undefined && String(val).toLowerCase().includes(term)) {
          return true;
        }
      }
      return false;
    });
  }, [validationResult, statusFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PREVIEW_PAGE_SIZE));
  const clampedPage = Math.min(previewPage, totalPages);

  const visibleRows = useMemo(() => {
    const start = (clampedPage - 1) * PREVIEW_PAGE_SIZE;
    return filteredRows.slice(start, start + PREVIEW_PAGE_SIZE);
  }, [filteredRows, clampedPage]);

  // Loading state (matches ImportStepValidate)
  if (isValidating) {
    return (
      <div
        className="py-20 text-center flex flex-col items-center justify-center gap-3"
        data-testid="asset-import-validating-state"
      >
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        <p className="text-sm font-semibold text-foreground">
          Executing dry-run validation against backend rules...
        </p>
        <p className="text-xs text-muted-foreground">
          Checking headers, enums, categories, leaf locations, departments, parents, and duplicates.
        </p>
      </div>
    );
  }

  // Request failure state (matches ImportStepValidate)
  if (validationError && !validationResult) {
    return (
      <div className="space-y-4" data-testid="validation-request-error-container">
        <Alert
          type="error"
          title="Dry-Run Validation Failed"
          data-testid="validation-request-error-alert"
        >
          {validationError.message}
        </Alert>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<Upload className="h-3.5 w-3.5" />}
            onClick={onBackToUpload}
            data-testid="replace-file-after-error-btn"
          >
            Upload Different File
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={onRevalidate}
            data-testid="retry-validation-btn"
          >
            Retry Validation
          </Button>
        </div>
      </div>
    );
  }

  if (!validationResult) {
    return (
      <div className="text-center py-12 text-muted-foreground text-xs">
        No validation results available. Please upload a file to begin validation.
      </div>
    );
  }

  const {
    total_rows,
    valid_rows,
    warning_rows,
    error_rows,
    can_commit,
    validation_token,
    expires_at,
  } = validationResult;

  const hasToken = Boolean(validation_token);
  const canProceed = can_commit && error_rows === 0 && hasToken;
  const expiryLabel = formatTokenExpiry(expires_at);

  return (
    <div className="space-y-6" data-testid="asset-import-step-validate">
      {/* ── 1. Summary Metrics Cards ──────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div
          className="rounded-xl border border-border bg-card p-3.5 shadow-card"
          data-testid="summary-total-rows"
        >
          <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            Total Rows
          </span>
          <div className="text-2xl font-bold font-mono tabular-nums text-foreground mt-1">
            {total_rows.toLocaleString()}
          </div>
        </div>

        <div
          className="rounded-xl border border-border bg-card p-3.5 shadow-card"
          data-testid="summary-valid-rows"
        >
          <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            Valid Rows
          </span>
          <div className="text-2xl font-bold font-mono tabular-nums text-success mt-1">
            {valid_rows.toLocaleString()}
          </div>
        </div>

        <div
          className="rounded-xl border border-border bg-card p-3.5 shadow-card"
          data-testid="summary-warning-rows"
        >
          <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            Warning Rows
          </span>
          <div
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              warning_rows > 0 ? 'text-warning' : 'text-muted-foreground'
            }`}
          >
            {warning_rows.toLocaleString()}
          </div>
        </div>

        <div
          className="rounded-xl border border-border bg-card p-3.5 shadow-card"
          data-testid="summary-error-rows"
        >
          <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            Error Rows
          </span>
          <div
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              error_rows > 0 ? 'text-destructive' : 'text-muted-foreground'
            }`}
          >
            {error_rows.toLocaleString()}
          </div>
        </div>
      </div>

      {/* ── 2. Validation Status Callout ──────────────────────────────────────── */}
      {error_rows > 0 || !can_commit ? (
        <Alert
          type="error"
          title="Validation Failed — Commit Blocked"
          data-testid="validation-blocked-alert"
        >
          {error_rows > 0
            ? `Found ${error_rows.toLocaleString()} row(s) with blocking errors. Please resolve the issues listed below in your source file and re-upload. Commit is strictly prohibited until all errors are fixed.`
            : 'This file cannot be committed. Please review the preview diagnostics and upload a corrected file.'}
        </Alert>
      ) : !hasToken ? (
        <Alert
          type="error"
          title="Validation Token Unavailable — Commit Blocked"
          data-testid="validation-missing-token-alert"
        >
          The server did not issue a signed validation token for this file. Please re-run validation
          before committing.
        </Alert>
      ) : warning_rows > 0 ? (
        <Alert
          type="warning"
          title="Validation Succeeded with Warnings — Review Before Commit"
          data-testid="validation-warnings-alert"
        >
          All {valid_rows.toLocaleString()} asset row(s) passed required checks, with{' '}
          {warning_rows.toLocaleString()} row(s) showing non-blocking warnings. Review the warnings
          below before proceeding to commit.
          {expiryLabel && (
            <span className="mt-1 flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
              <Clock className="h-3 w-3" aria-hidden="true" />
              Signed validation token expires at {expiryLabel}
            </span>
          )}
        </Alert>
      ) : (
        <Alert
          type="success"
          title="Validation Succeeded — Ready for Commit"
          data-testid="validation-passed-alert"
        >
          All {valid_rows.toLocaleString()} asset row(s) passed business rule validation with zero
          errors or warnings. A short-lived validation token has been cryptographically signed.
          {expiryLabel && (
            <span className="mt-1 flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
              <Clock className="h-3 w-3" aria-hidden="true" />
              Validation expires at {expiryLabel}
            </span>
          )}
        </Alert>
      )}

      {/* ── 3. Filter Pills, Search & Diagnostic Preview Grid ─────────────────── */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-muted/60 border border-border text-xs">
            {(
              [
                { key: 'ALL', label: `All Rows (${validationResult.rows.length})` },
                { key: 'VALID', label: `Valid (${cleanOnlyCount})` },
                { key: 'WARNING', label: `Warnings (${warning_rows})` },
                { key: 'ERROR', label: `Errors (${error_rows})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.key);
                  setPreviewPage(1);
                }}
                data-testid={`preview-filter-${tab.key.toLowerCase()}`}
                className={`px-2.5 py-1 rounded font-medium transition-colors ${
                  statusFilter === tab.key
                    ? tab.key === 'ERROR'
                      ? 'bg-background text-destructive shadow-2xs font-semibold'
                      : tab.key === 'WARNING'
                        ? 'bg-background text-warning shadow-2xs font-semibold'
                        : 'bg-background text-foreground shadow-2xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="text"
              placeholder="Search rows or issues..."
              aria-label="Search validation preview"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPreviewPage(1);
              }}
              data-testid="preview-search-input"
              className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </div>

        <div className="max-h-96 overflow-y-auto rounded-xl border border-border bg-card shadow-card">
          <table
            className="w-full text-left border-collapse text-xs"
            data-testid="validation-preview-table"
          >
            <thead className="bg-muted/70 text-muted-foreground text-[10px] uppercase font-mono sticky top-0 border-b border-border z-10">
              <tr>
                <th className="py-2.5 px-3 whitespace-nowrap">Row #</th>
                <th className="py-2.5 px-3">Asset Name</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-3">Imported Values</th>
                <th className="py-2.5 px-3">Diagnostics (Errors &amp; Warnings)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-3 text-center text-xs text-muted-foreground">
                    No rows match the active filter or search criteria.
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const valueSummary = formatRowPreviewSummary(row);
                  return (
                    <tr
                      key={row.row_number}
                      data-testid={`preview-row-${row.row_number}`}
                      className="align-top hover:bg-muted/30 transition-colors"
                    >
                      <td className="py-2 px-3 font-mono font-bold tabular-nums text-foreground whitespace-nowrap">
                        Row {row.row_number}
                      </td>
                      <td className="py-2 px-3 font-medium text-foreground max-w-[200px]">
                        <div className="truncate" title={row.asset_name ?? ''}>
                          {row.asset_name || (
                            <span className="italic text-muted-foreground">(Missing name)</span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        {row.status === 'VALID' && (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-success/10 text-success font-semibold">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            VALID
                          </span>
                        )}
                        {row.status === 'WARNING' && (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-warning/10 text-warning font-semibold">
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            WARNING
                          </span>
                        )}
                        {row.status === 'ERROR' && (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-destructive/10 text-destructive font-semibold">
                            <AlertCircle className="h-3 w-3" aria-hidden="true" />
                            ERROR
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-muted-foreground max-w-[240px]">
                        {valueSummary.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {valueSummary.map((item) => (
                              <span
                                key={item}
                                className="rounded border border-border/60 bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] text-foreground"
                              >
                                {item}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span>—</span>
                        )}
                      </td>
                      <td className="py-2 px-3 min-w-[240px]">
                        {row.errors.length === 0 && row.warnings.length === 0 ? (
                          <span className="text-[11px] text-muted-foreground">No issues</span>
                        ) : (
                          <ul className="space-y-1 text-[11px]">
                            {row.errors.map((err, i) => (
                              <li
                                key={`err-${row.row_number}-${i}`}
                                className="flex items-start gap-1.5 text-destructive"
                              >
                                <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>
                                  {err.field && (
                                    <strong className="font-mono">[{err.field}] </strong>
                                  )}
                                  {err.message}
                                </span>
                              </li>
                            ))}
                            {row.warnings.map((warn, i) => (
                              <li
                                key={`warn-${row.row_number}-${i}`}
                                className="flex items-start gap-1.5 text-warning"
                              >
                                <AlertTriangle
                                  className="mt-0.5 h-3 w-3 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>
                                  {warn.field && (
                                    <strong className="font-mono">[{warn.field}] </strong>
                                  )}
                                  {warn.message}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Client-side pagination keeps 1,000-row previews crisp and responsive */}
        {filteredRows.length > PREVIEW_PAGE_SIZE && (
          <div
            className="flex items-center justify-between text-xs text-muted-foreground"
            data-testid="preview-pagination"
          >
            <span className="font-mono tabular-nums">
              Showing {(clampedPage - 1) * PREVIEW_PAGE_SIZE + 1}–
              {Math.min(clampedPage * PREVIEW_PAGE_SIZE, filteredRows.length)} of{' '}
              {filteredRows.length.toLocaleString()} rows
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                disabled={clampedPage <= 1}
                leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
              >
                Prev
              </Button>
              <span className="px-1.5 font-mono tabular-nums">
                {clampedPage} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPreviewPage((p) => Math.min(totalPages, p + 1))}
                disabled={clampedPage >= totalPages}
                rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* ── 4. Step Footer Actions ────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={<Upload className="h-3.5 w-3.5" />}
          onClick={onBackToUpload}
          data-testid="replace-file-btn"
        >
          Upload Different File
        </Button>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={onRevalidate}
            data-testid="revalidate-btn"
          >
            Re-run Validation
          </Button>

          <Button
            type="button"
            variant="primary"
            size="sm"
            rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
            onClick={onProceedToCommit}
            disabled={!canProceed}
            data-testid="proceed-to-commit-btn"
          >
            Proceed to Commit
          </Button>
        </div>
      </div>
    </div>
  );
};

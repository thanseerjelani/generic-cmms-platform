/**
 * Step 2: Backend Dry-Run Validation.
 * Executes stateless validation, displays summary metrics, diagnostic error grid,
 * and determines commit eligibility based on the backend validation token.
 */

import React, { useState, useMemo } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  Search,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/feedback/Alert';
import type {
  ImportDryRunResponse,
  ValidationIssue,
} from '@/features/locations/types/location.types';

export interface ImportStepValidateProps {
  dryRunResult: ImportDryRunResponse | null;
  isValidating: boolean;
  validationError: Error | null;
  onProceedToCommit: () => void;
  onBackToUpload: () => void;
  onRevalidate: () => void;
}

type IssueFilter = 'ALL' | 'ERRORS' | 'WARNINGS';

export const ImportStepValidate: React.FC<ImportStepValidateProps> = ({
  dryRunResult,
  isValidating,
  validationError,
  onProceedToCommit,
  onBackToUpload,
  onRevalidate,
}) => {
  const [filter, setFilter] = useState<IssueFilter>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  // Combine and sort issues by row number
  const allIssues: ValidationIssue[] = useMemo(() => {
    if (!dryRunResult) return [];
    const errs = dryRunResult.errors.map((e) => ({ ...e, severity: 'ERROR' as const }));
    const warns = dryRunResult.warnings.map((w) => ({ ...w, severity: 'WARNING' as const }));
    return [...errs, ...warns].sort((a, b) => a.row_number - b.row_number);
  }, [dryRunResult]);

  const filteredIssues = useMemo(() => {
    return allIssues.filter((issue) => {
      // Filter by severity tab
      if (filter === 'ERRORS' && issue.severity !== 'ERROR') return false;
      if (filter === 'WARNINGS' && issue.severity !== 'WARNING') return false;

      // Filter by search term
      if (searchTerm.trim()) {
        const lower = searchTerm.toLowerCase();
        const matchesCode = issue.location_code?.toLowerCase().includes(lower);
        const matchesField = issue.field_name?.toLowerCase().includes(lower);
        const matchesMsg = issue.message.toLowerCase().includes(lower);
        const matchesErrorCode = issue.error_code.toLowerCase().includes(lower);
        return matchesCode || matchesField || matchesMsg || matchesErrorCode;
      }

      return true;
    });
  }, [allIssues, filter, searchTerm]);

  // Loading state
  if (isValidating) {
    return (
      <div className="py-20 text-center flex flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        <p className="text-sm font-semibold text-foreground">
          Executing dry-run validation against backend rules...
        </p>
        <p className="text-xs text-muted-foreground">
          Checking parent-child transitions, code uniqueness, circular references, and scopes.
        </p>
      </div>
    );
  }

  // Network or unexpected failure
  if (validationError && !dryRunResult) {
    return (
      <div className="space-y-4">
        <Alert type="error" title="Dry-Run Validation Failed">
          {validationError.message || 'An unexpected error occurred while validating the import file.'}
        </Alert>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<Upload className="h-3.5 w-3.5" />}
            onClick={onBackToUpload}
          >
            Upload Different File
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={onRevalidate}
          >
            Retry Validation
          </Button>
        </div>
      </div>
    );
  }

  if (!dryRunResult) {
    return (
      <div className="text-center py-12 text-muted-foreground text-xs">
        No validation results available. Please upload a file to begin validation.
      </div>
    );
  }

  const {
    total_rows,
    total_valid_rows,
    total_invalid_rows,
    total_warnings,
    can_commit,
    validation_token,
    execution_order,
  } = dryRunResult;

  const hasIssues = allIssues.length > 0;

  return (
    <div className="space-y-6">
      {/* ── 1. Summary Metrics Cards ────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-border bg-card p-3.5 shadow-card">
          <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            Total Rows
          </span>
          <div className="text-2xl font-bold font-mono text-foreground mt-1">
            {total_rows}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-3.5 shadow-card">
          <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            Valid Rows
          </span>
          <div className="text-2xl font-bold font-mono text-success mt-1">
            {total_valid_rows}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-3.5 shadow-card">
          <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            Invalid Rows
          </span>
          <div
            className={`text-2xl font-bold font-mono mt-1 ${
              total_invalid_rows > 0 ? 'text-destructive' : 'text-muted-foreground'
            }`}
          >
            {total_invalid_rows}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-3.5 shadow-card">
          <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            Warnings
          </span>
          <div
            className={`text-2xl font-bold font-mono mt-1 ${
              total_warnings > 0 ? 'text-warning' : 'text-muted-foreground'
            }`}
          >
            {total_warnings}
          </div>
        </div>
      </div>

      {/* ── 2. Validation Status Callout ───────────────────────────────────────── */}
      {can_commit ? (
        <Alert
          type="success"
          title="Validation Succeeded — Ready for Commit"
          data-testid="validation-success-alert"
        >
          All {total_valid_rows} location rows passed business rule validation. Deterministic
          parent-first creation sequence ({execution_order.length} nodes) established.
          A single-use validation token has been cryptographically signed.
        </Alert>
      ) : (
        <Alert
          type="error"
          title="Validation Failed — Commit Blocked"
          data-testid="validation-error-alert"
        >
          Found {total_invalid_rows} row(s) with blocking errors. Please resolve the issues
          listed below in your source file and re-upload. Commit is strictly prohibited until all errors are fixed.
        </Alert>
      )}

      {/* ── 3. Diagnostic Issue Grid ───────────────────────────────────────────── */}
      {hasIssues ? (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {/* Filter Pills */}
            <div className="flex items-center gap-1.5 p-1 rounded-lg bg-muted/60 border border-border text-xs">
              <button
                type="button"
                onClick={() => setFilter('ALL')}
                className={`px-2.5 py-1 rounded font-medium transition-colors ${
                  filter === 'ALL'
                    ? 'bg-background text-foreground shadow-2xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                All Issues ({allIssues.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('ERRORS')}
                className={`px-2.5 py-1 rounded font-medium transition-colors ${
                  filter === 'ERRORS'
                    ? 'bg-background text-destructive shadow-2xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Errors ({dryRunResult.errors.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('WARNINGS')}
                className={`px-2.5 py-1 rounded font-medium transition-colors ${
                  filter === 'WARNINGS'
                    ? 'bg-background text-warning shadow-2xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Warnings ({dryRunResult.warnings.length})
              </button>
            </div>

            {/* Search Box */}
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search issues..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>

          {/* Issues Table */}
          <div className="max-h-80 overflow-y-auto rounded-xl border border-border bg-card shadow-card">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-muted/70 text-muted-foreground text-[10px] uppercase font-mono sticky top-0 border-b border-border z-10">
                <tr>
                  <th className="py-2.5 px-3">Row #</th>
                  <th className="py-2.5 px-3">Severity</th>
                  <th className="py-2.5 px-3">Field</th>
                  <th className="py-2.5 px-3">Location Code</th>
                  <th className="py-2.5 px-3">Error Code</th>
                  <th className="py-2.5 px-3">Diagnostic Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredIssues.map((issue, idx) => (
                  <tr
                    key={`${issue.row_number}-${issue.error_code}-${idx}`}
                    className="hover:bg-muted/30 transition-colors"
                  >
                    <td className="py-2 px-3 font-mono font-bold text-foreground">
                      Row {issue.row_number}
                    </td>
                    <td className="py-2 px-3">
                      {issue.severity === 'ERROR' ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-destructive/10 text-destructive font-semibold">
                          <AlertCircle className="h-3 w-3" />
                          ERROR
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-warning/10 text-warning font-semibold">
                          <AlertTriangle className="h-3 w-3" />
                          WARNING
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-muted-foreground">
                      {issue.field_name || '—'}
                    </td>
                    <td className="py-2 px-3 font-mono font-medium text-foreground">
                      {issue.location_code || '—'}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-muted-foreground">
                      {issue.error_code}
                    </td>
                    <td className="py-2 px-3 text-foreground">
                      {issue.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
          No validation issues or warnings detected. All records are ready for topological creation.
        </div>
      )}

      {/* ── 4. Step Footer Actions ──────────────────────────────────────────────── */}
      <div className="flex items-center justify-between border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={<Upload className="h-3.5 w-3.5" />}
          onClick={onBackToUpload}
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
          >
            Re-run Validation
          </Button>

          <Button
            type="button"
            variant="primary"
            size="sm"
            rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
            onClick={onProceedToCommit}
            disabled={!can_commit || !validation_token}
            data-testid="proceed-to-commit-btn"
          >
            Proceed to Commit
          </Button>
        </div>
      </div>
    </div>
  );
};

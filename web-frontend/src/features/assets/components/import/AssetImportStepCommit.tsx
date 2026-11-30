/**
 * Step 3: Atomic Commit and Completion (Bulk Asset Upload).
 * Aligned visually with LocationImportWizard's ImportStepCommit while preserving
 * Asset-specific idempotent retry (same token on transient network failure),
 * already_committed receipt badge, expired/invalid token recovery, and Asset Code list.
 */

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  Lock,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import {
  formatTokenExpiry,
  type ParsedExportImportError,
} from '@/features/assets/utils/asset-export-import.utils';
import type {
  AssetImportCommitResponse,
  AssetImportValidationResponse,
} from '@/features/assets/types/asset.types';

export interface AssetImportStepCommitProps {
  selectedFile: File;
  validationResult: AssetImportValidationResponse;
  commitResult: AssetImportCommitResponse | null;
  isCommitting: boolean;
  commitError: ParsedExportImportError | null;
  onCommit: () => Promise<void>;
  onBackToValidate: () => void;
  onReplaceFile: () => void;
  onReset: () => void;
}

const INITIAL_VISIBLE_CODES = 24;

export const AssetImportStepCommit: React.FC<AssetImportStepCommitProps> = ({
  selectedFile,
  validationResult,
  commitResult,
  isCommitting,
  commitError,
  onCommit,
  onBackToValidate,
  onReplaceFile,
  onReset,
}) => {
  const navigate = useNavigate();
  const [hasConfirmed, setHasConfirmed] = useState(false);
  const [showAllCodes, setShowAllCodes] = useState(false);

  // Reset confirmation checkbox if validation token is cleared
  useEffect(() => {
    if (!validationResult.validation_token && !commitResult) {
      setHasConfirmed(false);
    }
  }, [validationResult.validation_token, commitResult]);

  // ── Success Screen (matches ImportStepCommit) ───────────────────────────────
  if (commitResult) {
    const codes = commitResult.asset_codes ?? [];
    const displayedCodes = showAllCodes ? codes : codes.slice(0, INITIAL_VISIBLE_CODES);
    const hasMoreCodes = codes.length > INITIAL_VISIBLE_CODES;

    return (
      <div className="space-y-6" data-testid="asset-import-success-screen">
        <div className="rounded-xl border border-success/30 bg-success/5 p-6 text-center space-y-4">
          <div className="h-14 w-14 rounded-full bg-success/15 flex items-center justify-center text-success mx-auto">
            <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
          </div>

          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <h3 className="text-lg font-bold text-foreground">
                Bulk Asset Import Successfully Committed
              </h3>
              {commitResult.already_committed ? (
                <span
                  className="inline-flex items-center gap-1 rounded border border-info/30 bg-info/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-info"
                  data-testid="already-committed-badge"
                >
                  Already Committed (Retry Receipt)
                </span>
              ) : (
                <span
                  className="inline-flex items-center gap-1 rounded border border-success/30 bg-success/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-success"
                  data-testid="new-commit-badge"
                >
                  New Batch Created
                </span>
              )}
            </div>
            <p
              className="text-xs text-muted-foreground mt-1 max-w-md mx-auto"
              data-testid="import-success-message"
            >
              {commitResult.message}
            </p>
          </div>

          {/* Results Summary Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl mx-auto pt-2">
            <div className="rounded-lg border border-border bg-card p-3 text-center">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase">
                Created Assets
              </span>
              <div
                className="text-xl font-bold font-mono tabular-nums text-success mt-1"
                data-testid="imported-assets-count"
              >
                {commitResult.imported_count.toLocaleString()}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-card p-3 text-center">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase">
                Total Rows Validated
              </span>
              <div className="text-xl font-bold font-mono tabular-nums text-foreground mt-1">
                {validationResult.total_rows.toLocaleString()}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-card p-3 text-center">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase">
                Warnings Reviewed
              </span>
              <div className="text-xl font-bold font-mono tabular-nums text-foreground mt-1">
                {validationResult.warning_rows.toLocaleString()}
              </div>
            </div>
          </div>

          {/* Audit Metadata (matches ImportStepCommit) */}
          <div className="rounded-lg border border-border bg-muted/30 p-3 max-w-2xl mx-auto text-left text-xs font-mono space-y-1">
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Audit Correlation ID:</span>
              <span className="text-foreground select-all" data-testid="import-audit-correlation-id">
                {commitResult.audit_correlation_id}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Source Format / Checksum:</span>
              <span className="text-foreground">
                {validationResult.source_format.toUpperCase()} •{' '}
                {validationResult.file_checksum.substring(0, 16)}...
              </span>
            </div>
          </div>

          {/* Generated Asset Codes */}
          {codes.length > 0 && (
            <div className="rounded-lg border border-border bg-card p-3.5 max-w-2xl mx-auto text-left space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Generated Asset Codes ({codes.length.toLocaleString()})
                </span>
                {hasMoreCodes && (
                  <button
                    type="button"
                    onClick={() => setShowAllCodes((prev) => !prev)}
                    className="text-[11px] font-medium text-primary hover:underline"
                  >
                    {showAllCodes ? 'Show fewer' : `Show all ${codes.length.toLocaleString()}`}
                  </button>
                )}
              </div>
              <div
                className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto"
                data-testid="generated-asset-codes-list"
              >
                {displayedCodes.map((code) => (
                  <span
                    key={code}
                    className="rounded border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-foreground"
                  >
                    {code}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Completion Actions (matches ImportStepCommit) */}
        <div className="flex items-center justify-between border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onReset}
            data-testid="import-another-file-btn"
          >
            Import Another File
          </Button>

          <Button
            type="button"
            variant="primary"
            size="sm"
            rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
            onClick={() => navigate('/assets')}
            data-testid="view-assets-btn"
          >
            View Asset Master
          </Button>
        </div>
      </div>
    );
  }

  // ── Pre-Commit Review & Error Recovery ──────────────────────────────────────
  const hasToken = Boolean(validationResult.validation_token);
  const expiryLabel = formatTokenExpiry(validationResult.expires_at);
  const canRetrySameToken = Boolean(commitError?.isRetryableCommitError && hasToken);

  return (
    <div className="space-y-6" data-testid="asset-import-step-commit">
      <div className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
            <Database className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">Confirm Bulk Asset Persistence</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Review the validated parameters before creating these new Assets atomically.
            </p>
          </div>
        </div>

        {/* File & Validation Summary Grid */}
        <div className="rounded-lg border border-border bg-muted/40 p-3.5 text-xs grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="flex justify-between gap-2">
            <span className="text-muted-foreground">Source File:</span>
            <span className="font-medium text-foreground truncate">{selectedFile.name}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-muted-foreground">Format:</span>
            <span className="font-mono uppercase font-semibold text-foreground">
              {validationResult.source_format}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-muted-foreground">Assets to Create:</span>
            <span
              className="font-mono font-bold tabular-nums text-success"
              data-testid="commit-summary-count"
            >
              {validationResult.valid_rows.toLocaleString()} assets
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-muted-foreground">Rows with Warnings:</span>
            <span
              className={`font-mono font-bold tabular-nums ${
                validationResult.warning_rows > 0 ? 'text-warning' : 'text-muted-foreground'
              }`}
              data-testid="commit-summary-warnings"
            >
              {validationResult.warning_rows.toLocaleString()}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-muted-foreground">Checksum (SHA-256):</span>
            <span className="font-mono text-muted-foreground select-all">
              {validationResult.file_checksum.substring(0, 16)}...
            </span>
          </div>
          {expiryLabel && (
            <div className="flex justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <Clock className="h-3 w-3" aria-hidden="true" />
                Token Expires:
              </span>
              <span className="font-mono tabular-nums text-foreground">{expiryLabel}</span>
            </div>
          )}
        </div>

        {/* Security & Atomic Policy Banner */}
        <Alert type="info" title="New Assets Only & Idempotent Transactional Safety">
          <div className="flex items-start gap-2">
            <Lock className="h-4 w-4 text-info shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              This operation creates{' '}
              <strong className="font-mono tabular-nums text-foreground">
                {validationResult.valid_rows.toLocaleString()}
              </strong>{' '}
              new Assets only with auto-generated Asset Codes. Existing Assets are never modified or
              overwritten. If any error occurs, the entire batch rolls back atomically.
            </span>
          </div>
        </Alert>

        {validationResult.warning_rows > 0 && (
          <Alert type="warning" title="Non-Blocking Warnings Present">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {validationResult.warning_rows.toLocaleString()} row(s) triggered non-blocking
                warnings (such as duplicate serial numbers or asset names). Confirm below only if
                you intend to create these new Asset records.
              </span>
            </div>
          </Alert>
        )}

        {/* Commit Error Callouts */}
        {commitError && canRetrySameToken && (
          <Alert
            type="warning"
            title="Connection Interrupted — Safe Retry Available"
            data-testid="commit-retryable-error-alert"
          >
            <div className="space-y-2.5">
              <p>
                {commitError.message} Because commit requests are protected by idempotent replay
                locking, retrying with your current validation session is safe and will never create
                duplicate Assets.
              </p>
              <Button
                type="button"
                variant="warning"
                size="sm"
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => void onCommit()}
                isLoading={isCommitting}
                disabled={isCommitting}
                data-testid="retry-commit-btn"
              >
                {isCommitting ? 'Retrying Commit...' : 'Retry Commit'}
              </Button>
            </div>
          </Alert>
        )}

        {commitError && commitError.isTokenInvalidOrExpired && (
          <Alert
            type="error"
            title="Validation Token Expired or Invalid"
            data-testid="commit-token-error-alert"
          >
            <div className="space-y-2.5">
              <p>
                {commitError.message} Please upload and validate your file again to generate a fresh
                validation session.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<Upload className="h-3.5 w-3.5" />}
                onClick={onReplaceFile}
                data-testid="revalidate-after-token-error-btn"
              >
                Upload &amp; Validate Again
              </Button>
            </div>
          </Alert>
        )}

        {commitError && !canRetrySameToken && !commitError.isTokenInvalidOrExpired && (
          <Alert type="error" title="Commit Failed" data-testid="commit-error-alert">
            <div className="space-y-2.5">
              <p>{commitError.message}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<Upload className="h-3.5 w-3.5" />}
                onClick={onReplaceFile}
              >
                Upload &amp; Validate Again
              </Button>
            </div>
          </Alert>
        )}

        {/* User Confirmation Checkbox */}
        {hasToken && (
          <div className="pt-2 border-t border-border">
            <label className="flex items-start gap-2.5 text-xs text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hasConfirmed}
                onChange={(e) => setHasConfirmed(e.target.checked)}
                disabled={isCommitting}
                className="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary"
                data-testid="asset-import-confirm-checkbox"
              />
              <span>
                I understand that committing creates{' '}
                <strong>{validationResult.valid_rows.toLocaleString()} new Asset(s)</strong> only
                and records an audit trail
                {validationResult.warning_rows > 0
                  ? `, and I have reviewed the ${validationResult.warning_rows.toLocaleString()} warning(s).`
                  : '.'}
              </span>
            </label>
          </div>
        )}
      </div>

      {/* ── Step Footer Actions ───────────────────────────────────────────────── */}
      <div className="flex items-center justify-between border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}
          onClick={onBackToValidate}
          disabled={isCommitting}
          data-testid="back-to-preview-btn"
        >
          Back to Validation
        </Button>

        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={() => void onCommit()}
          disabled={!hasConfirmed || isCommitting || !hasToken}
          isLoading={isCommitting}
          data-testid="commit-asset-import-btn"
        >
          {isCommitting ? 'Committing Import...' : 'Commit Import'}
        </Button>
      </div>
    </div>
  );
};

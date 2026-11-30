/**
 * Step 3: Atomic Commit and Completion.
 * Final confirmation, submission of the signed single-use validation token,
 * replay protection handling, and commit summary display.
 */

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  ExternalLink,
  Lock,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/feedback/Alert';
import type {
  ImportCommitResponse,
  ImportDryRunResponse,
} from '@/features/locations/types/location.types';

export interface ImportStepCommitProps {
  selectedFile: File;
  dryRunResult: ImportDryRunResponse;
  commitResult: ImportCommitResponse | null;
  isCommitting: boolean;
  commitError: Error | null;
  onCommit: () => Promise<void>;
  onBackToValidate: () => void;
  onRevalidate: () => void;
  onReset: () => void;
}

export const ImportStepCommit: React.FC<ImportStepCommitProps> = ({
  selectedFile,
  dryRunResult,
  commitResult,
  isCommitting,
  commitError,
  onCommit,
  onBackToValidate,
  onRevalidate,
  onReset,
}) => {
  const navigate = useNavigate();
  const [hasConfirmed, setHasConfirmed] = useState(false);

  // Fresh confirmation required: reset confirmation checkbox whenever validation token is cleared
  useEffect(() => {
    if (!dryRunResult.validation_token && !commitResult) {
      setHasConfirmed(false);
    }
  }, [dryRunResult.validation_token, commitResult]);

  // If already committed successfully
  if (commitResult) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-success/30 bg-success/5 p-6 text-center space-y-4">
          <div className="h-14 w-14 rounded-full bg-success/15 flex items-center justify-center text-success mx-auto">
            <CheckCircle2 className="h-8 w-8" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-foreground">
              Bulk Import Successfully Committed
            </h3>
            <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
              All locations have been created in deterministic topological order and persisted to the database.
            </p>
          </div>

          {/* Results Summary Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-2xl mx-auto pt-2">
            <div className="rounded-lg border border-border bg-card p-3 text-center">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase">
                Created Locations
              </span>
              <div className="text-xl font-bold font-mono text-success mt-1" data-testid="created-locations-count">
                {commitResult.created_locations}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-card p-3 text-center">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase">
                Root Nodes
              </span>
              <div className="text-xl font-bold font-mono text-foreground mt-1">
                {commitResult.root_locations}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-card p-3 text-center">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase">
                Child Nodes
              </span>
              <div className="text-xl font-bold font-mono text-foreground mt-1">
                {commitResult.child_locations}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-card p-3 text-center">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase">
                Total Rows
              </span>
              <div className="text-xl font-bold font-mono text-foreground mt-1">
                {commitResult.total_rows}
              </div>
            </div>
          </div>

          {/* Audit Metadata */}
          <div className="rounded-lg border border-border bg-muted/30 p-3 max-w-2xl mx-auto text-left text-xs font-mono space-y-1">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Import Batch ID:</span>
              <span className="text-foreground select-all">{commitResult.import_batch_id}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Audit Correlation ID:</span>
              <span className="text-foreground select-all">{commitResult.audit_correlation_id}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Source Format / Checksum:</span>
              <span className="text-foreground">
                {commitResult.source_format.toUpperCase()} • {commitResult.file_checksum.substring(0, 16)}...
              </span>
            </div>
          </div>
        </div>

        {/* Completion Actions */}
        <div className="flex items-center justify-between border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onReset}
          >
            Import Another File
          </Button>

          <Button
            type="button"
            variant="primary"
            size="sm"
            rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
            onClick={() => navigate('/locations')}
            data-testid="view-locations-btn"
          >
            View Locations Directory
          </Button>
        </div>
      </div>
    );
  }

  // Pre-commit or commit error state
  const isExpiredOrReplayed =
    commitError &&
    (commitError.message.includes('409') ||
      commitError.message.toLowerCase().includes('expired') ||
      commitError.message.toLowerCase().includes('consumed') ||
      commitError.message.toLowerCase().includes('token'));

  return (
    <div className="space-y-6">
      {/* ── 1. Pre-Commit Review Card ───────────────────────────────────────────── */}
      <div className="rounded-xl border border-border bg-card p-5 shadow-card space-y-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">
              Confirm Bulk Location Persistence
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Review the validated parameters before executing atomic database persistence.
            </p>
          </div>
        </div>

        {/* File and Validation Summary Grid */}
        <div className="rounded-lg border border-border bg-muted/40 p-3.5 text-xs grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Source File:</span>
            <span className="font-medium text-foreground">{selectedFile.name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Format:</span>
            <span className="font-mono uppercase font-semibold text-foreground">
              {dryRunResult.source_format}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Locations to Create:</span>
            <span className="font-mono font-bold text-success">
              {dryRunResult.total_valid_rows} locations
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Checksum (SHA-256):</span>
            <span className="font-mono text-muted-foreground select-all">
              {dryRunResult.file_checksum.substring(0, 16)}...
            </span>
          </div>
        </div>

        {/* Security and Atomic Policy Banner */}
        <Alert
          type="info"
          title="Single-Use Replay Protection & Transactional Safety"
        >
          <div className="flex items-start gap-2">
            <Lock className="h-4 w-4 text-info shrink-0 mt-0.5" />
            <span>
              The signed validation token is single-use and valid for a short window. Once submitted,
              all {dryRunResult.total_valid_rows} locations will be created atomically. If any error
              occurs, the entire batch is rolled back with zero orphaned records.
            </span>
          </div>
        </Alert>

        {/* Error Callout */}
        {commitError && (
          <Alert
            type="error"
            title={
              isExpiredOrReplayed
                ? 'Validation Token Expired or Already Consumed'
                : 'Commit Outcome Unconfirmed / Failed'
            }
          >
            <div className="space-y-2">
              <p>
                {isExpiredOrReplayed
                  ? 'The validation token has expired or has already been used by another session. For security, re-validation is required before attempting another commit.'
                  : `The commit request encountered an error (${commitError.message || 'Network interruption or timeout'}). Because the transaction outcome cannot be established, the validation token has been invalidated. A fresh backend validation and review is required before committing.`}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={onRevalidate}
              >
                Re-run Validation Now
              </Button>
            </div>
          </Alert>
        )}

        {/* User Confirmation Checkbox */}
        <div className="pt-2 border-t border-border">
          <label className="flex items-start gap-2.5 text-xs text-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={hasConfirmed}
              onChange={(e) => setHasConfirmed(e.target.checked)}
              disabled={isCommitting}
              className="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary"
              data-testid="commit-confirm-checkbox"
            />
            <span>
              I understand that committing will persist {dryRunResult.total_valid_rows} locations
              and trigger audit logs. I confirm that I am ready to commit this batch.
            </span>
          </label>
        </div>
      </div>

      {/* ── 2. Step Footer Actions ──────────────────────────────────────────────── */}
      <div className="flex items-center justify-between border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}
          onClick={onBackToValidate}
          disabled={isCommitting}
        >
          Back to Validation
        </Button>

        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={onCommit}
          disabled={!hasConfirmed || isCommitting || !dryRunResult.validation_token}
          isLoading={isCommitting}
          data-testid="commit-import-btn"
        >
          {isCommitting ? 'Committing Import...' : 'Commit Import'}
        </Button>
      </div>
    </div>
  );
};

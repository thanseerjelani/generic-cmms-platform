/**
 * LocationSubtreeActionDialog Component.
 * Implements the two-step subtree lifecycle workflow:
 * Step 1: Subtree Dry-Run Preview (discovers nodes, identifies blockers, generates deterministic snapshot hash).
 * Step 2: Explicit Confirmation & Atomic Execution (passes expected_root_version, snapshot_hash, confirm: true).
 *
 * Safety & Concurrency Guards:
 * - Requires dry-run prior to execution.
 * - Prevents execution if can_execute is false or blockers exist.
 * - On 409 conflict or snapshot mismatch, discards preview and mandates fresh dry-run.
 * - Preserves backend atomicity and error envelopes.
 */

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/feedback/Alert';
import {
  useSubtreeDryRunMutation,
  useSubtreeExecuteMutation,
  type SubtreeOperationType,
} from '@/features/locations/hooks/useSubtreeActionMutation';
import type {
  LocationDetail,
  SubtreeDryRunOut,
  SubtreeExecuteOut,
} from '@/features/locations/types/location.types';

export interface LocationSubtreeActionDialogProps {
  isOpen: boolean;
  onClose: () => void;
  location: LocationDetail | null;
  operation: SubtreeOperationType;
  onSuccess?: (result: SubtreeExecuteOut) => void;
}

export const LocationSubtreeActionDialog: React.FC<LocationSubtreeActionDialogProps> = ({
  isOpen,
  onClose,
  location,
  operation,
  onSuccess,
}) => {
  const [dryRunData, setDryRunData] = useState<SubtreeDryRunOut | null>(null);
  const [reason, setReason] = useState('');
  const [executionError, setExecutionError] = useState<string | null>(null);

  const isDeactivate = operation === 'DEACTIVATE_SUBTREE';
  const operationLabel = isDeactivate ? 'Subtree Deactivation' : 'Subtree Archival';

  // 1. Dry Run Mutation
  const dryRunMutation = useSubtreeDryRunMutation({
    onSuccess: (data) => {
      setDryRunData(data);
      setExecutionError(null);
    },
    onError: (err) => {
      setDryRunData(null);
      if (axios.isAxiosError(err)) {
        setExecutionError(
          err.response?.data?.message ||
            err.response?.data?.detail ||
            'Failed to execute subtree dry-run analysis.',
        );
      } else {
        setExecutionError(err.message || 'An unexpected error occurred during dry-run.');
      }
    },
  });

  // 2. Execution Mutation
  const executeMutation = useSubtreeExecuteMutation({
    onSuccess: (data) => {
      onSuccess?.(data);
      handleClose();
    },
    onError: (err) => {
      // Discard preview on conflict or failure so user cannot re-submit stale snapshot
      setDryRunData(null);
      if (axios.isAxiosError(err)) {
        const errorData = err.response?.data as
          | { detail?: string; error_code?: string; message?: string }
          | undefined;
        const msg = errorData?.message || errorData?.detail;
        if (err.response?.status === 409) {
          setExecutionError(
            `Concurrency conflict: ${msg || 'The subtree hierarchy or state changed since preview. A fresh dry-run preview is required.'}`,
          );
        } else if (err.response?.status === 403) {
          setExecutionError(
            'Permission denied: You do not have authorization to execute this subtree transition.',
          );
        } else {
          setExecutionError(msg || 'Failed to execute atomic subtree transition.');
        }
      } else {
        setExecutionError(err.message || 'An unexpected error occurred during execution.');
      }
    },
  });

  // Automatically trigger dry-run on initial dialog opening
  useEffect(() => {
    if (isOpen && location) {
      setReason('');
      setExecutionError(null);
      dryRunMutation.mutate({
        locationId: location.id,
        operation,
      });
    } else {
      setDryRunData(null);
      setReason('');
      setExecutionError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, location?.id, operation]);

  if (!location) {
    return null;
  }

  const handleClose = () => {
    if (!executeMutation.isPending && !dryRunMutation.isPending) {
      setDryRunData(null);
      setReason('');
      setExecutionError(null);
      onClose();
    }
  };

  const handleRefreshDryRun = () => {
    setExecutionError(null);
    dryRunMutation.mutate({
      locationId: location.id,
      operation,
    });
  };

  const handleExecute = async () => {
    if (!dryRunData || !dryRunData.can_execute) return;

    try {
      await executeMutation.mutateAsync({
        locationId: location.id,
        operation,
        payload: {
          expected_root_version: dryRunData.current_root_version,
          snapshot_hash: dryRunData.snapshot_hash,
          confirm: true,
          reason: reason.trim() || undefined,
        },
      });
    } catch {
      // Error state is handled in mutation onError callback
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      className="max-w-3xl"
      data-testid="location-subtree-action-dialog"
    >
      <div className="space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <GitBranch className="h-5 w-5 text-primary shrink-0" />
            <div>
              <h2 className="text-base font-bold text-foreground">
                {operationLabel}: {location.name}
              </h2>
              <p className="text-xs text-muted-foreground font-mono">
                Root: {location.location_code} | v{location.version}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={executeMutation.isPending || dryRunMutation.isPending}
            className="text-muted-foreground hover:text-foreground p-1 rounded-md transition-colors disabled:opacity-50"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Loading State during Dry-Run */}
        {dryRunMutation.isPending && (
          <div className="py-12 text-center text-xs text-muted-foreground flex flex-col items-center justify-center gap-3">
            <RefreshCw className="h-6 w-6 animate-spin text-primary" />
            <span className="font-medium">
              Discovering subtree hierarchy and evaluating blockers...
            </span>
          </div>
        )}

        {/* Execution Error Banner */}
        {executionError && (
          <Alert
            type="error"
            title="Subtree Operation Error"
            data-testid="subtree-error-alert"
          >
            <div className="space-y-2">
              <p>{executionError}</p>
              {!dryRunData && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleRefreshDryRun}
                  leftIcon={<RefreshCw className="h-3 w-3" />}
                  className="mt-1"
                >
                  Run Fresh Dry-Run Preview
                </Button>
              )}
            </div>
          </Alert>
        )}

        {/* Dry-Run Results Preview */}
        {dryRunData && !dryRunMutation.isPending && (
          <div className="space-y-4">
            {/* Status & Eligibility Banner */}
            {dryRunData.can_execute ? (
              <div className="rounded-md border border-success/30 bg-success/10 p-3 text-xs text-success flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-success mt-0.5" />
                <div>
                  <span className="font-semibold">Subtree Verified: </span>
                  All {dryRunData.total_nodes_discovered} nodes in the hierarchy meet the
                  validation rules and are eligible for atomic execution.
                </div>
              </div>
            ) : (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
                <XCircle className="h-4 w-4 shrink-0 text-destructive mt-0.5" />
                <div>
                  <span className="font-semibold">Execution Blocked: </span>
                  {dryRunData.total_blockers} blocking condition(s) detected. Subtree
                  transitions cannot proceed while blockers exist.
                </div>
              </div>
            )}

            {/* Metrics Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="rounded-md border border-border bg-muted/40 p-2.5 text-center">
                <div className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider">
                  Discovered Nodes
                </div>
                <div className="text-lg font-mono font-bold text-foreground mt-0.5">
                  {dryRunData.total_nodes_discovered}
                </div>
              </div>
              <div className="rounded-md border border-border bg-muted/40 p-2.5 text-center">
                <div className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider">
                  Will Change
                </div>
                <div className="text-lg font-mono font-bold text-primary mt-0.5">
                  {dryRunData.total_nodes_to_change}
                </div>
              </div>
              <div className="rounded-md border border-border bg-muted/40 p-2.5 text-center">
                <div className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider">
                  Unchanged
                </div>
                <div className="text-lg font-mono font-bold text-muted-foreground mt-0.5">
                  {dryRunData.total_nodes_unchanged}
                </div>
              </div>
              <div className="rounded-md border border-border bg-muted/40 p-2.5 text-center">
                <div className="text-muted-foreground text-[10px] uppercase font-bold tracking-wider">
                  Blockers
                </div>
                <div
                  className={`text-lg font-mono font-bold mt-0.5 ${
                    dryRunData.total_blockers > 0
                      ? 'text-destructive'
                      : 'text-success'
                  }`}
                >
                  {dryRunData.total_blockers}
                </div>
              </div>
            </div>

            {/* Snapshot metadata */}
            <div className="rounded-md border border-border bg-muted/20 p-2.5 text-[11px] font-mono text-muted-foreground space-y-1">
              <div className="flex justify-between items-center">
                <span>Snapshot Hash:</span>
                <span className="text-foreground select-all truncate max-w-[340px]">
                  {dryRunData.snapshot_hash}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span>Expected Root Version:</span>
                <span className="text-foreground">v{dryRunData.current_root_version}</span>
              </div>
            </div>

            {/* Nodes Breakdown Table */}
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-foreground">
                Affected Hierarchy Nodes ({dryRunData.nodes.length})
              </div>
              <div className="max-h-48 overflow-y-auto rounded-md border border-border text-xs">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-muted/70 text-muted-foreground text-[10px] uppercase sticky top-0 border-b border-border">
                    <tr>
                      <th className="py-1.5 px-2.5">Location</th>
                      <th className="py-1.5 px-2.5">Depth / Type</th>
                      <th className="py-1.5 px-2.5">Transition</th>
                      <th className="py-1.5 px-2.5 text-right">Status / Blocker</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {dryRunData.nodes.map((node) => {
                      const hasBlockers = node.blockers && node.blockers.length > 0;
                      return (
                        <tr
                          key={node.id}
                          className={`hover:bg-muted/30 transition-colors ${
                            hasBlockers ? 'bg-destructive/5' : ''
                          }`}
                        >
                          <td className="py-1.5 px-2.5 font-medium text-foreground">
                            <div className="truncate max-w-[200px]" title={node.name}>
                              {node.name}
                            </div>
                            <div className="font-mono text-[10px] text-muted-foreground">
                              {node.location_code}
                            </div>
                          </td>
                          <td className="py-1.5 px-2.5 font-mono text-[11px] text-muted-foreground">
                            L{node.depth} · {node.location_type_code}
                          </td>
                          <td className="py-1.5 px-2.5 text-[11px]">
                            {node.will_change ? (
                              <span className="text-foreground">
                                <span className="font-mono uppercase">{node.current_status}</span>
                                {' → '}
                                <span className="font-mono font-semibold uppercase text-primary">
                                  {node.proposed_status}
                                </span>
                              </span>
                            ) : (
                              <span className="text-muted-foreground font-mono uppercase">
                                {node.current_status} (unchanged)
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 text-right">
                            {hasBlockers ? (
                              <span
                                className="inline-flex items-center gap-1 text-[10px] font-semibold text-destructive"
                                title={node.blockers.map((b) => b.message).join(' | ')}
                              >
                                <AlertTriangle className="h-3 w-3" />
                                {node.blockers[0].blocker_code}
                              </span>
                            ) : node.will_change ? (
                              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                                Will Change
                              </span>
                            ) : (
                              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                No Change
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Audit Reason Input (Optional) */}
            {dryRunData.can_execute && (
              <div className="space-y-1">
                <label
                  htmlFor="subtree-reason"
                  className="block text-xs font-medium text-foreground"
                >
                  Audit Reason (Optional, max 500 characters)
                </label>
                <textarea
                  id="subtree-reason"
                  data-testid="subtree-reason-input"
                  value={reason}
                  onChange={(e) => setReason(e.target.value.slice(0, 500))}
                  placeholder={`Reason for ${operationLabel.toLowerCase()}...`}
                  disabled={executeMutation.isPending}
                  rows={2}
                  className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                />
              </div>
            )}
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-border pt-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleRefreshDryRun}
            disabled={executeMutation.isPending || dryRunMutation.isPending}
            leftIcon={<RefreshCw className="h-3 w-3" />}
          >
            Re-run Dry-Run
          </Button>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleClose}
              disabled={executeMutation.isPending}
            >
              Cancel
            </Button>

            <Button
              variant={isDeactivate ? 'primary' : 'destructive'}
              size="sm"
              onClick={handleExecute}
              disabled={
                !dryRunData ||
                !dryRunData.can_execute ||
                dryRunMutation.isPending ||
                executeMutation.isPending
              }
              isLoading={executeMutation.isPending}
              data-testid="subtree-confirm-execute-btn"
            >
              Confirm &amp; Execute
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};

/**
 * ChangeStatusModal — Accessible dialog for executing operational status transitions (Scope C).
 * Invokes dedicated POST /api/v1/assets/{id}/status endpoint with optional audit reason.
 */

import React, { useEffect, useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { AssetStatusBadge } from '@/features/assets/components/AssetStatusBadge';
import { ASSET_STATUS_OPTIONS, extractApiErrorMessage } from '@/features/assets/utils/asset-view.utils';
import type { AssetDetail, AssetStatus } from '@/features/assets/types/asset.types';

export interface ChangeStatusModalProps {
  isOpen: boolean;
  onClose: () => void;
  asset: AssetDetail | null;
  isSubmitting: boolean;
  onSubmit: (newStatus: AssetStatus, reason: string | null) => Promise<void>;
}

export const ChangeStatusModal: React.FC<ChangeStatusModalProps> = ({
  isOpen,
  onClose,
  asset,
  isSubmitting,
  onSubmit,
}) => {
  const [selectedStatus, setSelectedStatus] = useState<AssetStatus>('ACTIVE');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (asset) {
      setSelectedStatus(asset.status);
      setReason('');
      setError(null);
    }
  }, [asset, isOpen]);

  if (!asset) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedStatus === asset.status) {
      setError('Please select a different status to perform a transition.');
      return;
    }
    setError(null);
    try {
      await onSubmit(selectedStatus, reason.trim() || null);
      onClose();
    } catch (err) {
      setError(extractApiErrorMessage(err));
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      data-testid="change-status-modal"
      className="max-w-md"
    >
      <div className="flex items-center justify-between border-b border-border pb-3">
        <h2 className="font-display text-base font-bold text-foreground">
          Change Operational Status
        </h2>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        {error && (
          <Alert type="error" data-testid="change-status-error">
            {error}
          </Alert>
        )}

        <div className="rounded-md border border-border bg-muted/30 p-3 text-xs space-y-1">
          <div className="font-semibold text-foreground">{asset.name}</div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-muted-foreground">{asset.asset_code}</span>
            <span className="text-muted-foreground">· Current:</span>
            <AssetStatusBadge status={asset.status} />
          </div>
        </div>

        {/* Status Radio / Select Options */}
        <div className="space-y-2">
          <label
            htmlFor="new-status-select"
            className="block text-xs font-semibold text-foreground"
          >
            New Status <span className="text-destructive">*</span>
          </label>
          <select
            id="new-status-select"
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value as AssetStatus)}
            disabled={isSubmitting}
            data-testid="status-change-select"
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {ASSET_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Transition Reason */}
        <div className="space-y-1.5">
          <label
            htmlFor="status-reason-input"
            className="block text-xs font-medium text-foreground"
          >
            Transition Reason (Optional)
          </label>
          <textarea
            id="status-reason-input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={isSubmitting}
            placeholder="e.g. Scheduled quarterly overhaul, electrical fault investigation"
            rows={3}
            data-testid="status-change-reason"
            className="w-full rounded-md border border-input bg-background p-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={isSubmitting}
            data-testid="change-status-cancel-btn"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            isLoading={isSubmitting}
            leftIcon={<ArrowRightLeft className="h-3.5 w-3.5" />}
            data-testid="change-status-submit-btn"
          >
            Confirm Transition
          </Button>
        </div>
      </form>
    </Modal>
  );
};

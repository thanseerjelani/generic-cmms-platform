/**
 * LocationLifecycleDialog Component.
 * Supports individual Location lifecycle mutations:
 * - DEACTIVATE (ACTIVE -> INACTIVE)
 * - REACTIVATE (INACTIVE -> ACTIVE)
 * - ARCHIVE (INACTIVE -> ARCHIVED)
 *
 * Enforces:
 * - Authoritative current version in optimistic concurrency payload.
 * - Clear explanation of state transitions and dependency restrictions.
 * - Display of backend blockers (LOCATION_HAS_ACTIVE_CHILDREN, PARENT_NOT_ACTIVE, etc.).
 * - Prevention of duplicate or silent retries.
 */

import React, { useState } from 'react';
import axios from 'axios';
import { ConfirmDialog, type ConfirmVariant } from '@/components/ui/ConfirmDialog';
import { Alert } from '@/components/feedback/Alert';
import { useLocationLifecycleMutation } from '@/features/locations/hooks/useLocationLifecycleMutation';
import type {
  LocationDetail,
  LocationLifecycleAction,
} from '@/features/locations/types/location.types';

export interface LocationLifecycleDialogProps {
  isOpen: boolean;
  onClose: () => void;
  location: LocationDetail | null;
  action: LocationLifecycleAction;
  onSuccess?: (updated: LocationDetail) => void;
}

export const LocationLifecycleDialog: React.FC<LocationLifecycleDialogProps> = ({
  isOpen,
  onClose,
  location,
  action,
  onSuccess,
}) => {
  const [reason, setReason] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mutation = useLocationLifecycleMutation({
    onSuccess: (data) => {
      setReason('');
      setErrorMessage(null);
      onSuccess?.(data);
      onClose();
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        const errorData = err.response?.data as
          | { detail?: string; error_code?: string; message?: string }
          | undefined;

        const errorCode = errorData?.error_code;
        const serverMsg = errorData?.message || errorData?.detail;

        if (errorCode === 'LOCATION_HAS_ACTIVE_CHILDREN') {
          setErrorMessage(
            'Cannot deactivate this location because active child locations exist. Deactivate all child locations first or use Subtree Deactivation.',
          );
        } else if (errorCode === 'PARENT_NOT_ACTIVE') {
          setErrorMessage(
            'Cannot reactivate this location because its parent location is not active. The parent location must be reactivated first.',
          );
        } else if (errorCode === 'CHILDREN_NOT_ARCHIVED') {
          setErrorMessage(
            'Cannot archive this location because some child locations are not archived. All child locations must be archived first or use Subtree Archival.',
          );
        } else if (errorCode === 'LOCATION_BLOCKED_BY_DEPENDENCIES') {
          setErrorMessage(
            serverMsg ||
              'Cannot transition location lifecycle state because active operational dependencies block it.',
          );
        } else if (err.response?.status === 409) {
          setErrorMessage(
            serverMsg ||
              'A concurrency conflict occurred. The location was modified by another user or process. Please close this dialog, refresh, and try again.',
          );
        } else {
          setErrorMessage(
            serverMsg ||
              (err.response?.status === 403
                ? 'Permission denied: You do not have authorization to perform this lifecycle transition.'
                : 'Failed to perform lifecycle transition.'),
          );
        }
      } else {
        setErrorMessage(err.message || 'An unexpected error occurred.');
      }
    },
  });

  if (!location) {
    return null;
  }

  const handleClose = () => {
    if (!mutation.isPending) {
      setReason('');
      setErrorMessage(null);
      onClose();
    }
  };

  const handleConfirm = async () => {
    setErrorMessage(null);
    let payload;
    if (action === 'DEACTIVATE') {
      payload = {
        version: location.version,
        reason: reason.trim() || undefined,
      };
    } else if (action === 'REACTIVATE') {
      payload = {
        version: location.version,
      };
    } else {
      // ARCHIVE
      payload = {
        version: location.version,
        reason: reason.trim() || undefined,
      };
    }

    try {
      await mutation.mutateAsync({
        locationId: location.id,
        action,
        payload,
      });
    } catch {
      // Error state is handled in mutation onError callback
    }
  };

  // Operation specific configurations
  let title = '';
  let description = '';
  let confirmText = '';
  let variant: ConfirmVariant = 'primary';
  const showReasonInput = action === 'DEACTIVATE' || action === 'ARCHIVE';

  if (action === 'DEACTIVATE') {
    title = `Deactivate Location: ${location.name}`;
    description =
      'Transition this location from ACTIVE to INACTIVE. Inactive locations cannot be selected for new maintenance operations. Active direct children or registered dependencies will block deactivation.';
    confirmText = 'Deactivate Location';
    variant = 'warning';
  } else if (action === 'REACTIVATE') {
    title = `Reactivate Location: ${location.name}`;
    description =
      'Transition this location from INACTIVE to ACTIVE. The parent location must be ACTIVE for reactivation to proceed.';
    confirmText = 'Reactivate Location';
    variant = 'primary';
  } else if (action === 'ARCHIVE') {
    title = `Archive Location: ${location.name}`;
    description =
      'Permanently archive this location. All child locations must already be archived. Historical records and audit data are preserved (no hard deletion).';
    confirmText = 'Archive Location';
    variant = 'destructive';
  }

  return (
    <ConfirmDialog
      isOpen={isOpen}
      onClose={handleClose}
      onConfirm={handleConfirm}
      title={title}
      description={description}
      variant={variant}
      confirmText={confirmText}
      cancelText="Cancel"
      isLoading={mutation.isPending}
      data-testid="location-lifecycle-dialog"
    >
      <div className="space-y-4 pt-2">
        {/* Metadata summary */}
        <div className="rounded-md border border-border bg-muted/40 p-3 text-xs space-y-1">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Location Code:</span>
            <span className="font-mono font-semibold text-foreground">
              {location.location_code}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Current Status:</span>
            <span className="font-mono font-semibold uppercase text-foreground">
              {location.status}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Authoritative Version:</span>
            <span className="font-mono text-foreground">v{location.version}</span>
          </div>
        </div>

        {/* Reason field for Deactivate / Archive */}
        {showReasonInput && (
          <div className="space-y-1">
            <label
              htmlFor="lifecycle-reason"
              className="block text-xs font-medium text-foreground"
            >
              Reason (Optional, max 500 characters)
            </label>
            <textarea
              id="lifecycle-reason"
              data-testid="lifecycle-reason-input"
              value={reason}
              onChange={(e) => setReason(e.target.value.slice(0, 500))}
              placeholder={`Enter reason for ${action.toLowerCase()}...`}
              disabled={mutation.isPending}
              rows={3}
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
            />
            <div className="text-right text-[10px] text-muted-foreground font-mono">
              {reason.length}/500
            </div>
          </div>
        )}

        {/* Blocker or Error banner */}
        {errorMessage && (
          <Alert
            type="error"
            title="Lifecycle Operation Blocked"
            data-testid="lifecycle-error-alert"
          >
            {errorMessage}
          </Alert>
        )}
      </div>
    </ConfirmDialog>
  );
};

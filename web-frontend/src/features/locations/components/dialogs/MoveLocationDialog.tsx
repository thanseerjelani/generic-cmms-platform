/**
 * MoveLocationDialog Component.
 * Modal workflow for reparenting a Location with:
 * - Fresh authoritative Location detail & version retrieval (stale list-row version is never used)
 * - Current parent vs Proposed parent summary
 * - Dynamic transition checking using backend Location Types matrix
 * - Cycle prevention (disallowing self or known descendants as target)
 * - Version-based optimistic concurrency protection (HTTP 409 handling with explicit re-confirmation)
 * - Confirmation workflow before execution
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, FolderTree, RefreshCw, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/feedback/Alert';
import { LocationPicker } from '@/features/locations/components/LocationPicker';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import { useLocationTreeQuery } from '@/features/locations/hooks/useLocationTreeQuery';
import { useLocationTypesQuery } from '@/features/locations/hooks/useLocationTypesQuery';
import { useMoveLocationMutation } from '@/features/locations/hooks/useMoveLocationMutation';
import type { LocationDetail, LocationSummary, LocationTreeNode } from '@/features/locations/types/location.types';

export interface MoveLocationDialogProps {
  isOpen: boolean;
  onClose: () => void;
  location: LocationSummary | LocationDetail | null;
  onSuccess?: () => void;
}

export const MoveLocationDialog: React.FC<MoveLocationDialogProps> = ({
  isOpen,
  onClose,
  location,
  onSuccess,
}) => {
  const queryClient = useQueryClient();

  // Monotonic generation counter and active location ID for dialog opening sessions
  const openingSeqRef = useRef(0);
  const activeLocationIdRef = useRef<string | null>(null);

  // Authoritative detail strictly verified for the current dialog opening
  const [authoritativeDetail, setAuthoritativeDetail] = useState<LocationDetail | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<unknown | null>(null);

  const [selectedNewParent, setSelectedNewParent] = useState<{
    id: string;
    name: string;
    location_code: string;
    type_code: string;
  } | null>(null);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [is409Conflict, setIs409Conflict] = useState(false);

  // Authoritative fetch strictly scoped to a single dialog opening session
  const fetchAuthoritativeDetail = useCallback(
    async (locationId: string, openingId: number) => {
      setIsDetailLoading(true);
      setDetailError(null);

      try {
        const detail = await locationsApi.getLocationDetail(locationId);
        // Guard: Only accept response if this opening session is still current and matching
        if (
          openingSeqRef.current === openingId &&
          activeLocationIdRef.current === locationId
        ) {
          setAuthoritativeDetail(detail);
          setIsDetailLoading(false);
          setDetailError(null);
          // Sync with TanStack Query cache so other components stay fresh
          queryClient.setQueryData(locationKeys.detail(locationId), detail);
        }
      } catch (err: unknown) {
        if (
          openingSeqRef.current === openingId &&
          activeLocationIdRef.current === locationId
        ) {
          setAuthoritativeDetail(null);
          setIsDetailLoading(false);
          setDetailError(err);
        }
      }
    },
    [queryClient],
  );

  // Lifecycle: Invalidate on close, initiate fresh generation on open or location change
  useEffect(() => {
    if (!isOpen || !location?.id) {
      openingSeqRef.current += 1;
      activeLocationIdRef.current = null;
      setAuthoritativeDetail(null);
      setIsDetailLoading(false);
      setDetailError(null);
      setSelectedNewParent(null);
      setErrorMsg(null);
      setIs409Conflict(false);
      setIsPickerOpen(false);
      return;
    }

    const currentOpeningId = ++openingSeqRef.current;
    activeLocationIdRef.current = location.id;

    // Immediately reset state so prior cached details cannot authorize this opening
    setAuthoritativeDetail(null);
    setSelectedNewParent(null);
    setErrorMsg(null);
    setIs409Conflict(false);
    setIsPickerOpen(false);

    void fetchAuthoritativeDetail(location.id, currentOpeningId);

    return () => {
      openingSeqRef.current += 1;
    };
  }, [isOpen, location?.id, fetchAuthoritativeDetail]);

  const isDetailBusy = isDetailLoading || !authoritativeDetail;

  // Extract structured detail error messages
  const detailErrorStatus = (detailError as { response?: { status?: number } })?.response?.status;
  const detailErrorMessage = useMemo(() => {
    if (!detailError) return null;
    if (detailErrorStatus === 403) {
      return 'Permission Denied: You do not have permission to view this location details (locations.read required).';
    }
    if (detailErrorStatus === 404) {
      return 'Location Not Found: This location may have been deleted or archived by another process.';
    }
    return (
      (detailError as { response?: { data?: { message?: string; detail?: string } } })?.response?.data?.message ||
      (detailError as { message?: string })?.message ||
      'Failed to load current location details. Please check your network connection.'
    );
  }, [detailError, detailErrorStatus]);

  // Load tree to find source location's descendants for client-side cycle warning
  const { data: treeData } = useLocationTreeQuery({
    params: { max_depth: 10 },
    enabled: isOpen,
  });

  // Load location types catalogue for transition rules
  const { data: locationTypes } = useLocationTypesQuery();

  const activeLocation = authoritativeDetail ?? location;

  // Find source location's type object
  const sourceType = useMemo(
    () => locationTypes?.find((t) => t.id === activeLocation?.location_type_id),
    [locationTypes, activeLocation?.location_type_id],
  );

  // Allowed parent types for this source location's type
  const allowedParentTypeIds = useMemo(() => {
    if (!sourceType || !locationTypes) return null;
    return locationTypes
      .filter((t) => t.allowed_child_type_ids.includes(sourceType.id))
      .map((t) => t.id);
  }, [locationTypes, sourceType]);

  const allowRootSelection = sourceType?.is_root_type ?? false;

  // Build a set of disallowed target IDs: source location itself + all known descendants in loaded tree
  const disallowedLocationIds = useMemo(() => {
    const disallowed = new Set<string>();
    if (!location) return disallowed;
    disallowed.add(location.id);

    function findAndAddDescendants(nodes: LocationTreeNode[]) {
      for (const node of nodes) {
        if (node.id === location?.id) {
          function addChildren(childList: LocationTreeNode[]) {
            for (const child of childList) {
              disallowed.add(child.id);
              if (child.children) {
                addChildren(child.children);
              }
            }
          }
          if (node.children) {
            addChildren(node.children);
          }
          return true;
        }
        if (node.children && findAndAddDescendants(node.children)) {
          return true;
        }
      }
      return false;
    }

    if (treeData) {
      findAndAddDescendants(treeData);
    }
    return disallowed;
  }, [location, treeData]);

  const { mutateAsync: moveLocation, isPending: isSubmitting } =
    useMoveLocationMutation({
      onSuccess: () => {
        onSuccess?.();
        onClose();
      },
      onError: (err: unknown) => {
        const errorObj = err as {
          response?: {
            status?: number;
            data?: { message?: string; detail?: string };
          };
          message?: string;
        };

        if (errorObj.response?.status === 409) {
          setIs409Conflict(true);
          setErrorMsg(
            'Concurrency Conflict: This location or its target parent was updated by another process. Please reload the current state and confirm your reparenting decision.',
          );
        } else {
          setIs409Conflict(false);
          setErrorMsg(
            errorObj.response?.data?.message ||
            errorObj.response?.data?.detail ||
            errorObj.message ||
            'Failed to move location. Please try again.',
          );
        }
      },
    });

  const handleConfirmMove = async () => {
    if (!location) return;

    // Strict safety check: Never proceed without fresh authoritative detail
    if (!authoritativeDetail) {
      setErrorMsg('Cannot reparent: authoritative location state has not loaded.');
      return;
    }

    setErrorMsg(null);
    setIs409Conflict(false);

    // No-op check evaluated against authoritative fresh server state
    if (
      (selectedNewParent === null && authoritativeDetail.parent_location_id === null) ||
      (selectedNewParent !== null && selectedNewParent.id === authoritativeDetail.parent_location_id)
    ) {
      onClose();
      return;
    }

    try {
      await moveLocation({
        locationId: location.id,
        payload: {
          // Strictly uses only the freshly fetched detail version for this opening
          version: authoritativeDetail.version,
          new_parent_location_id: selectedNewParent ? selectedNewParent.id : null,
        },
      });
    } catch {
      // Error is caught and surfaced via useMoveLocationMutation's onError callback
    }
  };

  const handleReloadFreshState = () => {
    if (!location?.id) return;
    setErrorMsg(null);
    setIs409Conflict(false);
    const currentOpeningId = ++openingSeqRef.current;
    activeLocationIdRef.current = location.id;
    setAuthoritativeDetail(null);
    void fetchAuthoritativeDetail(location.id, currentOpeningId);
  };

  const handleRetryDetail = () => {
    if (!location?.id) return;
    const currentOpeningId = ++openingSeqRef.current;
    activeLocationIdRef.current = location.id;
    setAuthoritativeDetail(null);
    void fetchAuthoritativeDetail(location.id, currentOpeningId);
  };

  if (!location) return null;

  const canConfirm =
    Boolean(authoritativeDetail) &&
    !isDetailLoading &&
    !detailError &&
    !isSubmitting &&
    (Boolean(selectedNewParent) || allowRootSelection);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-lg"
    >
      <div className="flex items-center justify-between border-b border-border pb-3">
        <h3 className="text-base font-bold text-foreground flex items-center gap-2">
          <FolderTree className="h-4 w-4 text-primary" />
          Move Location: {activeLocation?.name ?? location.name}
        </h3>
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          className="text-muted-foreground hover:text-foreground disabled:opacity-50"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-4">
        {/* Loading authoritative state banner */}
        {isDetailBusy && !detailError && (
          <div className="flex items-center gap-2.5 rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground animate-pulse">
            <RefreshCw className="h-3.5 w-3.5 animate-spin text-primary" />
            <span>Retrieving authoritative location state and concurrency version...</span>
          </div>
        )}

        {/* Detail fetch error banner */}
        {Boolean(detailError) && detailErrorMessage && (
          <Alert type="error" title="Authoritative State Retrieval Failed">
            <div className="space-y-2">
              <p>{detailErrorMessage}</p>
              <div className="pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleRetryDetail}
                  leftIcon={<RefreshCw className="h-3 w-3" />}
                >
                  Retry Retrieval
                </Button>
              </div>
            </div>
          </Alert>
        )}

        {/* Mutation error banner (including 409 concurrency conflict) */}
        {errorMsg && (
          <Alert type="error" title={is409Conflict ? 'Concurrency Conflict' : 'Movement Rejected'}>
            <div className="space-y-2">
              <p>{errorMsg}</p>
              {is409Conflict && (
                <div className="pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleReloadFreshState}
                    leftIcon={<RefreshCw className="h-3 w-3" />}
                  >
                    Reload Fresh State
                  </Button>
                </div>
              )}
            </div>
          </Alert>
        )}

        {/* Warning banner regarding hierarchy repositioning */}
        <div className="flex items-start gap-2.5 rounded-md border border-warning/30 bg-warning/10 p-3 text-xs text-foreground">
          <AlertTriangle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-warning">Reparenting Structural Asset Node</p>
            <p className="text-muted-foreground leading-relaxed">
              Moving this location will transfer all of its child locations and associated assets to the new parent. Site resolution and timezone inheritance may be recalculated. Backend cycle validation is authoritative.
            </p>
          </div>
        </div>

        {/* Before / After Hierarchy Summary */}
        <div className="rounded-md border border-border bg-card p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] font-semibold uppercase text-muted-foreground">
              Hierarchy Transition Preview
            </span>
            {authoritativeDetail && (
              <span className="font-mono text-[10px] text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded">
                v{authoritativeDetail.version} Authoritative
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {/* Source Current State */}
            <div className="rounded border border-border bg-muted/30 p-2.5 space-y-1">
              <span className="text-[10px] uppercase font-mono text-muted-foreground">
                Current Location
              </span>
              <p className="font-semibold text-foreground">{activeLocation?.name}</p>
              <p className="font-mono text-[10px] text-muted-foreground">
                Code: {activeLocation?.location_code} ({sourceType?.name || activeLocation?.type_name})
              </p>
            </div>

            {/* Target Destination */}
            <div className="rounded border border-border bg-muted/30 p-2.5 space-y-1">
              <span className="text-[10px] uppercase font-mono text-muted-foreground">
                Proposed New Parent
              </span>
              <div className="flex items-center gap-1 font-semibold text-foreground truncate">
                <FolderTree className="h-3.5 w-3.5 text-primary shrink-0" />
                <span className="truncate">
                  {selectedNewParent
                    ? selectedNewParent.name
                    : allowRootSelection
                      ? 'Root Location (No Parent)'
                      : 'None selected'}
                </span>
              </div>
              <p className="font-mono text-[10px] text-muted-foreground">
                {selectedNewParent
                  ? `Code: ${selectedNewParent.location_code} (${selectedNewParent.type_code})`
                  : allowRootSelection
                    ? 'Top-level organizational root'
                    : 'Select a destination below'}
              </p>
            </div>
          </div>
        </div>

        {/* Parent Selection Controls */}
        <div className="space-y-2">
          <label className="text-xs font-semibold text-foreground">
            Choose Destination Parent
          </label>
          <div className="flex gap-2">
            <div
              onClick={() => setIsPickerOpen(true)}
              className="flex-1 flex items-center justify-between h-9 rounded-md border border-border bg-background px-3 text-xs cursor-pointer hover:bg-muted/40 transition-colors"
            >
              <span className="truncate text-foreground">
                {selectedNewParent
                  ? `${selectedNewParent.name} (${selectedNewParent.location_code})`
                  : allowRootSelection
                    ? 'Move to Root (No Parent)'
                    : 'Click to select destination...'}
              </span>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsPickerOpen(true)}
              className="h-9 text-xs"
            >
              Browse Hierarchy
            </Button>
          </div>
        </div>

        {/* Dialog Action Buttons */}
        <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={handleConfirmMove}
            isLoading={isSubmitting}
            disabled={!canConfirm}
            leftIcon={<ArrowRight className="h-3.5 w-3.5" />}
          >
            Confirm & Reparent
          </Button>
        </div>
      </div>

      {/* Reusable LocationPicker Modal */}
      <LocationPicker
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        onSelect={(newParent) => setSelectedNewParent(newParent)}
        selectedParentId={selectedNewParent?.id || activeLocation?.parent_location_id}
        allowedParentTypeIds={allowedParentTypeIds}
        disallowedLocationIds={disallowedLocationIds}
        allowRootSelection={allowRootSelection}
        title={`Select New Parent for ${activeLocation?.name}`}
      />
    </Modal>
  );
};

/**
 * ManageUserLocationScopeModal Component.
 * Enables administrators to configure a user's location access scope:
 * - GLOBAL: Unrestricted access across all locations in the organization.
 * - RESTRICTED: Access restricted to one or more selected location subtree roots and their descendants.
 *
 * Enforces:
 * - Atomic replacement via PUT /api/v1/users/:userId/location-scopes
 * - Self-scope restriction: prevents administrators from modifying their own scope
 * - Multi-root selection without artificial parent-child matrix or leaf restrictions
 * - Validation: RESTRICTED mode must have at least 1 location root selected
 */

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
  Globe,
  Lock,
  MapPin,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/feedback/Alert';
import { LocationPicker } from '@/features/locations/components/LocationPicker';
import { useUserLocationScopeMutation } from '@/features/users/hooks/useUserLocationScopeMutation';
import type {
  AssignedScopeRootOut,
  LocationStatus,
  UserLocationScopesOut,
  UserScopeMode,
} from '@/features/locations/types/location.types';
import type { UserDetail } from '@/types/api';

export interface ManageUserLocationScopeModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserDetail;
  currentScope: UserLocationScopesOut | null;
  isSelf: boolean;
  onSuccess?: (updated: UserLocationScopesOut) => void;
}

export const ManageUserLocationScopeModal: React.FC<ManageUserLocationScopeModalProps> = ({
  isOpen,
  onClose,
  user,
  currentScope,
  isSelf,
  onSuccess,
}) => {
  const [scopeMode, setScopeMode] = useState<UserScopeMode>('GLOBAL');
  const [selectedRoots, setSelectedRoots] = useState<AssignedScopeRootOut[]>([]);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Initialize or reset form state from currentScope
  useEffect(() => {
    if (isOpen) {
      if (currentScope) {
        setScopeMode(currentScope.scope_mode);
        setSelectedRoots(currentScope.scopes ?? []);
      } else {
        setScopeMode('GLOBAL');
        setSelectedRoots([]);
      }
      setErrorMessage(null);
    }
  }, [isOpen, currentScope]);

  const mutation = useUserLocationScopeMutation({
    onSuccess: (data) => {
      onSuccess?.(data);
      onClose();
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        const errorData = err.response?.data as
          | { detail?: string; error_code?: string; message?: string }
          | undefined;
        const msg = errorData?.message || errorData?.detail;

        if (err.response?.status === 403) {
          setErrorMessage(
            msg || 'Permission denied: Administrators cannot modify their own location scopes.',
          );
        } else if (err.response?.status === 422) {
          setErrorMessage(
            msg || 'Validation error: A restricted scope must contain at least one valid location.',
          );
        } else {
          setErrorMessage(msg || 'Failed to update user location access scope.');
        }
      } else {
        setErrorMessage(err.message || 'An unexpected error occurred.');
      }
    },
  });

  const handleClose = () => {
    if (!mutation.isPending) {
      setErrorMessage(null);
      setIsPickerOpen(false);
      onClose();
    }
  };

  const handleAddLocationRoot = (
    loc: {
      id: string;
      name: string;
      location_code: string;
      type_code: string;
      status?: LocationStatus;
    } | null,
  ) => {
    if (!loc) return;
    // Check for duplicates
    if (selectedRoots.some((r) => r.location_id === loc.id)) {
      return;
    }
    const newRoot: AssignedScopeRootOut = {
      location_id: loc.id,
      location_code: loc.location_code,
      location_name: loc.name,
      location_type: loc.type_code,
      status: loc.status || 'ACTIVE',
    };
    setSelectedRoots((prev) => [...prev, newRoot]);
    setErrorMessage(null);
  };

  const handleRemoveLocationRoot = (locationId: string) => {
    setSelectedRoots((prev) => prev.filter((r) => r.location_id !== locationId));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSelf) {
      setErrorMessage('Administrators cannot modify their own location access scope.');
      return;
    }

    if (scopeMode === 'RESTRICTED' && selectedRoots.length === 0) {
      setErrorMessage('At least one location root must be assigned when scope is RESTRICTED.');
      return;
    }

    setErrorMessage(null);

    try {
      await mutation.mutateAsync({
        userId: user.id,
        payload: {
          scope_mode: scopeMode,
          location_ids:
            scopeMode === 'GLOBAL'
              ? []
              : selectedRoots.map((r) => r.location_id),
        },
      });
    } catch {
      // Handled in mutation onError callback
    }
  };

  const disallowedIds = React.useMemo(
    () => new Set(selectedRoots.map((r) => r.location_id)),
    [selectedRoots],
  );

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={handleClose}
        className="max-w-2xl"
        data-testid="manage-user-location-scope-modal"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-primary shrink-0" />
              <div>
                <h2 className="text-base font-bold text-foreground">
                  Manage Location Access Scope
                </h2>
                <p className="text-xs text-muted-foreground">
                  Configure location visibility and operational scope for{' '}
                  <span className="font-semibold text-foreground">
                    {user.full_name} ({user.user_code})
                  </span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClose}
              disabled={mutation.isPending}
              className="text-muted-foreground hover:text-foreground p-1 rounded-md transition-colors"
              aria-label="Close dialog"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Self-Scope Guard Banner */}
          {isSelf && (
            <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning-foreground flex items-start gap-2.5">
              <ShieldAlert className="h-4 w-4 shrink-0 text-warning mt-0.5" />
              <div>
                <span className="font-semibold">Self-Scope Restriction: </span>
                Backend security policy prohibits administrators from modifying their own location
                access scope. Another administrator must configure this account.
              </div>
            </div>
          )}

          {/* Error Banner */}
          {errorMessage && (
            <Alert
              type="error"
              title="Location Scope Configuration Error"
              data-testid="scope-error-alert"
            >
              {errorMessage}
            </Alert>
          )}

          {/* Scope Mode Radio Cards */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-foreground">
              Scope Mode
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* GLOBAL Option */}
              <label
                className={`relative flex cursor-pointer rounded-lg border p-3 shadow-xs transition-colors ${
                  scopeMode === 'GLOBAL'
                    ? 'border-primary bg-primary/5 text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:bg-muted/50'
                } ${isSelf ? 'opacity-60 cursor-not-allowed' : ''}`}
              >
                <input
                  type="radio"
                  name="scope_mode"
                  value="GLOBAL"
                  checked={scopeMode === 'GLOBAL'}
                  onChange={() => {
                    if (!isSelf) setScopeMode('GLOBAL');
                  }}
                  disabled={isSelf || mutation.isPending}
                  className="sr-only"
                  data-testid="scope-mode-global-radio"
                />
                <div className="flex items-start gap-3 w-full">
                  <Globe
                    className={`h-5 w-5 shrink-0 mt-0.5 ${
                      scopeMode === 'GLOBAL' ? 'text-primary' : 'text-muted-foreground'
                    }`}
                  />
                  <div>
                    <div className="font-semibold text-xs text-foreground flex items-center gap-1.5">
                      Global Access
                      {scopeMode === 'GLOBAL' && (
                        <span className="rounded-full bg-primary/20 text-primary text-[10px] px-1.5 py-0.2 font-mono">
                          Selected
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed">
                      Unrestricted access to all sites, plants, facilities, and child locations
                      within the organization.
                    </div>
                  </div>
                </div>
              </label>

              {/* RESTRICTED Option */}
              <label
                className={`relative flex cursor-pointer rounded-lg border p-3 shadow-xs transition-colors ${
                  scopeMode === 'RESTRICTED'
                    ? 'border-primary bg-primary/5 text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:bg-muted/50'
                } ${isSelf ? 'opacity-60 cursor-not-allowed' : ''}`}
              >
                <input
                  type="radio"
                  name="scope_mode"
                  value="RESTRICTED"
                  checked={scopeMode === 'RESTRICTED'}
                  onChange={() => {
                    if (!isSelf) setScopeMode('RESTRICTED');
                  }}
                  disabled={isSelf || mutation.isPending}
                  className="sr-only"
                  data-testid="scope-mode-restricted-radio"
                />
                <div className="flex items-start gap-3 w-full">
                  <Lock
                    className={`h-5 w-5 shrink-0 mt-0.5 ${
                      scopeMode === 'RESTRICTED' ? 'text-primary' : 'text-muted-foreground'
                    }`}
                  />
                  <div>
                    <div className="font-semibold text-xs text-foreground flex items-center gap-1.5">
                      Restricted Access
                      {scopeMode === 'RESTRICTED' && (
                        <span className="rounded-full bg-primary/20 text-primary text-[10px] px-1.5 py-0.2 font-mono">
                          Selected
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed">
                      Restricts access to specific assigned location roots and all of their
                      descendants.
                    </div>
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* Assigned Roots Section (Only shown when RESTRICTED) */}
          {scopeMode === 'RESTRICTED' && (
            <div className="space-y-2 border-t border-border pt-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-foreground">
                    Assigned Scope Roots ({selectedRoots.length})
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Access is automatically granted to these locations and all of their recursive descendants.
                  </div>
                </div>

                {!isSelf && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsPickerOpen(true)}
                    disabled={mutation.isPending}
                    leftIcon={<Plus className="h-3.5 w-3.5" />}
                    data-testid="add-scope-root-btn"
                  >
                    Add Scope Root
                  </Button>
                )}
              </div>

              {selectedRoots.length === 0 ? (
                <div className="rounded-md border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                  No location roots assigned yet. Click{' '}
                  <strong className="text-foreground">Add Scope Root</strong> to choose
                  accessible locations.
                </div>
              ) : (
                <div className="max-h-48 overflow-y-auto rounded-md border border-border text-xs">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-muted/70 text-muted-foreground text-[10px] uppercase sticky top-0 border-b border-border">
                      <tr>
                        <th className="py-2 px-3">Location Code</th>
                        <th className="py-2 px-3">Name</th>
                        <th className="py-2 px-3">Type</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {selectedRoots.map((root) => (
                        <tr
                          key={root.location_id}
                          className="hover:bg-muted/30 transition-colors"
                        >
                          <td className="py-2 px-3 font-mono font-medium text-foreground">
                            {root.location_code}
                          </td>
                          <td className="py-2 px-3 text-foreground font-medium">
                            {root.location_name}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-muted-foreground">
                            {root.location_type}
                          </td>
                          <td className="py-2 px-3">
                            <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                              {root.status}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right">
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => handleRemoveLocationRoot(root.location_id)}
                                disabled={mutation.isPending}
                                className="text-muted-foreground hover:text-destructive p-1 rounded transition-colors"
                                title="Remove scope root"
                                data-testid={`remove-root-${root.location_id}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClose}
              disabled={mutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={isSelf || mutation.isPending}
              isLoading={mutation.isPending}
              data-testid="save-location-scopes-btn"
            >
              Save Scope Configuration
            </Button>
          </div>
        </form>
      </Modal>

      {/* Helper Location Picker for adding arbitrary valid locations */}
      {isPickerOpen && (
        <LocationPicker
          isOpen={isPickerOpen}
          onClose={() => setIsPickerOpen(false)}
          onSelect={handleAddLocationRoot}
          allowedParentTypeIds={null} // Any valid hierarchy location can be a scope root
          disallowedLocationIds={disallowedIds}
          allowRootSelection={false}
          allowAnyStatus={true}
          title="Select Location Scope Root"
        />
      )}
    </>
  );
};

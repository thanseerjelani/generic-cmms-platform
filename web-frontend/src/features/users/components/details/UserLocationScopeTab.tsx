/**
 * UserLocationScopeTab Component.
 * Surfaces a user's location access scope:
 * - GLOBAL ACCESS vs RESTRICTED ACCESS badge & description.
 * - Table of assigned root locations.
 * - Clear explanation of inherited descendant access.
 * - Enforcement of self-scope modification restrictions.
 * - Action trigger to launch ManageUserLocationScopeModal.
 */

import React, { useState } from 'react';
import {
  Globe,
  Info,
  Lock,
  MapPin,
  RefreshCw,
  Settings,
  ShieldAlert,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/feedback/Alert';
import { useUserLocationScopeQuery } from '@/features/users/hooks/useUserLocationScopeQuery';
import { ManageUserLocationScopeModal } from './dialogs/ManageUserLocationScopeModal';
import type { UserDetail } from '@/types/api';

export interface UserLocationScopeTabProps {
  user: UserDetail;
  isSelf: boolean;
}

export const UserLocationScopeTab: React.FC<UserLocationScopeTabProps> = ({
  user,
  isSelf,
}) => {
  const [isManageModalOpen, setIsManageModalOpen] = useState(false);

  const {
    data: scopeData,
    isLoading,
    error,
    refetch,
  } = useUserLocationScopeQuery(user.id);

  if (isLoading) {
    return (
      <div
        className="flex h-64 flex-col items-center justify-center p-6 text-center"
        data-testid="user-location-scope-loading"
      >
        <RefreshCw className="h-6 w-6 animate-spin text-primary mb-2" />
        <span className="text-xs text-muted-foreground font-medium">
          Loading user location scopes...
        </span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-6 max-w-2xl mx-auto space-y-4" data-testid="user-location-scope-error">
        <Alert type="error" title="Unable to Load Location Scopes">
          {error.message || 'Failed to retrieve location scope configuration for this user.'}
        </Alert>
        <div className="text-center">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            leftIcon={<RefreshCw className="h-3 w-3" />}
          >
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const isGlobal = scopeData?.scope_mode === 'GLOBAL';
  const assignedScopes = scopeData?.scopes ?? [];

  return (
    <div className="space-y-6 py-4" data-testid="user-location-scope-tab">
      {/* Self-Scope Warning Banner */}
      {isSelf && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 p-3.5 text-xs text-warning-foreground flex items-start gap-3">
          <ShieldAlert className="h-4 w-4 shrink-0 text-warning mt-0.5" />
          <div>
            <span className="font-semibold">Self-Scope Restriction: </span>
            You are viewing your own account profile. Platform security policies strictly prevent
            administrators from modifying their own location scope. Another administrator must
            configure your location scope.
          </div>
        </div>
      )}

      {/* Overview Card */}
      <div className="rounded-lg border border-border bg-card p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-center gap-3">
            {isGlobal ? (
              <div className="rounded-lg bg-success/10 p-2 text-success border border-success/20">
                <Globe className="h-5 w-5" />
              </div>
            ) : (
              <div className="rounded-lg bg-warning/10 p-2 text-warning border border-warning/20">
                <Lock className="h-5 w-5" />
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-foreground">
                  Location Access Boundary
                </h3>
                <span
                  data-testid="scope-mode-badge"
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${
                    isGlobal
                      ? 'border-success/30 bg-success/10 text-success'
                      : 'border-warning/30 bg-warning/10 text-warning'
                  }`}
                >
                  {isGlobal ? 'GLOBAL ACCESS' : `RESTRICTED ACCESS (${scopeData?.scope_count ?? 0} Roots)`}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Defines the physical boundaries where this user can view assets and perform work.
              </p>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsManageModalOpen(true)}
            disabled={isSelf}
            leftIcon={<Settings className="h-3.5 w-3.5" />}
            title={
              isSelf
                ? 'Administrators cannot modify their own location scope'
                : 'Modify user location scope configuration'
            }
            data-testid="manage-scope-btn"
          >
            Manage Scope
          </Button>
        </div>

        {/* Narrative Description */}
        <div className="text-xs text-foreground leading-relaxed">
          {isGlobal ? (
            <p className="text-muted-foreground">
              This user has unrestricted, organization-wide location access. They can view, select,
              and manage assets, work requests, and preventive maintenance records across all sites,
              plants, facilities, and physical areas.
            </p>
          ) : (
            <p className="text-muted-foreground">
              This user&apos;s operational scope is restricted to the specific location subtree roots
              assigned below. They will only have visibility into maintenance activities within these
              hierarchies.
            </p>
          )}
        </div>

        {/* Descendant Inheritance Notice for Restricted Scope */}
        {!isGlobal && (
          <div className="rounded-md border border-info/30 bg-info/10 p-3 text-xs text-info flex items-start gap-2">
            <Info className="h-4 w-4 shrink-0 text-info mt-0.5" />
            <div>
              <span className="font-semibold">Automatic Descendant Inheritance: </span>
              Access is automatically granted to all child locations, zones, sub-areas, and
              recursive descendants beneath each assigned root.
            </div>
          </div>
        )}
      </div>

      {/* Assigned Roots Table (RESTRICTED mode only) */}
      {!isGlobal && (
        <div className="rounded-lg border border-border bg-card shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-muted/40 flex items-center justify-between">
            <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-primary" />
              <span>Assigned Hierarchy Roots ({assignedScopes.length})</span>
            </h4>
            <span className="text-[11px] font-mono text-muted-foreground">
              Count: {scopeData?.scope_count ?? 0}
            </span>
          </div>

          {assignedScopes.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              No scope roots are currently assigned.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-muted/60 text-muted-foreground text-[10px] uppercase border-b border-border font-semibold">
                  <tr>
                    <th className="py-2.5 px-4">Location Code</th>
                    <th className="py-2.5 px-4">Location Name</th>
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border font-normal">
                  {assignedScopes.map((root) => (
                    <tr
                      key={root.location_id}
                      className="hover:bg-muted/30 transition-colors"
                      data-testid={`scope-root-row-${root.location_id}`}
                    >
                      <td className="py-2.5 px-4 font-mono font-semibold text-foreground">
                        {root.location_code}
                      </td>
                      <td className="py-2.5 px-4 text-foreground font-medium">
                        {root.location_name}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-muted-foreground">
                        {root.location_type}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <span className="inline-flex items-center rounded-md border border-success/30 bg-success/10 px-2 py-0.5 font-mono text-[10px] uppercase font-semibold text-success">
                          {root.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal Dialog */}
      {isManageModalOpen && (
        <ManageUserLocationScopeModal
          isOpen={isManageModalOpen}
          onClose={() => setIsManageModalOpen(false)}
          user={user}
          currentScope={scopeData ?? null}
          isSelf={isSelf}
          onSuccess={() => void refetch()}
        />
      )}
    </div>
  );
};

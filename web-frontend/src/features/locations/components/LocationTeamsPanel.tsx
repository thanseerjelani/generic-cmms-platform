/**
 * LocationTeamsPanel Component.
 * Surfaces:
 * - Assigned maintenance teams, clearly separating PRIMARY from SUPPORTING.
 * - Add Team assignment action (guarded by locations.manage_responsibility).
 * - Remove team assignment with mandatory ConfirmDialog integration.
 */

import React, { useState } from 'react';
import { Plus, Shield, Trash2, Users } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useRemoveLocationTeamMutation } from '@/features/locations/hooks/useLocationTeamsMutation';
import type {
  LocationDetail,
  LocationTeamAssignment,
} from '@/features/locations/types/location.types';

export interface LocationTeamsPanelProps {
  location: LocationDetail;
  canManage?: boolean;
  onOpenAssign: () => void;
}

export const LocationTeamsPanel: React.FC<LocationTeamsPanelProps> = ({
  location,
  canManage = false,
  onOpenAssign,
}) => {
  const [teamToRemove, setTeamToRemove] =
    useState<LocationTeamAssignment | null>(null);

  const removeMutation = useRemoveLocationTeamMutation({
    onSuccess: () => {
      setTeamToRemove(null);
    },
  });

  const isArchived = location.status === 'ARCHIVED';
  const teams = location.teams || [];

  const handleConfirmRemove = async () => {
    if (!teamToRemove) return;
    await removeMutation.mutateAsync({
      locationId: location.id,
      teamId: teamToRemove.team_id,
    });
  };

  return (
    <div className="space-y-4">
      {/* Panel Action Header */}
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div>
          <h3 className="font-display text-base font-semibold text-foreground flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" />
            Maintenance Team Responsibility
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Teams assigned to execute preventive and corrective maintenance at this location.
          </p>
        </div>

        {canManage && (
          <Button
            variant="outline"
            size="sm"
            onClick={onOpenAssign}
            disabled={isArchived}
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            title={
              isArchived
                ? 'Cannot assign teams to an archived location'
                : 'Assign maintenance team'
            }
          >
            Assign Team
          </Button>
        )}
      </div>

      {/* Teams List */}
      {teams.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center bg-card">
          <Users className="mx-auto h-8 w-8 text-muted-foreground/50 mb-2" />
          <p className="text-sm font-semibold text-foreground">
            No Maintenance Teams Assigned
          </p>
          <p className="mt-1 text-xs text-muted-foreground max-w-sm mx-auto">
            Assign a primary or supporting team to route preventive maintenance schedules
            and corrective work orders to the right technicians.
          </p>
          {canManage && (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenAssign}
              disabled={isArchived}
              className="mt-4 text-xs"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              Assign Team
            </Button>
          )}
        </div>
      ) : (
        <div className="rounded-md border border-border bg-card overflow-hidden shadow-xs">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/30 font-mono text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              <tr>
                <th className="px-4 py-2.5">Team Name</th>
                <th className="px-4 py-2.5">Team Code</th>
                <th className="px-4 py-2.5">Responsibility Level</th>
                {canManage && (
                  <th className="px-4 py-2.5 text-right">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {teams.map((t) => {
                const isPrimary = t.responsibility_type === 'PRIMARY';
                return (
                  <tr
                    key={t.team_id}
                    className="transition-colors hover:bg-muted/40"
                  >
                    <td className="px-4 py-3 font-medium text-foreground">
                      <div className="flex items-center gap-2">
                        {isPrimary ? (
                          <Shield className="h-4 w-4 text-primary shrink-0" />
                        ) : (
                          <Users className="h-4 w-4 text-muted-foreground shrink-0" />
                        )}
                        <span>{t.team_name}</span>
                      </div>
                    </td>

                    <td className="px-4 py-3 font-mono font-semibold text-foreground">
                      {t.team_code}
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap">
                      {isPrimary ? (
                        <span className="inline-flex items-center gap-1 rounded border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-primary uppercase">
                          PRIMARY
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded border border-border bg-muted px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground uppercase">
                          SUPPORTING
                        </span>
                      )}
                    </td>

                    {canManage && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setTeamToRemove(t)}
                          disabled={isArchived || removeMutation.isPending}
                          className="h-7 px-2 text-destructive hover:bg-destructive/10"
                          title="Remove team assignment"
                          leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                        >
                          Remove
                        </Button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Mandatory ConfirmDialog for Destructive Team Removal */}
      <ConfirmDialog
        isOpen={Boolean(teamToRemove)}
        onClose={() => setTeamToRemove(null)}
        onConfirm={handleConfirmRemove}
        variant="destructive"
        title="Remove Team Assignment"
        confirmText="Remove Team"
        isLoading={removeMutation.isPending}
        description={
          teamToRemove ? (
            <div className="space-y-2 text-xs">
              <p>
                Are you sure you want to remove{' '}
                <strong className="font-semibold text-foreground">
                  {teamToRemove.team_name} ({teamToRemove.team_code})
                </strong>{' '}
                from this location?
              </p>
              {teamToRemove.responsibility_type === 'PRIMARY' && (
                <div className="rounded border border-destructive/20 bg-destructive/10 p-2 text-destructive font-medium">
                  Warning: This is the PRIMARY team for this location. Removing it will leave
                  the location without a lead maintenance team.
                </div>
              )}
            </div>
          ) : undefined
        }
      />
    </div>
  );
};

/**
 * AssignTeamModal Component.
 * Modal for assigning a maintenance team to a Location.
 * Enforces business rules:
 * - Selects from active teams.
 * - Prevents selecting already-assigned teams.
 * - Enforces max 1 PRIMARY team: warns and prevents submission if a PRIMARY team already exists.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, Shield, Users, X } from 'lucide-react';
import axios from 'axios';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/feedback/Alert';
import { teamsApi } from '@/lib/api/teams.api';
import { useAssignLocationTeamMutation } from '@/features/locations/hooks/useLocationTeamsMutation';
import {
  locationTeamAssignSchema,
  type LocationTeamAssignFormData,
} from '@/features/locations/schemas/location.schema';
import type { LocationDetail } from '@/features/locations/types/location.types';
import type { Team } from '@/types/api';

export interface AssignTeamModalProps {
  isOpen: boolean;
  onClose: () => void;
  location: LocationDetail;
  onSuccess?: () => void;
}

export const AssignTeamModal: React.FC<AssignTeamModalProps> = ({
  isOpen,
  onClose,
  location,
  onSuccess,
}) => {
  const [teams, setTeams] = useState<Team[]>([]);
  const [loadingTeams, setLoadingTeams] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const existingAssignments = useMemo(
    () => location.teams || [],
    [location.teams],
  );
  const assignedTeamIds = useMemo(
    () => new Set(existingAssignments.map((t) => t.team_id)),
    [existingAssignments],
  );

  const primaryAssignment = useMemo(
    () => existingAssignments.find((t) => t.responsibility_type === 'PRIMARY'),
    [existingAssignments],
  );

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors },
  } = useForm<LocationTeamAssignFormData>({
    resolver: zodResolver(locationTeamAssignSchema),
    defaultValues: {
      team_id: '',
      responsibility_type: primaryAssignment ? 'SUPPORTING' : 'PRIMARY',
    },
  });

  const selectedType = watch('responsibility_type');

  // Load active teams on modal open
  useEffect(() => {
    if (!isOpen) return;
    let isCancelled = false;

    const fetchActiveTeams = async () => {
      setLoadingTeams(true);
      setFetchError(null);
      try {
        const data = await teamsApi.listTeams({ status: 'ACTIVE' });
        if (!isCancelled) {
          setTeams(data);
        }
      } catch {
        if (!isCancelled) {
          setFetchError('Failed to load teams list. Please retry.');
        }
      } finally {
        if (!isCancelled) {
          setLoadingTeams(false);
        }
      }
    };

    void fetchActiveTeams();
    reset({
      team_id: '',
      responsibility_type: primaryAssignment ? 'SUPPORTING' : 'PRIMARY',
    });
    setErrorMessage(null);

    return () => {
      isCancelled = true;
    };
  }, [isOpen, primaryAssignment, reset]);

  const assignMutation = useAssignLocationTeamMutation({
    onSuccess: () => {
      onSuccess?.();
      onClose();
    },
    onError: (err) => {
      const msg =
        axios.isAxiosError(err) && err.response?.data?.message
          ? String(err.response.data.message)
          : err.message || 'Failed to assign team to location';
      setErrorMessage(msg);
    },
  });

  const isPrimaryBlocked = Boolean(
    primaryAssignment && selectedType === 'PRIMARY',
  );

  const onSubmit = (data: LocationTeamAssignFormData) => {
    if (isPrimaryBlocked) return;
    setErrorMessage(null);

    assignMutation.mutate({
      locationId: location.id,
      payload: {
        team_id: data.team_id,
        responsibility_type: data.responsibility_type,
      },
    });
  };

  const eligibleTeams = teams.filter((t) => !assignedTeamIds.has(t.id));

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-lg"
      data-testid="assign-team-modal"
    >
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div>
          <h2 className="font-display text-lg font-bold text-foreground flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            Assign Maintenance Team
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Assigning to{' '}
            <span className="font-mono font-medium text-foreground">
              {location.location_code}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="Close modal"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 pt-4">
        {errorMessage && (
          <Alert type="error" title="Assignment Error">
            {errorMessage}
          </Alert>
        )}

        {fetchError && (
          <Alert type="error" title="Network Error">
            {fetchError}
          </Alert>
        )}

        {/* Team Selection */}
        <div>
          <label
            htmlFor="assign-team-id"
            className="block text-xs font-semibold text-foreground mb-1"
          >
            Select Team <span className="text-destructive">*</span>
          </label>
          <select
            id="assign-team-id"
            {...register('team_id')}
            disabled={loadingTeams || eligibleTeams.length === 0}
            className={`w-full rounded-md border bg-background px-3 py-2 text-xs focus:outline-hidden focus:ring-2 focus:ring-primary ${
              errors.team_id ? 'border-destructive' : 'border-border'
            }`}
          >
            <option value="">
              {loadingTeams
                ? 'Loading active teams...'
                : eligibleTeams.length === 0
                ? 'No unassigned active teams available'
                : 'Select an active team...'}
            </option>
            {eligibleTeams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name} ({team.team_code})
              </option>
            ))}
          </select>
          {errors.team_id && (
            <p className="mt-1 text-[11px] text-destructive">
              {errors.team_id.message}
            </p>
          )}
        </div>

        {/* Responsibility Type Radio Selection */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-foreground">
            Responsibility Level <span className="text-destructive">*</span>
          </label>

          <div className="grid grid-cols-2 gap-3">
            {/* PRIMARY Option */}
            <label
              className={`flex flex-col p-3 rounded-lg border cursor-pointer transition-all ${
                selectedType === 'PRIMARY'
                  ? 'border-primary bg-primary/5 text-foreground ring-1 ring-primary'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted/50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-xs text-foreground flex items-center gap-1.5">
                  <Shield className="h-3.5 w-3.5 text-primary" />
                  PRIMARY
                </span>
                <input
                  type="radio"
                  value="PRIMARY"
                  {...register('responsibility_type')}
                  className="text-primary focus:ring-primary"
                />
              </div>
              <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
                Lead maintenance owner. Maximum 1 per location.
              </p>
            </label>

            {/* SUPPORTING Option */}
            <label
              className={`flex flex-col p-3 rounded-lg border cursor-pointer transition-all ${
                selectedType === 'SUPPORTING'
                  ? 'border-primary bg-primary/5 text-foreground ring-1 ring-primary'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted/50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-xs text-foreground flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-info" />
                  SUPPORTING
                </span>
                <input
                  type="radio"
                  value="SUPPORTING"
                  {...register('responsibility_type')}
                  className="text-primary focus:ring-primary"
                />
              </div>
              <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
                Assists with preventive and corrective work.
              </p>
            </label>
          </div>
        </div>

        {/* Primary Conflict Warning */}
        {isPrimaryBlocked && (
          <div className="rounded-md border border-warning/30 bg-warning/10 p-3 text-xs text-warning flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Primary Team Already Assigned</p>
              <p className="mt-0.5 text-warning-foreground/90">
                This location already has a Primary team:{' '}
                <span className="font-semibold font-mono text-foreground">
                  {primaryAssignment?.team_name}
                </span>
                . Only one Primary team is allowed. Remove the existing Primary team
                first, or choose <strong>SUPPORTING</strong>.
              </p>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={assignMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            isLoading={assignMutation.isPending}
            disabled={
              isPrimaryBlocked || loadingTeams || eligibleTeams.length === 0
            }
          >
            Confirm Assignment
          </Button>
        </div>
      </form>
    </Modal>
  );
};

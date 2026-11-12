import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Crown, Plus, Users, X } from 'lucide-react';

import { SelectField, TextField, TextareaField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import type { Department, Team, UserListItem } from '@/types/api';
import { teamSchema, type TeamCreatePayload, type TeamFormData } from '../../schemas/team.schema';

export interface TeamModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingTeam: Team | null;
  departments: Department[];
  allUsers: UserListItem[];
  canManageMembers: boolean;
  isSubmitting: boolean;
  onSubmit: (data: TeamCreatePayload) => Promise<boolean>;
}

export function TeamModal({
  isOpen,
  onClose,
  editingTeam,
  departments,
  allUsers,
  canManageMembers,
  isSubmitting,
  onSubmit,
}: TeamModalProps) {
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState<string>('');
  const [candidateUserIdToAdd, setCandidateUserIdToAdd] = useState<string>('');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<TeamFormData>({
    resolver: zodResolver(teamSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      team_code: '',
      name: '',
      description: '',
      department_id: '',
      status: 'ACTIVE',
    },
  });

  useEffect(() => {
    if (isOpen) {
      if (editingTeam) {
        reset({
          team_code: editingTeam.team_code,
          name: editingTeam.name,
          description: editingTeam.description || '',
          department_id: editingTeam.department_id || '',
          status: editingTeam.status,
        });
      } else {
        reset({
          team_code: '',
          name: '',
          description: '',
          department_id: '',
          status: 'ACTIVE',
        });
      }
      setSelectedMemberIds([]);
      setSelectedLeadId('');
      setCandidateUserIdToAdd('');
    }
  }, [isOpen, editingTeam, reset]);

  if (!isOpen) return null;

  const handleFormSubmit = async (data: TeamFormData) => {
    await onSubmit({
      ...data,
      member_user_ids: selectedMemberIds,
      lead_user_id: selectedLeadId || null,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-background/80 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-lg rounded-lg border border-border bg-card p-6 shadow-lg z-10 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="font-display text-base font-bold text-foreground">
            {editingTeam ? 'Edit Team Details' : 'Create Operational Team'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-4" noValidate>
          <TextField
            id="team_code"
            label="Team Code"
            required
            disabled={!!editingTeam}
            placeholder="e.g. TEAM-HYD-01"
            error={errors.team_code?.message}
            {...register('team_code')}
          />

          <TextField
            id="name"
            label="Team Name"
            required
            placeholder="e.g. Hydraulic Line Response Team"
            error={errors.name?.message}
            {...register('name')}
          />

          <SelectField
            id="department_id"
            label="Associated Department"
            placeholder="Select department (optional)"
            options={departments.map((d) => ({
              value: d.id,
              label: `${d.name} (${d.department_code})`,
            }))}
            error={errors.department_id?.message}
            {...register('department_id')}
          />

          <TextareaField
            id="description"
            label="Team Scope &amp; Responsibilities"
            placeholder="Specializations, equipment areas..."
            error={errors.description?.message}
            {...register('description')}
          />

          {!editingTeam && canManageMembers && (
            <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono font-semibold uppercase text-muted-foreground">
                  Initial Team Members ({selectedMemberIds.length})
                </span>
                <Users className="h-3.5 w-3.5 text-primary" />
              </div>

              {/* Selector to add member */}
              <div className="flex gap-2">
                <select
                  id="initial-member-select"
                  aria-label="Select initial member"
                  className="flex-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  value={candidateUserIdToAdd}
                  onChange={(e) => setCandidateUserIdToAdd(e.target.value)}
                >
                  <option value="">Select active employee...</option>
                  {allUsers
                    .filter((u) => u.status === 'ACTIVE' && !selectedMemberIds.includes(u.id))
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name} ({u.email}){u.employee_id ? ` · ${u.employee_id}` : ''}
                      </option>
                    ))}
                </select>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!candidateUserIdToAdd}
                  onClick={() => {
                    if (candidateUserIdToAdd) {
                      setSelectedMemberIds((prev) => [...prev, candidateUserIdToAdd]);
                      setCandidateUserIdToAdd('');
                    }
                  }}
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                >
                  Add
                </Button>
              </div>

              {/* Selected Members List */}
              {selectedMemberIds.length === 0 ? (
                <div className="rounded border border-dashed border-border py-2 text-center text-[11px] text-muted-foreground">
                  No initial members selected. You can select members from the organization now or add them later.
                </div>
              ) : (
                <div className="max-h-32 overflow-y-auto space-y-1 rounded border border-border bg-card p-1.5">
                  {selectedMemberIds.map((uid) => {
                    const userObj = allUsers.find((u) => u.id === uid);
                    const isLead = selectedLeadId === uid;
                    return (
                      <div
                        key={uid}
                        className="flex items-center justify-between rounded bg-muted/50 px-2 py-1 text-xs"
                      >
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="font-medium text-foreground truncate">
                            {userObj?.full_name || uid}
                          </span>
                          {userObj?.email && (
                            <span className="text-[10px] text-muted-foreground truncate">
                              ({userObj.email})
                            </span>
                          )}
                          {isLead && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-warning/10 px-1 py-0.2 font-mono text-[9px] font-bold text-warning uppercase">
                              <Crown className="h-2.5 w-2.5" /> LEAD
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          {!isLead && (
                            <button
                              type="button"
                              onClick={() => setSelectedLeadId(uid)}
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary/10"
                            >
                              Set Lead
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedMemberIds((prev) => prev.filter((id) => id !== uid));
                              if (selectedLeadId === uid) {
                                setSelectedLeadId('');
                              }
                            }}
                            aria-label={`Remove ${userObj?.full_name || 'member'}`}
                            className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Team Lead Selector */}
              {selectedMemberIds.length > 0 && (
                <div className="space-y-1 pt-1">
                  <label htmlFor="team-lead-select" className="text-[11px] font-medium text-foreground">
                    Designated Team Lead (Optional)
                  </label>
                  <select
                    id="team-lead-select"
                    className="w-full rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    value={selectedLeadId}
                    onChange={(e) => setSelectedLeadId(e.target.value)}
                  >
                    <option value="">No lead designated yet</option>
                    {selectedMemberIds.map((uid) => {
                      const u = allUsers.find((user) => user.id === uid);
                      return (
                        <option key={uid} value={uid}>
                          {u?.full_name || uid}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={isSubmitting}>
              {editingTeam ? 'Save Team' : 'Create Team'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}


import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Crown, Lock, ShieldCheck, Trash2, UserCheck, UserPlus, Users, UserX, X } from 'lucide-react';

import { NameField, PhoneField, TextField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { userEditSchema, type UserEditFormData } from '@/lib/validation';
import type { CurrentUser, Role, Team, UserDetail } from '@/types/api';

export interface UserQuickViewModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserDetail | null;
  currentUser: CurrentUser | null;
  roles: Role[];
  isLoadingRoles: boolean;
  rolesError: string | null;
  onRetryRoles: () => void;
  userTeams: Team[];
  allOrgTeams: Team[];
  isLoadingTeams: boolean;
  isUpdatingStatus: boolean;
  isAssigningRole: boolean;
  isAssigningTeam: boolean;
  canUpdate: boolean;
  canDeactivate: boolean;
  canAssignRoles: boolean;
  canReadTeams: boolean;
  canManageMembers: boolean;
  onUpdateProfile: (data: UserEditFormData) => Promise<boolean>;
  onStatusChange: (status: 'ACTIVE' | 'SUSPENDED' | 'DISABLED') => Promise<boolean>;
  onAssignRole: (roleCode: string) => Promise<boolean>;
  onRevokeRole: (roleCode: string) => Promise<boolean>;
  onAddUserToTeam: (teamId: string) => Promise<boolean>;
  onRemoveUserFromTeam: (teamId: string) => Promise<boolean>;
}

export function UserQuickViewModal({
  isOpen,
  onClose,
  user,
  currentUser,
  roles,
  isLoadingRoles,
  rolesError,
  onRetryRoles,
  userTeams,
  allOrgTeams,
  isLoadingTeams,
  isUpdatingStatus,
  isAssigningRole,
  isAssigningTeam,
  canUpdate,
  canDeactivate,
  canAssignRoles,
  canReadTeams,
  canManageMembers,
  onUpdateProfile,
  onStatusChange,
  onAssignRole,
  onRevokeRole,
  onAddUserToTeam,
  onRemoveUserFromTeam,
}: UserQuickViewModalProps) {
  const [roleToAssign, setRoleToAssign] = useState('');
  const [teamToAssign, setTeamToAssign] = useState('');

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors: editErrors, isSubmitting: isSubmittingProfile },
  } = useForm<UserEditFormData>({
    resolver: zodResolver(userEditSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      full_name: '',
      mobile_number: '',
      employee_id: '',
    },
  });

  useEffect(() => {
    if (user && isOpen) {
      reset({
        full_name: user.full_name,
        mobile_number: user.mobile_number || '',
        employee_id: user.employee_id || '',
      });
      setRoleToAssign('');
      setTeamToAssign('');
    }
  }, [user, isOpen, reset]);

  if (!isOpen || !user) return null;

  const isSelf = Boolean(
    currentUser && (currentUser.id === user.id || currentUser.user_code === user.user_code)
  );

  const availableRolesForAssignment = roles.filter((r) => {
    if (user.roles.some((ur) => ur.code === r.code)) return false;
    return r.is_assignable !== false;
  });

  const eligibleTeamsToAdd = allOrgTeams.filter(
    (t) => t.status === 'ACTIVE' && !userTeams.some((ut) => ut.id === t.id)
  );

  const handleAssignRoleSubmit = async () => {
    if (!roleToAssign) return;
    const ok = await onAssignRole(roleToAssign);
    if (ok) setRoleToAssign('');
  };

  const handleAddTeamSubmit = async () => {
    if (!teamToAssign) return;
    const ok = await onAddUserToTeam(teamToAssign);
    if (ok) setTeamToAssign('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-background/80 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-xl rounded-lg border border-border bg-card p-6 shadow-xl z-10 space-y-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div>
            <h2 className="font-display text-base font-bold text-foreground">
              User Profile: {user.full_name}
            </h2>
            <span className="font-mono text-xs text-muted-foreground">
              {user.user_code} · {user.email}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Profile Update Form */}
        {canUpdate && (
          <form onSubmit={handleSubmit(onUpdateProfile)} className="space-y-4">
            <span className="text-[11px] font-mono font-semibold uppercase text-muted-foreground">
              Profile Information
            </span>
            <NameField
              id="full_name"
              label="Full Name"
              required
              error={editErrors.full_name?.message}
              {...register('full_name')}
            />
            <div className="grid grid-cols-2 gap-3">
              <PhoneField
                id="mobile_number"
                name="mobile_number"
                control={control}
                label="Mobile Number"
                error={editErrors.mobile_number?.message}
              />
              <TextField
                id="employee_id"
                label="Employee ID"
                placeholder="EMP-1042"
                {...register('employee_id')}
              />
            </div>
            <Button type="submit" variant="secondary" size="sm" isLoading={isSubmittingProfile}>
              Update Profile Details
            </Button>
          </form>
        )}

        {/* Account Status Control */}
        {canDeactivate && (
          <div className="border-t border-border pt-4 space-y-2">
            <span className="text-[11px] font-mono font-semibold uppercase text-muted-foreground">
              Account Status Governance
            </span>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Current Status:</span>
              <span className="font-mono text-xs font-bold text-foreground">{user.status}</span>
              <div className="ml-auto flex gap-2">
                {isSelf ? (
                  <span
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium bg-muted text-muted-foreground"
                    title="You cannot suspend or deactivate your own administrator account."
                  >
                    <Lock className="h-3 w-3" />
                    Self-Suspension Protected
                  </span>
                ) : (
                  <>
                    {user.status !== 'ACTIVE' && (
                      <Button
                        variant="primary"
                        size="sm"
                        isLoading={isUpdatingStatus}
                        onClick={() => onStatusChange('ACTIVE')}
                        leftIcon={<UserCheck className="h-3.5 w-3.5" />}
                      >
                        Activate
                      </Button>
                    )}
                    {user.status !== 'SUSPENDED' && (
                      <Button
                        variant="secondary"
                        size="sm"
                        isLoading={isUpdatingStatus}
                        onClick={() => onStatusChange('SUSPENDED')}
                        leftIcon={<UserX className="h-3.5 w-3.5" />}
                      >
                        Suspend
                      </Button>
                    )}
                    {user.status !== 'DISABLED' && (
                      <Button
                        variant="destructive"
                        size="sm"
                        isLoading={isUpdatingStatus}
                        onClick={() => onStatusChange('DISABLED')}
                      >
                        Disable
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Role Assignments (RBAC) */}
        <div className="border-t border-border pt-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono font-semibold uppercase text-muted-foreground">
              Role Authority Grants
            </span>
            <ShieldCheck className="h-4 w-4 text-primary" />
          </div>

          {/* Current Roles */}
          <div className="flex flex-wrap gap-2">
            {user.roles.map((r) => {
              const isSelfAdminRole = isSelf && r.code === 'ADMIN';
              return (
                <div
                  key={r.code}
                  className="flex items-center gap-1.5 rounded border border-border bg-muted/60 px-2 py-1 font-mono text-xs text-foreground"
                >
                  <span>{r.name}</span>
                  {canAssignRoles &&
                    (isSelfAdminRole ? (
                      <span
                        title="Cannot revoke own built-in ADMIN role"
                        className="text-muted-foreground/60 cursor-not-allowed"
                      >
                        <Lock className="h-3 w-3" />
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onRevokeRole(r.code)}
                        title={`Revoke role ${r.name}`}
                        className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    ))}
                </div>
              );
            })}
          </div>

          {/* Assign New Role Bar */}
          {canAssignRoles && (
            <div className="pt-2 space-y-2">
              {rolesError ? (
                <div className="flex items-center justify-between rounded-md border border-destructive/20 bg-destructive/10 p-2 text-xs text-destructive">
                  <span>{rolesError}</span>
                  <Button variant="outline" size="sm" onClick={onRetryRoles} disabled={isLoadingRoles}>
                    Retry
                  </Button>
                </div>
              ) : isLoadingRoles ? (
                <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
                  <div className="h-3 w-3 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                  Loading assignable roles...
                </div>
              ) : availableRolesForAssignment.length > 0 ? (
                <div className="flex gap-2">
                  <select
                    aria-label="Select role to assign"
                    className="flex-1 rounded-md border border-border bg-card px-3 py-1.5 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    value={roleToAssign}
                    onChange={(e) => setRoleToAssign(e.target.value)}
                  >
                    <option value="">Select role to assign...</option>
                    {availableRolesForAssignment.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.name} ({r.code})
                      </option>
                    ))}
                  </select>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!roleToAssign}
                    isLoading={isAssigningRole}
                    onClick={handleAssignRoleSubmit}
                  >
                    Assign Role
                  </Button>
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground italic">
                  No additional assignable roles available for this user.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Team Memberships Section */}
        {canReadTeams && (
          <div className="border-t border-border pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[11px] font-mono font-semibold uppercase text-muted-foreground">
                  Team Memberships
                </span>
                <p className="text-[11px] text-muted-foreground">
                  Assigned maintenance crews and operational roles.
                </p>
              </div>
              <Users className="h-4 w-4 text-primary" />
            </div>

            {isLoadingTeams ? (
              <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
                <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                Loading team memberships...
              </div>
            ) : userTeams.length === 0 ? (
              <div className="rounded border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                This user is not assigned to any maintenance teams.
              </div>
            ) : (
              <div className="divide-y divide-border rounded-md border border-border">
                {userTeams.map((team) => (
                  <div key={team.id} className="flex items-center justify-between p-2.5 text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 font-medium text-foreground">
                        <span>{team.name}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          ({team.team_code})
                        </span>
                        {team.team_lead_user_id === user.id && (
                          <span className="inline-flex items-center gap-1 rounded bg-warning/10 px-1.5 py-0.5 font-mono text-[9px] font-bold text-warning uppercase">
                            <Crown className="h-2.5 w-2.5" /> LEAD
                          </span>
                        )}
                      </div>
                      {team.description && (
                        <p className="text-[11px] text-muted-foreground truncate max-w-sm">
                          {team.description}
                        </p>
                      )}
                    </div>
                    {canManageMembers && (
                      <button
                        type="button"
                        onClick={() => onRemoveUserFromTeam(team.id)}
                        aria-label={`Remove from ${team.name}`}
                        title="Remove from team"
                        className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Add to Team Bar (Only if canManageMembers) */}
            {canManageMembers && eligibleTeamsToAdd.length > 0 && (
              <div className="flex gap-2 pt-1">
                <select
                  id="assign-team-select"
                  aria-label="Select team to assign"
                  className="flex-1 rounded-md border border-border bg-card px-3 py-1.5 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  value={teamToAssign}
                  onChange={(e) => setTeamToAssign(e.target.value)}
                >
                  <option value="">Select team to assign...</option>
                  {eligibleTeamsToAdd.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.team_code})
                    </option>
                  ))}
                </select>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!teamToAssign}
                  isLoading={isAssigningTeam}
                  onClick={handleAddTeamSubmit}
                  leftIcon={<UserPlus className="h-3.5 w-3.5" />}
                >
                  Add to Team
                </Button>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end pt-4 border-t border-border">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}


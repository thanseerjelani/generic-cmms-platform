import { useCallback, useEffect, useState } from 'react';
import { useInRouterContext, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Crown, Filter, Lock, Search, ShieldCheck, Trash2, UserCheck, UserPlus, Users, UserX, X } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { NameField, PhoneField, TextField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { teamsApi } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';
import { formatRoleName } from '@/lib/utils';
import { userEditSchema, type UserEditFormData } from '@/lib/validation';
import { useAuthStore } from '@/store/auth.store';
import { confirmAction } from '@/store/confirm.store';
import { toast } from '@/store/toast.store';
import type { Role, Team, UserDetail, UserListItem } from '@/types/api';

interface UsersPageInternalProps {
  onInspect?: (user: UserListItem) => void;
}

function UsersPageInternal({ onInspect }: UsersPageInternalProps) {
  const { user: currentUser, hasPermission } = useAuthStore();
  const canUpdate = hasPermission('users.update');
  const canDeactivate = hasPermission('users.deactivate');
  const canAssignRoles = hasPermission('users.assign_roles');
  const canReadTeams = hasPermission('teams.read');
  const canManageMembers = hasPermission('teams.manage_members');

  const [users, setUsers] = useState<UserListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [roles, setRoles] = useState<Role[]>([]);
  const [isLoadingRoles, setIsLoadingRoles] = useState(false);
  const [rolesError, setRolesError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');

  // Selected User Modal
  const [selectedUser, setSelectedUser] = useState<UserDetail | null>(null);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [roleToAssign, setRoleToAssign] = useState('');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isAssigningRole, setIsAssigningRole] = useState(false);

  // User Team Memberships
  const [userTeams, setUserTeams] = useState<Team[]>([]);
  const [allOrgTeams, setAllOrgTeams] = useState<Team[]>([]);
  const [isLoadingTeams, setIsLoadingTeams] = useState(false);
  const [teamToAssign, setTeamToAssign] = useState('');
  const [isAssigningTeam, setIsAssigningTeam] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors: editErrors },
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

  const loadUsers = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await usersApi.listUsers({
        search: search.trim() || undefined,
        status: statusFilter || undefined,
        role_code: roleFilter || undefined,
      });
      setUsers(res.items);
      setTotal(res.total);
    } catch {
      setError('Unable to load user directory.');
    } finally {
      setIsLoading(false);
    }
  }, [search, statusFilter, roleFilter]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const loadRoles = useCallback(async () => {
    setIsLoadingRoles(true);
    setRolesError(null);
    try {
      const data = await usersApi.listRoles();
      setRoles(data);
    } catch {
      setRoles([]);
      setRolesError('Failed to load system roles catalogue.');
    } finally {
      setIsLoadingRoles(false);
    }
  }, []);

  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

  const openUserDetails = async (userId: string) => {
    try {
      const detail = await usersApi.getUser(userId);
      setSelectedUser(detail);
      reset({
        full_name: detail.full_name,
        mobile_number: detail.mobile_number || '',
        employee_id: detail.employee_id || '',
      });
      setUserModalOpen(true);

      if (canReadTeams) {
        setIsLoadingTeams(true);
        try {
          const [uTeams, oTeams] = await Promise.all([
            teamsApi.getUserTeams(userId).catch(() => []),
            teamsApi.listTeams().catch(() => []),
          ]);
          setUserTeams(uTeams);
          setAllOrgTeams(oTeams);
        } catch {
          setUserTeams([]);
        } finally {
          setIsLoadingTeams(false);
        }
      }
    } catch {
      setError('Failed to load user profile details.');
    }
  };

  const handleAddUserToTeam = async () => {
    if (!selectedUser || !teamToAssign) return;
    setIsAssigningTeam(true);
    setError(null);
    try {
      await teamsApi.addMember(teamToAssign, {
        user_id: selectedUser.id,
        membership_role: 'MEMBER',
      });
      const updated = await teamsApi.getUserTeams(selectedUser.id);
      setUserTeams(updated);
      setTeamToAssign('');
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Failed to assign team membership.');
    } finally {
      setIsAssigningTeam(false);
    }
  };

  const handleRemoveUserFromTeam = async (teamId: string) => {
    if (!selectedUser) return;
    const { confirmed } = await confirmAction({
      title: 'Confirm Remove',
      message: 'Are you sure you want to remove this user from the team?',
      confirmText: 'Remove',
      variant: 'destructive',
      showRemarks: false,
    });
    if (!confirmed) return;
    try {
      await teamsApi.removeMember(teamId, selectedUser.id);
      const updated = await teamsApi.getUserTeams(selectedUser.id);
      setUserTeams(updated);
      toast.success('User removed from team.');
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      toast.error(errorObj.response?.data?.message || 'Failed to remove team membership.');
    }
  };

  const handleUpdateProfile = async (data: UserEditFormData) => {
    if (!selectedUser) return;
    try {
      const updated = await usersApi.updateUser(selectedUser.id, {
        full_name: data.full_name,
        mobile_number: data.mobile_number || null,
        employee_id: data.employee_id || null,
      });
      setSelectedUser(updated);
      await loadUsers();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Failed to update profile.');
    }
  };

  const handleStatusChange = async (newStatus: 'ACTIVE' | 'SUSPENDED' | 'DISABLED') => {
    if (!selectedUser) return;
    setIsUpdatingStatus(true);
    try {
      await usersApi.updateStatus(selectedUser.id, newStatus);
      const updated = await usersApi.getUser(selectedUser.id);
      setSelectedUser(updated);
      await loadUsers();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Failed to update user status.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleAssignRole = async () => {
    if (!selectedUser || !roleToAssign) return;
    setIsAssigningRole(true);
    try {
      await usersApi.assignRole(selectedUser.id, roleToAssign);
      const updated = await usersApi.getUser(selectedUser.id);
      setSelectedUser(updated);
      setRoleToAssign('');
      await loadUsers();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Failed to assign role.');
    } finally {
      setIsAssigningRole(false);
    }
  };

  const handleRevokeRole = async (roleCode: string) => {
    if (!selectedUser) return;
    try {
      await usersApi.revokeRole(selectedUser.id, roleCode);
      const updated = await usersApi.getUser(selectedUser.id);
      setSelectedUser(updated);
      await loadUsers();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Failed to revoke role.');
    }
  };

  // Only offer roles that the user doesn't already hold AND that are assignable by current actor
  const availableRolesForAssignment = roles.filter((r) => {
    if (selectedUser?.roles.some((ur) => ur.code === r.code)) return false;
    return r.is_assignable !== false;
  });

  // Eligible teams that user is not currently in
  const eligibleTeamsToAdd = allOrgTeams.filter(
    (t) => t.status === 'ACTIVE' && !userTeams.some((ut) => ut.id === t.id)
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-4">
        <p className="text-xs text-muted-foreground">
          Manage authenticated employees, maintenance staff, and granted role authorities.
          <span className="ml-1 font-medium text-foreground">({total})</span>
        </p>
      </div>

      {error && (
        <Alert type="error" title="User Management Alert">
          {error}
        </Alert>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search by name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadUsers()}
            className="h-10 w-full rounded-md border border-border bg-card pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 rounded-md border border-border bg-card px-3 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="DISABLED">Disabled</option>
        </select>

        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="h-10 rounded-md border border-border bg-card px-3 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">All Roles</option>
          {roles.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
        </select>

        <Button variant="secondary" size="md" onClick={loadUsers} leftIcon={<Filter className="h-3.5 w-3.5" />}>
          Filter
        </Button>
      </div>

      {/* Users Table */}
      <div className="rounded-md border border-border bg-card overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-muted/40 font-mono text-[11px] font-semibold text-muted-foreground uppercase">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Employee</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Granted Roles</th>
              <th className="px-4 py-3 text-right">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-muted-foreground">
                  <div className="inline-flex items-center gap-2">
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                    Loading users...
                  </div>
                </td>
              </tr>
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-muted-foreground">
                  No users found matching your search criteria.
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr key={u.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-4 py-3 font-mono font-semibold text-foreground">
                    {u.user_code}
                  </td>
                  <td className="px-4 py-3 font-medium text-foreground">{u.full_name}</td>
                  <td className="px-4 py-3 font-mono text-muted-foreground">{u.email}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                        u.status === 'ACTIVE'
                          ? 'bg-success/10 text-success'
                          : u.status === 'SUSPENDED'
                          ? 'bg-warning/10 text-warning'
                          : 'bg-destructive/10 text-destructive'
                      }`}
                    >
                      {u.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {u.roles.map((r) => (
                        <span
                          key={r}
                          className="rounded bg-muted px-2 py-0.5 font-sans text-xs font-semibold text-foreground border border-border/60"
                        >
                          {formatRoleName(r)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        if (onInspect) {
                          onInspect(u);
                        } else {
                          void openUserDetails(u.id);
                        }
                      }}
                      data-testid={`inspect-user-${u.user_code}`}
                    >
                      Inspect
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* ── User Details & RBAC Management Modal ────────────────────────────── */}
      {userModalOpen && selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-background/80 backdrop-blur-sm"
            onClick={() => setUserModalOpen(false)}
          />
          <div className="relative w-full max-w-xl rounded-lg border border-border bg-card p-6 shadow-xl z-10 space-y-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-foreground">
                  User Profile: {selectedUser.full_name}
                </h2>
                <span className="font-mono text-xs text-muted-foreground">
                  {selectedUser.user_code} · {selectedUser.email}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                className="rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Profile Update Form */}
            {canUpdate && (
              <form onSubmit={handleSubmit(handleUpdateProfile)} className="space-y-4">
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
                <Button type="submit" variant="secondary" size="sm">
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
                  <span className="font-mono text-xs font-bold text-foreground">
                    {selectedUser.status}
                  </span>
                  <div className="ml-auto flex gap-2">
                    {currentUser && selectedUser && (currentUser.id === selectedUser.id || currentUser.user_code === selectedUser.user_code) ? (
                      <span
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium bg-muted text-muted-foreground"
                        title="You cannot suspend or deactivate your own administrator account."
                      >
                        <Lock className="h-3 w-3" />
                        Self-Suspension Protected
                      </span>
                    ) : (
                      <>
                        {selectedUser.status !== 'ACTIVE' && (
                          <Button
                            variant="primary"
                            size="sm"
                            isLoading={isUpdatingStatus}
                            onClick={() => handleStatusChange('ACTIVE')}
                            leftIcon={<UserCheck className="h-3.5 w-3.5" />}
                          >
                            Activate
                          </Button>
                        )}
                        {selectedUser.status !== 'SUSPENDED' && (
                          <Button
                            variant="secondary"
                            size="sm"
                            isLoading={isUpdatingStatus}
                            onClick={() => handleStatusChange('SUSPENDED')}
                            leftIcon={<UserX className="h-3.5 w-3.5" />}
                          >
                            Suspend
                          </Button>
                        )}
                        {selectedUser.status !== 'DISABLED' && (
                          <Button
                            variant="destructive"
                            size="sm"
                            isLoading={isUpdatingStatus}
                            onClick={() => handleStatusChange('DISABLED')}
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
                {selectedUser.roles.map((r) => {
                  const isSelfAdminRole = Boolean(
                    currentUser &&
                      selectedUser &&
                      (currentUser.id === selectedUser.id || currentUser.user_code === selectedUser.user_code) &&
                      r.code === 'ADMIN'
                  );
                  return (
                    <div
                      key={r.code}
                      className="flex items-center gap-1.5 rounded border border-border bg-muted/60 px-2 py-1 font-mono text-xs text-foreground"
                    >
                      <span>{r.name}</span>
                      {canAssignRoles && (
                        isSelfAdminRole ? (
                          <span
                            title="Cannot revoke own built-in ADMIN role"
                            className="text-muted-foreground/60 cursor-not-allowed"
                          >
                            <Lock className="h-3 w-3" />
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleRevokeRole(r.code)}
                            title={`Revoke role ${r.name}`}
                            className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )
                      )}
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
                      <Button variant="outline" size="sm" onClick={loadRoles} disabled={isLoadingRoles}>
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
                        onClick={handleAssignRole}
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
                            {team.team_lead_user_id === selectedUser.id && (
                              <span className="inline-flex items-center gap-1 rounded bg-warning/10 px-1.5 py-0.2 font-mono text-[9px] font-bold text-warning uppercase">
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
                            onClick={() => handleRemoveUserFromTeam(team.id)}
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
                      onClick={handleAddUserToTeam}
                      leftIcon={<UserPlus className="h-3.5 w-3.5" />}
                    >
                      Add to Team
                    </Button>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end pt-4 border-t border-border">
              <Button variant="secondary" size="sm" onClick={() => setUserModalOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function UsersPageRouted() {
  const navigate = useNavigate();
  return <UsersPageInternal onInspect={(u) => navigate(`/users/${u.user_code}`)} />;
}

function UsersPageStandalone() {
  return <UsersPageInternal />;
}

export function UsersPage() {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return <UsersPageRouted />;
  }
  return <UsersPageStandalone />;
}


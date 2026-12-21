import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Check, CheckCircle2, Crown, Edit2, Plus, Trash2, UserCheck, UserPlus, Users, X } from 'lucide-react';
import { z } from 'zod';

import { Alert } from '@/components/feedback/Alert';
import { TextField, TextareaField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Tooltip } from '@/components/ui/Tooltip';
import {
  SortableTableHeader,
  TablePagination,
  sortTableItems,
  type SortDirection,
} from '@/components/ui/TablePagination';
import { OverviewStatCard } from '@/features/dashboard/components/OverviewStatCard';
import { teamsApi, type TeamDetailResponse } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';
import { useAuthStore } from '@/store/auth.store';
import { confirmAction } from '@/store/confirm.store';
import { toast } from '@/store/toast.store';
import type { Team, TeamType, UserListItem } from '@/types/api';

const teamSchema = z.object({
  team_code: z.string().min(1, 'Team code is required').max(40),
  name: z.string().min(2, 'Team name is required').max(120),
  description: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']).default('ACTIVE'),
});

type TeamFormData = z.infer<typeof teamSchema>;

export function TeamsPage() {
  const { user, hasPermission, hasAnyRole } = useAuthStore();
  const canCreate = hasPermission('teams.create');
  const canUpdate = hasPermission('teams.update');
  const canManageMembers = hasPermission('teams.manage_members');
  /** Technicians only see teams they belong to. */
  const isTechnicianScoped =
    hasAnyRole(['TECHNICIAN']) && !hasAnyRole(['ADMIN', 'MANAGER', 'SUPERVISOR']);

  const [teams, setTeams] = useState<Team[]>([]);
  const [allUsers, setAllUsers] = useState<UserListItem[]>([]);
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [sortField, setSortField] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [isLoading, setIsLoading] = useState(true);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
    setCurrentPage(1);
  };

  const sortedTeams = useMemo(
    () =>
      sortTableItems(teams, sortField, sortDir, {
        team_code: (t) => t.team_code,
        name: (t) => t.name,
        team_lead_name: (t) => t.team_lead_name ?? '',
        member_count: (t) => t.member_count,
        status: (t) => t.status,
      }),
    [teams, sortField, sortDir],
  );
  const [error, setError] = useState<string | null>(null);

  // Team Create / Edit Modal
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<Team | null>(null);
  const [isSubmittingTeam, setIsSubmittingTeam] = useState(false);
  const [teamType, setTeamType] = useState<TeamType>('INTERNAL');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState<string>('');
  const [candidateUserIdToAdd, setCandidateUserIdToAdd] = useState<string>('');
  const [externalMembersDraft, setExternalMembersDraft] = useState<
    Array<{ full_name: string; role_label: 'LEAD' | 'SUPERVISOR' | 'MEMBER' }>
  >([]);
  const [externalNameInput, setExternalNameInput] = useState('');
  const [externalRoleInput, setExternalRoleInput] = useState<'LEAD' | 'SUPERVISOR' | 'MEMBER'>(
    'MEMBER'
  );

  // Members Drawer / Modal
  const [selectedTeam, setSelectedTeam] = useState<TeamDetailResponse | null>(null);
  const [membersDrawerOpen, setMembersDrawerOpen] = useState(false);
  const [selectedUserIdToAdd, setSelectedUserIdToAdd] = useState('');
  const [externalMemberNameToAdd, setExternalMemberNameToAdd] = useState('');
  const [selectedRoleToAdd, setSelectedRoleToAdd] = useState<'LEAD' | 'SUPERVISOR' | 'MEMBER'>('MEMBER');
  const [isAddingMember, setIsAddingMember] = useState(false);
  const [editingExternalMemberId, setEditingExternalMemberId] = useState<string | null>(null);
  const [editingExternalMemberName, setEditingExternalMemberName] = useState('');
  const [editingExternalMemberRole, setEditingExternalMemberRole] = useState<
    'LEAD' | 'SUPERVISOR' | 'MEMBER'
  >('MEMBER');
  const [isSavingExternalMember, setIsSavingExternalMember] = useState(false);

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
      status: 'ACTIVE',
    },
  });

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [teamsData, usersData] = await Promise.all([
        teamsApi.listTeams(
          isTechnicianScoped && user?.id ? { user_id: user.id } : undefined
        ),
        canManageMembers || canCreate
          ? usersApi.listUsers({ limit: 100 }).catch(() => ({ items: [] }))
          : Promise.resolve({ items: [] as UserListItem[] }),
      ]);
      setTeams(teamsData);
      setAllUsers(usersData.items || []);
    } catch {
      setError('Unable to load operational teams.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // Reload when the logged-in technician identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTechnicianScoped, user?.id, canManageMembers, canCreate]);

  const openCreateTeamModal = () => {
    setEditingTeam(null);
    setTeamType('INTERNAL');
    setSelectedMemberIds([]);
    setSelectedLeadId('');
    setCandidateUserIdToAdd('');
    setExternalMembersDraft([]);
    setExternalNameInput('');
    setExternalRoleInput('MEMBER');
    reset({
      team_code: '',
      name: '',
      description: '',
      status: 'ACTIVE',
    });
    setTeamModalOpen(true);
  };

  const openEditTeamModal = (team: Team) => {
    setEditingTeam(team);
    setTeamType(team.team_type ?? 'INTERNAL');
    reset({
      team_code: team.team_code,
      name: team.name,
      description: team.description || '',
      status: team.status,
    });
    setTeamModalOpen(true);
  };

  const addExternalDraftMember = () => {
    const trimmed = externalNameInput.trim();
    if (!trimmed) return;
    setExternalMembersDraft((prev) => [
      ...prev,
      { full_name: trimmed, role_label: externalRoleInput },
    ]);
    setExternalNameInput('');
    setExternalRoleInput('MEMBER');
  };

  const onTeamSubmit = async (data: TeamFormData) => {
    setIsSubmittingTeam(true);
    setError(null);

    try {
      if (editingTeam) {
        await teamsApi.updateTeam(editingTeam.id, {
          name: data.name,
          description: data.description || null,
        });
      } else {
        await teamsApi.createTeam({
          team_code: data.team_code.toUpperCase(),
          name: data.name,
          description: data.description || null,
          status: data.status,
          ...(teamType === 'EXTERNAL'
            ? {
              team_type: 'EXTERNAL' as const,
              ...(canManageMembers && externalMembersDraft.length > 0
                ? { external_members: externalMembersDraft }
                : {}),
            }
            : {
              member_user_ids:
                canManageMembers && selectedMemberIds.length > 0
                  ? selectedMemberIds
                  : undefined,
              lead_user_id: canManageMembers && selectedLeadId ? selectedLeadId : null,
            }),
        });
      }
      setTeamModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Team operation failed.');
    } finally {
      setIsSubmittingTeam(false);
    }
  };

  const openMembersDrawer = async (team: Team) => {
    try {
      const full = await teamsApi.getTeam(team.id);
      setSelectedTeam(full);
      setSelectedUserIdToAdd('');
      setExternalMemberNameToAdd('');
      setSelectedRoleToAdd('MEMBER');
      setEditingExternalMemberId(null);
      setMembersDrawerOpen(true);
    } catch {
      setError('Failed to load team roster.');
    }
  };

  const handleAddMember = async () => {
    if (!selectedTeam) return;
    const isExternal = selectedTeam.team_type === 'EXTERNAL';
    if (isExternal ? !externalMemberNameToAdd.trim() : !selectedUserIdToAdd) return;

    setIsAddingMember(true);
    try {
      await teamsApi.addMember(
        selectedTeam.id,
        isExternal
          ? {
            full_name: externalMemberNameToAdd.trim(),
            membership_role: selectedRoleToAdd,
          }
          : {
            user_id: selectedUserIdToAdd,
            membership_role: selectedRoleToAdd,
          }
      );
      // Refresh team details
      const updated = await teamsApi.getTeam(selectedTeam.id);
      setSelectedTeam(updated);
      setSelectedUserIdToAdd('');
      setExternalMemberNameToAdd('');
      await loadData();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Failed to add member.');
    } finally {
      setIsAddingMember(false);
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!selectedTeam) return;
    const { confirmed } = await confirmAction({
      title: 'Confirm Remove',
      message: 'Are you sure you want to remove this member from the team?',
      confirmText: 'Remove',
      variant: 'destructive',
      showRemarks: false,
    });
    if (!confirmed) return;
    try {
      await teamsApi.removeMember(selectedTeam.id, userId);
      const updated = await teamsApi.getTeam(selectedTeam.id);
      setSelectedTeam(updated);
      await loadData();
      toast.success('Team member removed.');
    } catch {
      toast.error('Failed to remove team member.');
    }
  };

  const startEditingExternalMember = (member: {
    id: string;
    full_name: string;
    role_label: string;
  }) => {
    const normalizedRole: 'LEAD' | 'SUPERVISOR' | 'MEMBER' =
      member.role_label === 'LEAD' || member.role_label === 'SUPERVISOR'
        ? member.role_label
        : 'MEMBER';
    setEditingExternalMemberId(member.id);
    setEditingExternalMemberName(member.full_name);
    setEditingExternalMemberRole(normalizedRole);
  };

  const cancelEditingExternalMember = () => {
    setEditingExternalMemberId(null);
    setEditingExternalMemberName('');
    setEditingExternalMemberRole('MEMBER');
  };

  const handleSaveExternalMember = async (memberId: string) => {
    if (!selectedTeam) return;
    const trimmedName = editingExternalMemberName.trim();
    if (!trimmedName) return;

    setIsSavingExternalMember(true);
    try {
      const updated = await teamsApi.updateExternalMember(selectedTeam.id, memberId, {
        full_name: trimmedName,
        membership_role: editingExternalMemberRole,
      });
      setSelectedTeam(updated);
      cancelEditingExternalMember();
      await loadData();
      toast.success('External member updated.');
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      toast.error(errorObj.response?.data?.message || 'Failed to update external member.');
    } finally {
      setIsSavingExternalMember(false);
    }
  };

  const handleSetLead = async (userId: string | null) => {
    if (!selectedTeam) return;
    try {
      await teamsApi.setTeamLead(selectedTeam.id, userId);
      const updated = await teamsApi.getTeam(selectedTeam.id);
      setSelectedTeam(updated);
      await loadData();
    } catch {
      setError('Failed to update team lead.');
    }
  };

  const teamStats = useMemo(() => {
    const totalTeams = teams.length;
    const activeTeams = teams.filter((team) => team.status === 'ACTIVE').length;
    const inactiveTeams = totalTeams - activeTeams;
    const internalTeams = teams.filter((team) => team.team_type !== 'EXTERNAL').length;
    const externalTeams = teams.filter((team) => team.team_type === 'EXTERNAL').length;
    const totalMembers = teams.reduce((sum, team) => sum + (team.member_count ?? 0), 0);
    const avgMembers = totalTeams > 0 ? (totalMembers / totalTeams).toFixed(1) : '0';
    const teamsWithLead = teams.filter((team) => Boolean(team.team_lead_name)).length;
    const teamsWithoutLead = totalTeams - teamsWithLead;

    return {
      totalTeams,
      activeTeams,
      inactiveTeams,
      internalTeams,
      externalTeams,
      totalMembers,
      avgMembers,
      teamsWithLead,
      teamsWithoutLead,
    };
  }, [teams]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-4">
        <p className="text-xs text-muted-foreground">
          Manage multi-disciplinary maintenance crews, team leads, and technician rosters.
        </p>

        {canCreate && (
          <Button
            variant="primary"
            size="sm"
            onClick={openCreateTeamModal}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            Create Team
          </Button>
        )}
      </div>

      {error && (
        <Alert type="error" title="Team Operation Alert">
          {error}
        </Alert>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <OverviewStatCard
          title="Total Teams"
          value={teamStats.totalTeams}
          categoryLabel={`${teamStats.internalTeams} Internal · ${teamStats.externalTeams} External`}
          icon={Users}
          tone="primary"
          isLoading={isLoading}
        />
        <OverviewStatCard
          title="Active Teams"
          value={teamStats.activeTeams}
          categoryLabel={
            teamStats.inactiveTeams > 0
              ? `${teamStats.inactiveTeams} Inactive / Archived`
              : 'All Operational'
          }
          icon={CheckCircle2}
          tone="success"
          isLoading={isLoading}
        />
        <OverviewStatCard
          title="Total Members"
          value={teamStats.totalMembers}
          categoryLabel={
            teamStats.totalTeams > 0 ? `Avg ${teamStats.avgMembers} per team` : 'Across All Rosters'
          }
          icon={UserCheck}
          tone="info"
          isLoading={isLoading}
        />
        <OverviewStatCard
          title="Team Leads Assigned"
          value={teamStats.teamsWithLead}
          categoryLabel={
            teamStats.teamsWithoutLead > 0
              ? `${teamStats.teamsWithoutLead} Without Lead`
              : 'All Teams Led'
          }
          icon={Crown}
          tone={teamStats.teamsWithoutLead > 0 ? 'warning' : 'success'}
          isLoading={isLoading}
        />
      </div>

      {/* Teams Grid / Table */}
      <div className="rounded-md border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <div className="max-h-[500px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-border bg-card font-mono text-[11px] font-semibold text-muted-foreground uppercase">
                <tr>
                  <th className="px-4 py-3 bg-card">Sl No</th>
                  <th className="px-4 py-3 bg-card">
                    <SortableTableHeader
                      label="Team Code"
                      active={sortField === 'team_code'}
                      direction={sortDir}
                      onSort={() => handleSort('team_code')}
                    />
                  </th>
                  <th className="px-4 py-3 bg-card">
                    <SortableTableHeader
                      label="Name"
                      active={sortField === 'name'}
                      direction={sortDir}
                      onSort={() => handleSort('name')}
                    />
                  </th>
                  <th className="px-4 py-3 bg-card">
                    <SortableTableHeader
                      label="Team Lead"
                      active={sortField === 'team_lead_name'}
                      direction={sortDir}
                      onSort={() => handleSort('team_lead_name')}
                    />
                  </th>
                  <th className="px-4 py-3 bg-card">
                    <SortableTableHeader
                      label="Members"
                      active={sortField === 'member_count'}
                      direction={sortDir}
                      onSort={() => handleSort('member_count')}
                    />
                  </th>
                  <th className="px-4 py-3 bg-card">
                    <SortableTableHeader
                      label="Status"
                      active={sortField === 'status'}
                      direction={sortDir}
                      onSort={() => handleSort('status')}
                    />
                  </th>
                  <th className="px-4 py-3 bg-card text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isLoading ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-muted-foreground">
                      <div className="inline-flex items-center gap-2">
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                        Loading maintenance teams...
                      </div>
                    </td>
                  </tr>
                ) : teams.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-muted-foreground">
                      {isTechnicianScoped
                        ? 'You are not assigned to any team.'
                        : 'No maintenance teams defined. Click "Create Team" to form an operational crew.'}
                    </td>
                  </tr>
                ) : (
                  sortedTeams
                    .slice((currentPage - 1) * pageSize, currentPage * pageSize)
                    .map((team, index) => {
                      return (
                        <tr key={team.id} className="hover:bg-muted/30 transition-colors">
                          <td className="px-4 py-3 font-mono text-muted-foreground">
                            {(currentPage - 1) * pageSize + index + 1}
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold text-foreground">
                            {team.team_code}
                          </td>
                          <td className="px-4 py-3 font-medium text-foreground">
                            <div className="flex items-center gap-2">
                              <span>{team.name}</span>
                              <span
                                className={`inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${team.team_type === 'EXTERNAL'
                                  ? 'bg-warning/10 text-warning border border-warning/30'
                                  : 'bg-info/10 text-info border border-info/30'
                                  }`}
                              >
                                {team.team_type === 'EXTERNAL' ? 'External' : 'Internal'}
                              </span>
                            </div>
                            {team.description && (
                              <div className="text-[11px] text-muted-foreground truncate max-w-xs">
                                {team.description}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {team.team_lead_name ? (
                              <span className="inline-flex items-center gap-1 font-medium text-foreground">
                                <Crown className="h-3 w-3 text-warning" />
                                {team.team_lead_name}
                              </span>
                            ) : (
                              <span className="text-muted-foreground italic">No Lead Assigned</span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono">
                            <span className="rounded bg-muted px-2 py-0.5 text-[10px] font-bold text-foreground">
                              {team.member_count} {team.member_count === 1 ? 'member' : 'members'}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${team.status === 'ACTIVE'
                                ? 'bg-success/10 text-success'
                                : 'bg-muted text-muted-foreground'
                                }`}
                            >
                              {team.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right space-x-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openMembersDrawer(team)}
                              leftIcon={<Users className="h-3.5 w-3.5" />}
                              aria-label="View team members"
                            >
                              Members
                            </Button>
                            {canUpdate && (
                              <Tooltip title="Edit team">
                                <button
                                  type="button"
                                  onClick={() => openEditTeamModal(team)}
                                  aria-label="Edit team details"
                                  className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                                >
                                  <Edit2 className="h-3.5 w-3.5" />
                                </button>
                              </Tooltip>
                            )}
                          </td>
                        </tr>
                      );
                    })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {teams.length > 0 && (
          <TablePagination
            page={currentPage}
            pageSize={pageSize}
            total={teams.length}
            totalPages={Math.max(1, Math.ceil(teams.length / pageSize))}
            onPageChange={setCurrentPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setCurrentPage(1);
            }}
            selectAriaLabel="Teams per page"
          />
        )}
      </div>

      {/* ── Create / Edit Team Modal ────────────────────────────────────────── */}
      <Modal
        isOpen={teamModalOpen}
        onClose={() => setTeamModalOpen(false)}
        className="max-w-lg w-full max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="font-display text-base font-bold text-foreground">
            {editingTeam ? 'Edit Team Details' : 'Create Operational Team'}
          </h2>
          <button
            type="button"
            onClick={() => setTeamModalOpen(false)}
            className="rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit(onTeamSubmit)} className="space-y-4" noValidate>
          <TextField
            id="team_code"
            label="Team Code"
            required
            disabled={!!editingTeam}
            placeholder="Enter Team Code"
            error={errors.team_code?.message}
            {...register('team_code')}
          />

          <TextField
            id="name"
            label="Team Name"
            required
            placeholder="Enter Team Name"
            error={errors.name?.message}
            {...register('name')}
          />

          <TextareaField
            id="description"
            label="Team Scope &amp; Responsibilities"
            placeholder="Specializations, equipment areas..."
            error={errors.description?.message}
            {...register('description')}
          />

          {!editingTeam && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">Team Source</label>
              <div className="inline-flex w-full rounded-lg border border-border bg-muted/40 p-1">
                <button
                  type="button"
                  onClick={() => setTeamType('INTERNAL')}
                  className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${teamType === 'INTERNAL'
                    ? 'bg-card text-foreground shadow-sm border border-border/60'
                    : 'text-muted-foreground hover:text-foreground'
                    }`}
                >
                  Internal (Organization Users)
                </button>
                <button
                  type="button"
                  onClick={() => setTeamType('EXTERNAL')}
                  className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${teamType === 'EXTERNAL'
                    ? 'bg-card text-foreground shadow-sm border border-border/60'
                    : 'text-muted-foreground hover:text-foreground'
                    }`}
                >
                  External (Outside Members)
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {teamType === 'EXTERNAL'
                  ? 'Add outside contractor/vendor member names directly. No system login accounts are created.'
                  : 'Select active employees from your organization.'}
              </p>
            </div>
          )}

          {!editingTeam && canManageMembers && teamType === 'EXTERNAL' && (
            <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono font-semibold uppercase text-muted-foreground">
                  External Team Members ({externalMembersDraft.length})
                </span>
                <Users className="h-3.5 w-3.5 text-warning" />
              </div>

              <div className="flex min-w-0 items-center gap-2">
                <input
                  type="text"
                  aria-label="External member name"
                  placeholder="Enter member full name..."
                  value={externalNameInput}
                  onChange={(e) => setExternalNameInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addExternalDraftMember();
                    }
                  }}
                  className="min-w-0 flex-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
                <select
                  aria-label="External member role"
                  value={externalRoleInput}
                  onChange={(e) =>
                    setExternalRoleInput(e.target.value as 'LEAD' | 'SUPERVISOR' | 'MEMBER')
                  }
                  className="rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="MEMBER">Member</option>
                  <option value="SUPERVISOR">Supervisor</option>
                  <option value="LEAD">Team Lead</option>
                </select>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="shrink-0"
                  disabled={!externalNameInput.trim()}
                  onClick={addExternalDraftMember}
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                >
                  Add
                </Button>
              </div>

              {externalMembersDraft.length === 0 ? (
                <div className="rounded border border-dashed border-border py-2 text-center text-[11px] text-muted-foreground">
                  Add one or more external member names to assign this team to machines or work orders.
                </div>
              ) : (
                <div className="max-h-32 overflow-y-auto space-y-1 rounded border border-border bg-card p-1.5">
                  {externalMembersDraft.map((ext, idx) => (
                    <div
                      key={`${ext.full_name}-${idx}`}
                      className="flex items-center justify-between rounded bg-muted/50 px-2 py-1 text-xs"
                    >
                      <div className="flex items-center gap-1.5 truncate">
                        <span className="font-medium text-foreground truncate">
                          {ext.full_name}
                        </span>
                        <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[9px] font-bold text-primary uppercase">
                          {ext.role_label}
                        </span>
                      </div>
                      <Tooltip title="Remove member">
                        <button
                          type="button"
                          onClick={() =>
                            setExternalMembersDraft((prev) =>
                              prev.filter((_, itemIdx) => itemIdx !== idx)
                            )
                          }
                          aria-label={`Remove ${ext.full_name}`}
                          className="rounded p-0.5 text-muted-foreground hover:text-destructive"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Tooltip>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {!editingTeam && canManageMembers && teamType === 'INTERNAL' && (
            <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono font-semibold uppercase text-muted-foreground">
                  Initial Team Members ({selectedMemberIds.length})
                </span>
                <Users className="h-3.5 w-3.5 text-primary" />
              </div>

              {/* Selector to add member */}
              <div className="flex min-w-0 items-center gap-2">
                <select
                  id="initial-member-select"
                  aria-label="Select initial member"
                  className="min-w-0 flex-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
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
                  className="shrink-0"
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
                          <Tooltip title="Remove member">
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
                          </Tooltip>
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
              onClick={() => setTeamModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={isSubmittingTeam}>
              {editingTeam ? 'Save Team' : 'Create Team'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ── Team Members / Roster Modal ────────────────────────────────────── */}
      <Modal
        isOpen={membersDrawerOpen && Boolean(selectedTeam)}
        onClose={() => setMembersDrawerOpen(false)}
        className="max-w-2xl w-full max-h-[85vh] flex flex-col"
      >
        {selectedTeam && (
          <>
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-base font-bold text-foreground">
                    Team Name: {selectedTeam.name}
                  </h2>
                  <span
                    className={`inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${selectedTeam.team_type === 'EXTERNAL'
                      ? 'bg-warning/10 text-warning border border-warning/30'
                      : 'bg-info/10 text-info border border-info/30'
                      }`}
                  >
                    {selectedTeam.team_type === 'EXTERNAL' ? 'External' : 'Internal'}
                  </span>
                </div>
                <span className="font-mono text-xs text-muted-foreground">
                  {selectedTeam.team_code}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMembersDrawerOpen(false)}
                className="rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Add Member Bar */}
            {canManageMembers && (
              <div className="rounded-md border border-border bg-muted/20 p-3 space-y-3">
                <span className="text-[11px] font-mono font-semibold uppercase text-muted-foreground">
                  {selectedTeam.team_type === 'EXTERNAL'
                    ? 'Add External Member (No Login Required)'
                    : 'Add User to Team'}
                </span>
                <div className="flex flex-col sm:flex-row gap-2">
                  {selectedTeam.team_type === 'EXTERNAL' ? (
                    <input
                      type="text"
                      aria-label="External member name"
                      placeholder="Enter member full name..."
                      className="flex-1 rounded-md border border-border bg-card px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      value={externalMemberNameToAdd}
                      onChange={(e) => setExternalMemberNameToAdd(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleAddMember();
                        }
                      }}
                    />
                  ) : (
                    <select
                      className="flex-1 rounded-md border border-border bg-card px-3 py-1.5 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      value={selectedUserIdToAdd}
                      onChange={(e) => setSelectedUserIdToAdd(e.target.value)}
                    >
                      <option value="">Select available user...</option>
                      {allUsers
                        .filter((u) => !selectedTeam.members.some((m) => m.user_id === u.id))
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.full_name} ({u.email}) — {u.roles.join(', ')}
                          </option>
                        ))}
                    </select>
                  )}

                  <select
                    className="rounded-md border border-border bg-card px-3 py-1.5 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    value={selectedRoleToAdd}
                    onChange={(e) =>
                      setSelectedRoleToAdd(e.target.value as 'LEAD' | 'SUPERVISOR' | 'MEMBER')
                    }
                  >
                    <option value="MEMBER">Member</option>
                    <option value="SUPERVISOR">Supervisor</option>
                    <option value="LEAD">Team Lead</option>
                  </select>

                  <Button
                    variant="primary"
                    size="sm"
                    disabled={
                      selectedTeam.team_type === 'EXTERNAL'
                        ? !externalMemberNameToAdd.trim()
                        : !selectedUserIdToAdd
                    }
                    isLoading={isAddingMember}
                    onClick={handleAddMember}
                    leftIcon={<UserPlus className="h-3.5 w-3.5" />}
                  >
                    Add
                  </Button>
                </div>
              </div>
            )}

            {/* Members List */}
            {selectedTeam.team_type === 'EXTERNAL' ? (
              <div className="flex-1 overflow-y-auto rounded-md border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/40 font-mono text-[11px] font-semibold text-muted-foreground uppercase">
                    <tr>
                      <th className="px-3 py-2.5">External Member Name</th>
                      <th className="px-3 py-2.5">Role in Team</th>
                      <th className="px-3 py-2.5">Account</th>
                      {canManageMembers && <th className="px-3 py-2.5 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(selectedTeam.external_members ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={4} className="p-6 text-center text-muted-foreground">
                          No external members added to this team yet.
                        </td>
                      </tr>
                    ) : (
                      (selectedTeam.external_members ?? []).map((ext) => {
                        const isEditing = editingExternalMemberId === ext.id;
                        return (
                          <tr key={ext.id} className="hover:bg-muted/30">
                            <td className="px-3 py-2.5 font-medium text-foreground">
                              {isEditing ? (
                                <input
                                  type="text"
                                  value={editingExternalMemberName}
                                  onChange={(e) => setEditingExternalMemberName(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void handleSaveExternalMember(ext.id);
                                    } else if (e.key === 'Escape') {
                                      e.preventDefault();
                                      cancelEditingExternalMember();
                                    }
                                  }}
                                  aria-label={`Edit name for ${ext.full_name}`}
                                  className="h-7 w-full rounded border border-border bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                                  autoFocus
                                />
                              ) : (
                                ext.full_name
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              {isEditing ? (
                                <select
                                  value={editingExternalMemberRole}
                                  onChange={(e) =>
                                    setEditingExternalMemberRole(
                                      e.target.value as 'LEAD' | 'SUPERVISOR' | 'MEMBER'
                                    )
                                  }
                                  aria-label={`Edit role for ${ext.full_name}`}
                                  className="h-7 rounded border border-border bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                                >
                                  <option value="MEMBER">Member</option>
                                  <option value="LEAD">Lead</option>
                                  <option value="SUPERVISOR">Supervisor</option>
                                </select>
                              ) : (
                                <span
                                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${ext.role_label === 'LEAD'
                                    ? 'bg-warning/10 text-warning border border-warning/30'
                                    : ext.role_label === 'SUPERVISOR'
                                      ? 'bg-info/10 text-info border border-info/30'
                                      : 'bg-muted text-muted-foreground border border-border'
                                    }`}
                                >
                                  {ext.role_label === 'LEAD' && <Crown className="h-2.5 w-2.5" />}
                                  {ext.role_label}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-muted-foreground">
                              External (No Login)
                            </td>
                            {canManageMembers && (
                              <td className="px-3 py-2.5 text-right">
                                <div className="inline-flex items-center gap-1">
                                  {isEditing ? (
                                    <>
                                      <Tooltip title="Save changes">
                                        <button
                                          type="button"
                                          onClick={() => handleSaveExternalMember(ext.id)}
                                          disabled={
                                            isSavingExternalMember ||
                                            !editingExternalMemberName.trim()
                                          }
                                          aria-label={`Save ${ext.full_name}`}
                                          className="rounded p-1 text-success hover:bg-success/10 disabled:opacity-50"
                                        >
                                          <Check className="h-3.5 w-3.5" />
                                        </button>
                                      </Tooltip>
                                      <Tooltip title="Cancel">
                                        <button
                                          type="button"
                                          onClick={cancelEditingExternalMember}
                                          disabled={isSavingExternalMember}
                                          aria-label="Cancel editing member"
                                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                                        >
                                          <X className="h-3.5 w-3.5" />
                                        </button>
                                      </Tooltip>
                                    </>
                                  ) : (
                                    <>
                                      <Tooltip title="Edit member">
                                        <button
                                          type="button"
                                          onClick={() => startEditingExternalMember(ext)}
                                          aria-label={`Edit ${ext.full_name}`}
                                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                                        >
                                          <Edit2 className="h-3.5 w-3.5" />
                                        </button>
                                      </Tooltip>
                                      <Tooltip title="Remove member">
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveMember(ext.id)}
                                          aria-label={`Remove ${ext.full_name}`}
                                          className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      </Tooltip>
                                    </>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto rounded-md border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/40 font-mono text-[11px] font-semibold text-muted-foreground uppercase">
                    <tr>
                      <th className="px-3 py-2.5">User</th>
                      <th className="px-3 py-2.5">Email</th>
                      <th className="px-3 py-2.5">Role in Team</th>
                      {canManageMembers && <th className="px-3 py-2.5 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {selectedTeam.members.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="p-6 text-center text-muted-foreground">
                          No technicians or supervisors assigned to this team yet.
                        </td>
                      </tr>
                    ) : (
                      selectedTeam.members.map((member) => {
                        const isLead =
                          member.is_lead || member.membership_role === 'LEAD';
                        return (
                          <tr key={member.user_id} className="hover:bg-muted/30">
                            <td className="px-3 py-2.5 font-medium text-foreground">
                              {member.full_name}
                            </td>
                            <td className="px-3 py-2.5 text-muted-foreground font-mono">
                              {member.email}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[10px] uppercase font-bold text-muted-foreground">
                              {member.membership_role}
                            </td>
                            {canManageMembers && (
                              <td className="px-3 py-2.5 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  {isLead ? (
                                    <Tooltip title="Team Lead — click to clear">
                                      <button
                                        type="button"
                                        onClick={() => handleSetLead(null)}
                                        aria-label="Clear team lead"
                                        className="rounded p-1 text-warning hover:bg-warning/10"
                                      >
                                        <Crown className="h-3.5 w-3.5" />
                                      </button>
                                    </Tooltip>
                                  ) : (
                                    <Tooltip title="Promote to Team Lead">
                                      <button
                                        type="button"
                                        onClick={() => handleSetLead(member.user_id)}
                                        className="rounded px-2 py-1 text-[10px] font-semibold text-primary hover:bg-primary/10"
                                      >
                                        Set Lead
                                      </button>
                                    </Tooltip>
                                  )}
                                  <Tooltip title="Remove member">
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveMember(member.user_id)}
                                      aria-label="Remove member"
                                      className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </Tooltip>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-border">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setMembersDrawerOpen(false)}
              >
                Close
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

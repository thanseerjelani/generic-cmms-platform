import { useCallback, useEffect, useRef, useState } from 'react';
import { useInRouterContext, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Crown, Download, Filter, Lock, Mail, Plus, RefreshCw, RotateCw, Search, ShieldCheck, SlidersHorizontal, Trash2, Upload, UserCheck, UserPlus, Users, UserX, X, XCircle, Check } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { EmailField, NameField, PhoneField, SelectField, TextField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Tooltip } from '@/components/ui/Tooltip';
import {
  SortableTableHeader,
  TablePagination,
  sortTableItems,
  type SortDirection,
} from '@/components/ui/TablePagination';
import { teamsApi } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';
import { userEditSchema, userInviteSchema, type UserEditFormData, type UserInviteFormData } from '@/lib/validation';
import { useAuthStore } from '@/store/auth.store';
import { confirmAction } from '@/store/confirm.store';
import { toast } from '@/store/toast.store';
import type { InvitationOut, Role, Team, UserDetail, UserListItem } from '@/types/api';
import { UserExportModal } from '../components/UserExportModal';

interface UsersPageInternalProps {
  onInspect?: (user: UserListItem) => void;
  onBulkUpload?: () => void;
}

function UsersPageInternal({ onInspect, onBulkUpload }: UsersPageInternalProps) {
  const { user: currentUser, hasPermission } = useAuthStore();
  const canUpdate = hasPermission('users.update');
  const canDeactivate = hasPermission('users.deactivate');
  const canAssignRoles = hasPermission('users.assign_roles');
  const canReadTeams = hasPermission('teams.read');
  const canManageMembers = hasPermission('teams.manage_members');

  const [users, setUsers] = useState<UserListItem[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [invitations, setInvitations] = useState<InvitationOut[]>([]);
  const [isLoadingRoles, setIsLoadingRoles] = useState(false);
  const [rolesError, setRolesError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');

  // Export modal state
  const [exportModalOpen, setExportModalOpen] = useState(false);

  // KPI customization state
  const [kpiSettingsOpen, setKpiSettingsOpen] = useState(false);
  const [visibleKpis, setVisibleKpis] = useState({
    totalUsers: true,
    activeUsers: true,
    inactiveUsers: true,
    pendingInvitations: true,
  });
  const kpiSelectorRef = useRef<HTMLDivElement>(null);
  const [activeStatusFilter, setActiveStatusFilter] = useState<string>('');
  const [tableView, setTableView] = useState<'users' | 'invitations'>('users');

  // Close KPI selector on click outside
  useEffect(() => {
    if (!kpiSettingsOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setKpiSettingsOpen(false);
      }
    };
    const handleMouseDown = (e: MouseEvent) => {
      if (kpiSelectorRef.current && !kpiSelectorRef.current.contains(e.target as Node)) {
        setKpiSettingsOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [kpiSettingsOpen]);

  // Pagination
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [userSortField, setUserSortField] = useState<string | null>(null);
  const [userSortDir, setUserSortDir] = useState<SortDirection>('asc');
  const [inviteSortField, setInviteSortField] = useState<string | null>(null);
  const [inviteSortDir, setInviteSortDir] = useState<SortDirection>('asc');

  // Selected User Modal
  const [selectedUser, setSelectedUser] = useState<UserDetail | null>(null);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [roleToAssign, setRoleToAssign] = useState('');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isAssigningRole, setIsAssigningRole] = useState(false);

  // Invite Modal
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [isSubmittingInvite, setIsSubmittingInvite] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [createdInvitation, setCreatedInvitation] = useState<InvitationOut | null>(null);
  const [copied, setCopied] = useState(false);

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

  const {
    register: registerInvite,
    handleSubmit: handleSubmitInvite,
    control: controlInvite,
    reset: resetInvite,
    formState: { errors: inviteErrors },
  } = useForm<UserInviteFormData>({
    resolver: zodResolver(userInviteSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      full_name: '',
      email: '',
      role_code: 'TECHNICIAN',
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
        limit: 100,
      });
      setUsers(res.items);
      setError(null);
    } catch {
      setError('Unable to load user directory.');
    } finally {
      setIsLoading(false);
    }
  }, [search, statusFilter, roleFilter]);

  const loadInvitations = useCallback(async () => {
    try {
      const invsData = await usersApi.listInvitations();
      setInvitations(invsData);
      setError((current) => (current === 'Unable to load invitations.' ? null : current));
    } catch {
      setError('Unable to load invitations.');
    }
  }, []);

  useEffect(() => {
    void loadUsers();
    void loadInvitations();
  }, [loadUsers, loadInvitations]);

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
      const msg = errorObj.response?.data?.message || 'Failed to update profile.';
      setError(msg);
      toast.error(msg);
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

  // Invitation handlers
  const onInviteSubmit = async (data: UserInviteFormData) => {
    setIsSubmittingInvite(true);
    setError(null);
    setInviteError(null);

    try {
      const result = await usersApi.createInvitation({
        full_name: data.full_name.trim(),
        email: data.email.trim(),
        role_codes: [data.role_code],
        mobile_number: data.mobile_number || null,
        employee_id: data.employee_id || null,
      });

      setInviteModalOpen(false);
      setInviteError(null);
      resetInvite();
      setCreatedInvitation(result);
      await loadInvitations();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      const msg = errorObj.response?.data?.message || 'Failed to dispatch invitation.';
      setInviteError(msg);
      toast.error(msg);
    } finally {
      setIsSubmittingInvite(false);
    }
  };

  const handleResendInvitation = async (id: string) => {
    try {
      const res = await usersApi.resendInvitation(id);
      setCreatedInvitation(res);
      await loadInvitations();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Failed to resend invitation.');
    }
  };

  const handleRevokeInvitation = async (id: string) => {
    const { confirmed } = await confirmAction({
      title: 'Confirm Revoke',
      message: 'Are you sure you want to revoke this invitation? The token will become invalid.',
      confirmText: 'Revoke',
      variant: 'destructive',
      showRemarks: false,
    });
    if (!confirmed) return;
    try {
      await usersApi.revokeInvitation(id);
      await loadInvitations();
      toast.success('Invitation revoked.');
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      toast.error(errorObj.response?.data?.message || 'Failed to revoke invitation.');
    }
  };

  const copyActivationLink = (token: string) => {
    const link = `${window.location.origin}/invitations/accept?token=${encodeURIComponent(token)}`;
    navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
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

  // Assignable roles for invite form
  const assignableRoles = roles.filter((r) => r.is_assignable !== false);

  // KPI stats
  const totalUsersCount = users.length;
  const activeUsersCount = users.filter((u) => u.status === 'ACTIVE').length;
  const inactiveUsersCount = users.filter(
    (u) => u.status === 'SUSPENDED' || u.status === 'DISABLED'
  ).length;
  const pendingInvitationsCount = users.filter((u) => u.status === 'INVITED').length;

  // Apply KPI status filter per tab
  const filteredUsers = (() => {
    if (!activeStatusFilter) return users;
    if (activeStatusFilter === 'INACTIVE') {
      return users.filter((u) => u.status === 'SUSPENDED' || u.status === 'DISABLED');
    }
    if (activeStatusFilter === 'PENDING' || activeStatusFilter === 'INVITED') {
      return users.filter((u) => u.status === 'INVITED');
    }
    if (
      activeStatusFilter === 'ACCEPTED' ||
      activeStatusFilter === 'RESENT' ||
      activeStatusFilter === 'REVOKED' ||
      activeStatusFilter === 'EXPIRED'
    ) {
      return users;
    }
    return users.filter((u) => u.status === activeStatusFilter);
  })();

  const searchLower = search.trim().toLowerCase();
  const invitationStatuses = new Set(['PENDING', 'ACCEPTED', 'RESENT', 'REVOKED', 'EXPIRED']);
  const filteredInvitations = invitations.filter((inv) => {
    if (
      activeStatusFilter &&
      invitationStatuses.has(activeStatusFilter) &&
      inv.status !== activeStatusFilter
    ) {
      return false;
    }
    if (
      searchLower &&
      !inv.email.toLowerCase().includes(searchLower) &&
      !(inv.full_name ?? '').toLowerCase().includes(searchLower)
    ) {
      return false;
    }
    return true;
  });

  const getInvitationRoles = (inv: InvitationOut): string[] => {
    if (inv.roles && inv.roles.length > 0) return inv.roles;
    const matched = users.find((u) => u.id === inv.user_id);
    return matched?.roles ?? [];
  };

  const sortedUsers = sortTableItems(filteredUsers, userSortField, userSortDir, {
    full_name: (u) => u.full_name,
    employee_id: (u) => u.employee_id || u.user_code,
    email: (u) => u.email,
    mobile_number: (u) => u.mobile_number ?? '',
    roles: (u) => u.roles.join(', '),
    status: (u) => u.status,
  });

  const sortedInvitations = sortTableItems(filteredInvitations, inviteSortField, inviteSortDir, {
    full_name: (inv) => inv.full_name || inv.email,
    email: (inv) => inv.email,
    roles: (inv) => getInvitationRoles(inv).join(', '),
    status: (inv) => inv.status,
    expires_at: (inv) => inv.expires_at,
  });

  const handleUserSort = (field: string) => {
    if (userSortField === field) {
      setUserSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setUserSortField(field);
      setUserSortDir('asc');
    }
    setCurrentPage(1);
  };

  const handleInviteSort = (field: string) => {
    if (inviteSortField === field) {
      setInviteSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setInviteSortField(field);
      setInviteSortDir('asc');
    }
    setCurrentPage(1);
  };

  const paginatedUsers = sortedUsers.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );
  const paginatedInvitations = sortedInvitations.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );
  const activeTotal = tableView === 'users' ? filteredUsers.length : filteredInvitations.length;

  // Pagination
  const totalPages = Math.max(1, Math.ceil(activeTotal / pageSize));

  return (
    <div className="space-y-6">
      {/* KPI Cards & Top Actions */}
      <div className="flex flex-wrap items-center justify-end gap-2 mb-2">
        <div ref={kpiSelectorRef} className="relative">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setKpiSettingsOpen((prev) => !prev)}
            leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
            aria-expanded={kpiSettingsOpen}
            aria-haspopup="dialog"
          >
            Summary Cards ({Object.values(visibleKpis).filter(Boolean).length} visible)
          </Button>

          {kpiSettingsOpen && (
            <div
              role="dialog"
              aria-label="Select cards to display"
              className="absolute right-0 top-full z-30 mt-2 w-72 origin-top-right animate-dropdown-in rounded-lg border border-border bg-popover p-2 text-popover-foreground shadow-card-elevated"
            >
              <div className="mb-1 border-b border-border px-2 py-1.5 text-xs font-semibold text-foreground">
                Select cards to display
              </div>
              <div className="max-h-72 space-y-0.5 overflow-y-auto">
                {[
                  { id: 'totalUsers', label: 'Total Users', description: 'Total number of users' },
                  { id: 'activeUsers', label: 'Active Users', description: 'Users with ACTIVE status' },
                  { id: 'inactiveUsers', label: 'Inactive Users', description: 'Suspended or disabled users' },
                  { id: 'pendingInvitations', label: 'Pending Invitations', description: 'Users with INVITED status' },
                ].map((def) => {
                  const checked = visibleKpis[def.id as keyof typeof visibleKpis];
                  return (
                    <button
                      key={def.id}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={checked}
                      onClick={() => setVisibleKpis({ ...visibleKpis, [def.id]: !checked })}
                      className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                    >
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          checked
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-input bg-background'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-foreground">{def.label}</span>
                        <span className="block text-[10px] leading-snug text-muted-foreground">
                          {def.description}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void loadUsers();
            void loadInvitations();
          }}
          leftIcon={<RefreshCw className="h-4 w-4" />}
        >
          Refresh
        </Button>
        <Button
          variant="outline"
          size="sm"
          leftIcon={<Upload className="h-4 w-4" />}
          onClick={() => onBulkUpload?.()}
        >
          Bulk Upload
        </Button>
        <Button
          variant="outline"
          size="sm"
          leftIcon={<Download className="h-4 w-4" />}
          onClick={() => setExportModalOpen(true)}
        >
          Export
        </Button>
        {hasPermission('users.invite') && (
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setInviteError(null);
              setInviteModalOpen(true);
            }}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            Invite User
          </Button>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {visibleKpis.totalUsers && (
          <button
            type="button"
            onClick={() => {
              setTableView('users');
              setActiveStatusFilter('');
            }}
            aria-pressed={activeStatusFilter === ''}
            className={`group flex items-center gap-3.5 rounded-lg border bg-card p-3.5 text-left shadow-card transition-all hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              activeStatusFilter === ''
                ? 'border-primary/60 bg-primary/5 ring-1 ring-primary/40'
                : 'border-border hover:border-border/80'
            }`}
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-primary/10 border-primary/20">
              <Users className="h-5 w-5 text-primary" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-mono text-xl font-bold tabular-nums tracking-tight text-foreground">
                {totalUsersCount.toLocaleString()}
              </div>
              <div className="truncate text-xs font-medium text-muted-foreground">Total Users</div>
            </div>
          </button>
        )}
        {visibleKpis.activeUsers && (
          <button
            type="button"
            onClick={() => {
              setTableView('users');
              setActiveStatusFilter('ACTIVE');
            }}
            aria-pressed={activeStatusFilter === 'ACTIVE'}
            className={`group flex items-center gap-3.5 rounded-lg border bg-card p-3.5 text-left shadow-card transition-all hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              activeStatusFilter === 'ACTIVE'
                ? 'border-primary/60 bg-primary/5 ring-1 ring-primary/40'
                : 'border-border hover:border-border/80'
            }`}
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-success/10 border-success/20">
              <UserCheck className="h-5 w-5 text-success" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-mono text-xl font-bold tabular-nums tracking-tight text-foreground">
                {activeUsersCount.toLocaleString()}
              </div>
              <div className="truncate text-xs font-medium text-muted-foreground">Active Users</div>
            </div>
          </button>
        )}
        {visibleKpis.inactiveUsers && (
          <button
            type="button"
            onClick={() => {
              setTableView('users');
              setActiveStatusFilter('INACTIVE');
            }}
            aria-pressed={activeStatusFilter === 'INACTIVE'}
            className={`group flex items-center gap-3.5 rounded-lg border bg-card p-3.5 text-left shadow-card transition-all hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              activeStatusFilter === 'INACTIVE'
                ? 'border-primary/60 bg-primary/5 ring-1 ring-primary/40'
                : 'border-border hover:border-border/80'
            }`}
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-destructive/10 border-destructive/20">
              <UserX className="h-5 w-5 text-destructive" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-mono text-xl font-bold tabular-nums tracking-tight text-foreground">
                {inactiveUsersCount.toLocaleString()}
              </div>
              <div className="truncate text-xs font-medium text-muted-foreground">Inactive Users</div>
            </div>
          </button>
        )}
        {visibleKpis.pendingInvitations && (
          <button
            type="button"
            onClick={() => {
              setTableView('users');
              setActiveStatusFilter('INVITED');
            }}
            aria-pressed={activeStatusFilter === 'INVITED' || activeStatusFilter === 'PENDING'}
            className={`group flex items-center gap-3.5 rounded-lg border bg-card p-3.5 text-left shadow-card transition-all hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              activeStatusFilter === 'INVITED' || activeStatusFilter === 'PENDING'
                ? 'border-primary/60 bg-primary/5 ring-1 ring-primary/40'
                : 'border-border hover:border-border/80'
            }`}
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-warning/10 border-warning/20">
              <Mail className="h-5 w-5 text-warning" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-mono text-xl font-bold tabular-nums tracking-tight text-foreground">
                {pendingInvitationsCount.toLocaleString()}
              </div>
              <div className="truncate text-xs font-medium text-muted-foreground">Pending Invitations</div>
            </div>
          </button>
        )}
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
          <option value="INVITED">Invited</option>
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

        {/* Users / Invitations toggle */}
        <div className="flex rounded-md border border-border bg-muted/40 p-0.5" role="tablist" aria-label="Directory view">
          <button
            type="button"
            role="tab"
            aria-selected={tableView === 'users'}
            onClick={() => {
              setTableView('users');
              setCurrentPage(1);
            }}
            className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
              tableView === 'users'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Users ({users.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tableView === 'invitations'}
            onClick={() => {
              setTableView('invitations');
              setCurrentPage(1);
            }}
            className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
              tableView === 'invitations'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Invitations ({invitations.length})
          </button>
        </div>
      </div>

      {/* Users / Invitations Table */}
      <div className="rounded-md border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <div className="max-h-[500px] overflow-y-auto">
            {tableView === 'users' ? (
              <table className="w-full text-left text-xs sticky-header">
                <thead className="border-b border-border bg-card font-mono text-[11px] font-semibold text-muted-foreground uppercase sticky top-0 z-10">
                  <tr>
                    <th className="px-4 py-3 bg-card">Sl No</th>
                    <th className="px-4 py-3 bg-card">
                      <SortableTableHeader
                        label="Emp Name"
                        active={userSortField === 'full_name'}
                        direction={userSortDir}
                        onSort={() => handleUserSort('full_name')}
                      />
                    </th>
                    <th className="px-4 py-3 bg-card">
                      <SortableTableHeader
                        label="Emp ID"
                        active={userSortField === 'employee_id'}
                        direction={userSortDir}
                        onSort={() => handleUserSort('employee_id')}
                      />
                    </th>
                    <th className="px-4 py-3 bg-card">
                      <SortableTableHeader
                        label="Email"
                        active={userSortField === 'email'}
                        direction={userSortDir}
                        onSort={() => handleUserSort('email')}
                      />
                    </th>
                    <th className="px-4 py-3 bg-card">
                      <SortableTableHeader
                        label="Phone No"
                        active={userSortField === 'mobile_number'}
                        direction={userSortDir}
                        onSort={() => handleUserSort('mobile_number')}
                      />
                    </th>
                    <th className="px-4 py-3 bg-card">
                      <SortableTableHeader
                        label="Role"
                        active={userSortField === 'roles'}
                        direction={userSortDir}
                        onSort={() => handleUserSort('roles')}
                      />
                    </th>
                    <th className="px-4 py-3 bg-card">
                      <SortableTableHeader
                        label="Status"
                        active={userSortField === 'status'}
                        direction={userSortDir}
                        onSort={() => handleUserSort('status')}
                      />
                    </th>
                    <th className="px-4 py-3 bg-card text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {isLoading ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-muted-foreground">
                        <div className="inline-flex items-center gap-2">
                          <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                          Loading users...
                        </div>
                      </td>
                    </tr>
                  ) : paginatedUsers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-muted-foreground">
                        No users found.
                      </td>
                    </tr>
                  ) : (
                    paginatedUsers.map((u, index) => (
                      <tr key={u.id} className="hover:bg-muted/30 transition-colors">
                        <td className="px-4 py-3 font-mono text-muted-foreground">
                          {(currentPage - 1) * pageSize + index + 1}
                        </td>
                        <td className="px-4 py-3 font-medium text-foreground">{u.full_name}</td>
                        <td className="px-4 py-3 font-mono text-muted-foreground">
                          {u.employee_id || u.user_code}
                        </td>
                        <td className="px-4 py-3 font-mono text-muted-foreground">{u.email}</td>
                        <td className="px-4 py-3 font-mono text-muted-foreground">{u.mobile_number || '-'}</td>
                        <td className="px-4 py-3">
                          {u.roles && u.roles.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {u.roles.map((r) => (
                                <span
                                  key={r}
                                  className="inline-flex rounded bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-primary"
                                >
                                  {r}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                              u.status === 'ACTIVE'
                                ? 'bg-success/10 text-success'
                                : u.status === 'INVITED' || u.status === 'SUSPENDED'
                                ? 'bg-warning/10 text-warning'
                                : 'bg-destructive/10 text-destructive'
                            }`}
                          >
                            {u.status}
                          </span>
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
                            data-testid={`details-user-${u.employee_id || u.user_code}`}
                          >
                            Details
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left text-xs sticky-header">
                <thead className="border-b border-border bg-card font-mono text-[11px] font-semibold text-muted-foreground uppercase sticky top-0 z-10">
                  <tr>
                    <th className="px-4 py-3 bg-card">Sl No</th>
                    <th className="px-4 py-3 bg-card">
                      <SortableTableHeader
                        label="Name"
                        active={inviteSortField === 'full_name'}
                        direction={inviteSortDir}
                        onSort={() => handleInviteSort('full_name')}
                      />
                    </th>
                    <th className="px-4 py-3 bg-card">
                      <SortableTableHeader
                        label="Email"
                        active={inviteSortField === 'email'}
                        direction={inviteSortDir}
                        onSort={() => handleInviteSort('email')}
                      />
                    </th>
                    <th className="px-4 py-3 bg-card">
                      <SortableTableHeader
                        label="Role"
                        active={inviteSortField === 'roles'}
                        direction={inviteSortDir}
                        onSort={() => handleInviteSort('roles')}
                      />
                    </th>
                    <th className="px-4 py-3 bg-card">
                      <SortableTableHeader
                        label="Invitation Status"
                        active={inviteSortField === 'status'}
                        direction={inviteSortDir}
                        onSort={() => handleInviteSort('status')}
                      />
                    </th>
                    <th className="px-4 py-3 bg-card">
                      <SortableTableHeader
                        label="Expires At"
                        active={inviteSortField === 'expires_at'}
                        direction={inviteSortDir}
                        onSort={() => handleInviteSort('expires_at')}
                      />
                    </th>
                    <th className="px-4 py-3 bg-card text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {paginatedInvitations.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-muted-foreground">
                        No invitations found.
                      </td>
                    </tr>
                  ) : (
                    paginatedInvitations.map((inv, index) => {
                      const invRoles = getInvitationRoles(inv);
                      return (
                      <tr key={inv.id} className="hover:bg-muted/30 transition-colors">
                        <td className="px-4 py-3 font-mono text-muted-foreground">
                          {(currentPage - 1) * pageSize + index + 1}
                        </td>
                        <td className="px-4 py-3 font-medium text-foreground">
                          {inv.full_name || inv.email}
                        </td>
                        <td className="px-4 py-3 font-mono text-muted-foreground">{inv.email}</td>
                        <td className="px-4 py-3">
                          {invRoles.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {invRoles.map((r) => (
                                <span
                                  key={r}
                                  className="inline-flex rounded bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-primary"
                                >
                                  {r}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                              inv.status === 'ACCEPTED'
                                ? 'bg-success/10 text-success'
                                : inv.status === 'PENDING'
                                ? 'bg-warning/10 text-warning'
                                : inv.status === 'RESENT'
                                ? 'bg-primary/10 text-primary'
                                : 'bg-muted text-muted-foreground'
                            }`}
                          >
                            {inv.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {new Date(inv.expires_at).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3 text-right space-x-2">
                          {inv.status === 'PENDING' && hasPermission('users.invite') && (
                            <>
                              <Tooltip title="Resend invitation">
                                <button
                                  type="button"
                                  onClick={() => void handleResendInvitation(inv.id)}
                                  aria-label="Resend invitation"
                                  className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                                >
                                  <RotateCw className="h-3.5 w-3.5" />
                                </button>
                              </Tooltip>
                              <Tooltip title="Revoke invitation">
                                <button
                                  type="button"
                                  onClick={() => void handleRevokeInvitation(inv.id)}
                                  aria-label="Revoke invitation"
                                  className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                </button>
                              </Tooltip>
                            </>
                          )}
                        </td>
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Pagination */}
        {activeTotal > 0 && (
          <TablePagination
            page={currentPage}
            pageSize={pageSize}
            total={activeTotal}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setCurrentPage(1);
            }}
          />
        )}
      </div>

      {/* ── User Details & RBAC Management Modal ────────────────────────────── */}
      <Modal
        isOpen={userModalOpen && Boolean(selectedUser)}
        onClose={() => setUserModalOpen(false)}
        className="max-w-xl w-full max-h-[90vh] overflow-y-auto space-y-6"
      >
        {selectedUser && (
          <>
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
          </>
        )}
      </Modal>

      {/* ── Invite User Modal ───────────────────────────────────────────────────── */}
      <Modal
        isOpen={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
        className="sm:max-w-lg w-full p-0 overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[90vh] space-y-0"
      >
            <div className="flex items-center justify-between border-b border-border px-5 py-4 shrink-0">
              <h2 className="font-display text-base font-bold text-foreground">
                Invite User to CMMS
              </h2>
              <button
                type="button"
                onClick={() => setInviteModalOpen(false)}
                className="rounded-md p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 px-5 py-4">
              {inviteError && (
                <Alert type="error" title="Invitation Error" className="mb-4">
                  {inviteError}
                </Alert>
              )}
              <form
                id="invite-user-form"
                onSubmit={handleSubmitInvite(onInviteSubmit)}
                className="space-y-4"
                noValidate
              >
                <NameField
                  id="full_name"
                  label="Full Name"
                  required
                  placeholder="Enter Full Name"
                  error={inviteErrors.full_name?.message}
                  {...registerInvite('full_name')}
                />

                <EmailField
                  id="email"
                  label="Business Email"
                  required
                  placeholder="Enter Email"
                  error={inviteErrors.email?.message}
                  {...registerInvite('email')}
                />

                {isLoadingRoles && (
                  <div className="flex items-center gap-2 p-2.5 rounded-lg border border-border bg-muted/40 text-xs text-muted-foreground">
                    <RotateCw className="h-3.5 w-3.5 animate-spin text-primary" />
                    <span>Loading assignable roles...</span>
                  </div>
                )}

                {rolesError && (
                  <div className="flex items-center justify-between gap-2 p-3 rounded-lg border border-destructive/30 bg-destructive/10 text-xs text-destructive">
                    <div className="flex items-center gap-2">
                      <XCircle className="h-4 w-4 shrink-0" />
                      <span>{rolesError}</span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void loadRoles()}
                      leftIcon={<RotateCw className="h-3 w-3" />}
                    >
                      Retry
                    </Button>
                  </div>
                )}

                {!isLoadingRoles && !rolesError && assignableRoles.length === 0 && (
                  <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-400">
                    No assignable roles found for your account permissions.
                  </div>
                )}

                <SelectField
                  id="role_code"
                  label="Assigned System Role"
                  required
                  disabled={isLoadingRoles || Boolean(rolesError) || assignableRoles.length === 0}
                  options={assignableRoles.map((r) => ({
                    value: r.code,
                    label: `${r.name} (${r.code})`,
                  }))}
                  error={inviteErrors.role_code?.message}
                  {...registerInvite('role_code')}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <PhoneField
                    id="mobile_number"
                    name="mobile_number"
                    control={controlInvite}
                    label="Phone Number"
                    error={inviteErrors.mobile_number?.message}
                  />
                  <TextField
                    id="employee_id"
                    label="Employee ID"
                    placeholder="Enter Employee ID"
                    error={inviteErrors.employee_id?.message}
                    {...registerInvite('employee_id')}
                  />
                </div>
              </form>
            </div>

            <div className="flex justify-end gap-2 px-5 py-4 border-t border-border shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setInviteModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form="invite-user-form"
                variant="primary"
                size="sm"
                isLoading={isSubmittingInvite}
                disabled={isLoadingRoles || Boolean(rolesError) || assignableRoles.length === 0}
                leftIcon={<Mail className="h-3.5 w-3.5" />}
              >
                Send Invitation
              </Button>
            </div>
      </Modal>

      <UserExportModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        view={tableView}
        allUsers={filteredUsers}
        allInvitations={filteredInvitations}
        pageUsers={paginatedUsers}
        pageInvitations={paginatedInvitations}
      />

      {/* Dev Token Alert */}
      {createdInvitation?.dev_raw_token && (
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-bold text-primary uppercase">
              Local Development Token Generated
            </span>
            <button
              type="button"
              onClick={() => setCreatedInvitation(null)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Because this deployment is in local development mode without an SMTP provider, the raw
            invitation token is provided below for immediate testing.
          </p>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={createdInvitation.dev_raw_token}
              className="flex-1 rounded border border-border bg-card px-3 py-1 font-mono text-xs text-foreground select-all"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => copyActivationLink(createdInvitation.dev_raw_token!)}
              leftIcon={copied ? <UserCheck className="h-3.5 w-3.5 text-success" /> : <RotateCw className="h-3.5 w-3.5" />}
            >
              {copied ? 'Copied Link' : 'Copy Link'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function UsersPageRouted() {
  const navigate = useNavigate();
  return (
    <UsersPageInternal
      onInspect={(u) => navigate(`/users/${u.user_code}`)}
      onBulkUpload={() => navigate('/users/import')}
    />
  );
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


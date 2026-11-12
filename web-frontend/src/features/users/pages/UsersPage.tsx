import { useInRouterContext, useNavigate } from 'react-router-dom';

import { Alert } from '@/components/feedback/Alert';
import { Table } from '@/components/ui/Table';
import { useAuthStore } from '@/store/auth.store';
import type { UserListItem } from '@/types/api';

import { UsersDirectoryHeader } from '../components/directory/UsersDirectoryHeader';
import { UsersFilterBar } from '../components/directory/UsersFilterBar';
import { UserQuickViewModal } from '../components/directory/dialogs/UserQuickViewModal';
import { useUsersActions } from '../hooks/useUsersActions';
import { useUsersData } from '../hooks/useUsersData';
import { getUserTableColumns } from '../utils/users.columns';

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

  const {
    users,
    total,
    roles,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    roleFilter,
    setRoleFilter,
    isLoading,
    isLoadingRoles,
    error,
    setError,
    rolesError,
    loadUsers,
    loadRoles,
  } = useUsersData();

  const {
    selectedUser,
    userModalOpen,
    setUserModalOpen,
    userTeams,
    allOrgTeams,
    isLoadingTeams,
    isUpdatingStatus,
    isAssigningRole,
    isAssigningTeam,
    openUserDetails,
    handleUpdateProfile,
    handleStatusChange,
    handleAssignRole,
    handleRevokeRole,
    handleAddUserToTeam,
    handleRemoveUserFromTeam,
  } = useUsersActions({
    canReadTeams,
    loadUsers,
    setError,
  });

  const userColumns = getUserTableColumns({ onInspect, openUserDetails });

  return (
    <div className="space-y-6">
      <UsersDirectoryHeader total={total} />

      {error && (
        <Alert type="error" title="User Management Alert">
          {error}
        </Alert>
      )}

      <UsersFilterBar
        search={search}
        onSearchChange={setSearch}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        roleFilter={roleFilter}
        onRoleFilterChange={setRoleFilter}
        roles={roles}
        onApplyFilters={loadUsers}
      />

      {/* Users Table */}
      {isLoading ? (
        <div className="rounded-md border border-border bg-card p-8 text-center text-muted-foreground">
          <div className="inline-flex items-center gap-2">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            Loading users...
          </div>
        </div>
      ) : (
        <Table<UserListItem>
          columns={userColumns}
          data={users}
          rowKey="id"
          emptyMessage="No users found matching your search criteria."
        />
      )}

      {/* User Details & RBAC Management Modal */}
      <UserQuickViewModal
        isOpen={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        user={selectedUser}
        currentUser={currentUser}
        roles={roles}
        isLoadingRoles={isLoadingRoles}
        rolesError={rolesError}
        onRetryRoles={loadRoles}
        userTeams={userTeams}
        allOrgTeams={allOrgTeams}
        isLoadingTeams={isLoadingTeams}
        isUpdatingStatus={isUpdatingStatus}
        isAssigningRole={isAssigningRole}
        isAssigningTeam={isAssigningTeam}
        canUpdate={canUpdate}
        canDeactivate={canDeactivate}
        canAssignRoles={canAssignRoles}
        canReadTeams={canReadTeams}
        canManageMembers={canManageMembers}
        onUpdateProfile={handleUpdateProfile}
        onStatusChange={handleStatusChange}
        onAssignRole={handleAssignRole}
        onRevokeRole={handleRevokeRole}
        onAddUserToTeam={handleAddUserToTeam}
        onRemoveUserFromTeam={handleRemoveUserFromTeam}
      />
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

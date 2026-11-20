import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { BackButton } from '@/components/navigation/BackButton';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useAuthStore } from '@/store/auth.store';
import type { Role, Team } from '@/types/api';

import { UserDetailsHeader } from '../components/details/UserDetailsHeader';
import { UserDetailsTabs, type UserDetailsTabKey } from '../components/details/UserDetailsTabs';
import { UserOverviewTab } from '../components/details/UserOverviewTab';
import { UserPermissionsTab } from '../components/details/UserPermissionsTab';
import { UserTeamsTab } from '../components/details/UserTeamsTab';
import { UserLocationScopeTab } from '../components/details/UserLocationScopeTab';
import { AddUserToTeamModal } from '../components/details/dialogs/AddUserToTeamModal';
import { AssignRoleModal } from '../components/details/dialogs/AssignRoleModal';
import { ChangeUserEmailModal } from '../components/details/dialogs/ChangeUserEmailModal';
import { EditUserProfileModal } from '../components/details/dialogs/EditUserProfileModal';
import { useUserDetailsActions } from '../hooks/useUserDetailsActions';
import { useUserDetailsData } from '../hooks/useUserDetailsData';

export function UserDetailsPage() {
  const { userIdentifier } = useParams<{ userIdentifier: string }>();
  const { user: currentUser, hasPermission } = useAuthStore();

  const canUpdate = hasPermission('users.manage_profiles');
  const canDeactivate = hasPermission('users.deactivate');
  const canAssignRoles = hasPermission('users.assign_roles');
  const canReadTeams = hasPermission('teams.read');
  const canManageMembers = hasPermission('teams.manage_members');
  const canManageScopes = hasPermission('locations.manage_scopes');

  const [activeTab, setActiveTab] = useState<UserDetailsTabKey>('overview');

  const {
    user,
    setUser,
    pendingEmailChange,
    setPendingEmailChange,
    effectivePerms,
    userTeams,
    departments,
    assignableRoles,
    assignableTeams,
    isLoading,
    isLoadingPerms,
    isLoadingTeams,
    error,
    loadUserData,
    loadPermissionsData,
    loadTeamsData,
    loadRoles,
  } = useUserDetailsData({
    userIdentifier,
    canReadTeams,
    canManageMembers,
    canAssignRoles,
  });

  const isSelf = Boolean(
    currentUser &&
    user &&
    currentUser.id === user.id
  );

  const {
    isSubmittingAction,
    isSubmittingEmail,
    feedback,
    updateProfile,
    initiateEmailChange,
    resendEmailChange,
    cancelEmailChange,
    updateStatus,
    assignRole,
    revokeRole,
    addUserToTeam,
    removeUserFromTeam,
  } = useUserDetailsActions({
    user,
    setUser,
    setPendingEmailChange,
    loadUserData,
    loadPermissionsData,
    loadTeamsData,
    loadRoles,
  });

  // Dialog & Action Targets
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [assignRoleModalOpen, setAssignRoleModalOpen] = useState(false);
  const [addTeamModalOpen, setAddTeamModalOpen] = useState(false);

  const [roleToRevoke, setRoleToRevoke] = useState<Role | null>(null);
  const [statusConfirmTarget, setStatusConfirmTarget] = useState<'SUSPENDED' | 'ACTIVE' | null>(null);
  const [teamToRemove, setTeamToRemove] = useState<Team | null>(null);

  // Handlers
  const handleUpdateStatus = async () => {
    if (!statusConfirmTarget) return;
    const success = await updateStatus(statusConfirmTarget);
    if (success) {
      setStatusConfirmTarget(null);
    }
  };

  const handleRevokeRole = async () => {
    if (!roleToRevoke) return;
    const success = await revokeRole(roleToRevoke);
    if (success) {
      setRoleToRevoke(null);
    }
  };

  const handleRemoveUserFromTeam = async () => {
    if (!teamToRemove) return;
    const success = await removeUserFromTeam(teamToRemove);
    if (success) {
      setTeamToRemove(null);
    }
  };

  if (isLoading) {
    return (
      <SubPageContainer data-testid="user-details-page">
        <div className="py-20 text-center text-xs text-muted-foreground flex flex-col items-center justify-center gap-3">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span className="font-medium">Loading user profile and authorizations...</span>
        </div>
      </SubPageContainer>
    );
  }

  if (error || !user) {
    return (
      <SubPageContainer data-testid="user-details-page">
        <div className="max-w-xl mx-auto py-12 space-y-4">
          <Alert type="error" title="User Not Found">
            {error || 'Unable to locate the specified user in your organization.'}
          </Alert>
          <div className="text-center">
            <BackButton
              to="/users"
              label="Back to Users Directory"
              data-testid="back-to-users-btn"
            />
          </div>
        </div>
      </SubPageContainer>
    );
  }

  return (
    <SubPageContainer data-testid="user-details-page">
      <UserDetailsHeader
        user={user}
        isSelf={isSelf}
        canUpdate={canUpdate}
        canDeactivate={canDeactivate}
        onEditProfile={() => setEditModalOpen(true)}
        onChangeEmail={() => setEmailModalOpen(true)}
        onSuspend={() => setStatusConfirmTarget('SUSPENDED')}
        onReactivate={() => setStatusConfirmTarget('ACTIVE')}
      />

      {feedback && (
        <Alert type={feedback.type} title={feedback.type === 'success' ? 'Success' : 'Notice'}>
          {feedback.message}
        </Alert>
      )}

      <UserDetailsTabs
        activeTab={activeTab}
        onTabChange={setActiveTab}
        effectivePermissionCount={effectivePerms?.total_permissions}
        teamCount={userTeams.length}
        canManageScopes={canManageScopes}
      />

      {/* ── Active Tab Content ────────────────────────────────────────────── */}
      {activeTab === 'overview' && (
        <UserOverviewTab
          user={user}
          departments={departments}
          pendingEmailChange={pendingEmailChange}
          canUpdate={canUpdate}
          isSubmittingAction={isSubmittingAction}
          onOpenEmailChangeModal={() => setEmailModalOpen(true)}
          onResendEmailChange={() => void resendEmailChange()}
          onCancelEmailChange={() => void cancelEmailChange()}
        />
      )}

      {activeTab === 'permissions' && (
        <UserPermissionsTab
          user={user}
          effectivePerms={effectivePerms}
          isLoadingPerms={isLoadingPerms}
          canAssignRoles={canAssignRoles}
          isSelf={isSelf}
          onOpenAssignRole={() => setAssignRoleModalOpen(true)}
          onOpenRevokeRole={(role) => setRoleToRevoke(role)}
          onRefreshMatrix={() => void loadPermissionsData()}
        />
      )}

      {activeTab === 'teams' && (
        <UserTeamsTab
          user={user}
          userTeams={userTeams}
          isLoadingTeams={isLoadingTeams}
          canManageMembers={canManageMembers}
          onOpenAddTeam={() => setAddTeamModalOpen(true)}
          onOpenRemoveTeam={(team) => setTeamToRemove(team)}
        />
      )}

      {activeTab === 'location_scope' && (
        <UserLocationScopeTab user={user} isSelf={isSelf} />
      )}

      {/* ── MODALS & FORMS ───────────────────────────────────────────────── */}

      {/* 1. Edit User Profile Form Modal */}
      <EditUserProfileModal
        isOpen={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        user={user}
        departments={departments}
        isSubmitting={isSubmittingAction}
        onSubmit={updateProfile}
      />

      {/* 2. Email Change Form Modal */}
      <ChangeUserEmailModal
        isOpen={emailModalOpen}
        onClose={() => setEmailModalOpen(false)}
        user={user}
        isSubmitting={isSubmittingEmail}
        onSubmit={initiateEmailChange}
      />

      {/* 3. Assign Role Picker Modal */}
      <AssignRoleModal
        isOpen={assignRoleModalOpen}
        onClose={() => setAssignRoleModalOpen(false)}
        user={user}
        assignableRoles={assignableRoles}
        isSubmitting={isSubmittingAction}
        onSubmit={assignRole}
      />

      {/* 4. Add to Team Picker Modal */}
      <AddUserToTeamModal
        isOpen={addTeamModalOpen}
        onClose={() => setAddTeamModalOpen(false)}
        user={user}
        assignableTeams={assignableTeams}
        isSubmitting={isSubmittingAction}
        onSubmit={addUserToTeam}
      />

      {/* ── GLOBAL CONFIRM DIALOGS ────────────────────────────────────────── */}

      {/* 5. Revoke Role Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(roleToRevoke)}
        onClose={() => setRoleToRevoke(null)}
        onConfirm={handleRevokeRole}
        title={roleToRevoke ? `Revoke Role '${roleToRevoke.name}'?` : 'Revoke Role?'}
        description={
          roleToRevoke
            ? `Are you sure you want to revoke this role from ${user.full_name}? Permissions granted solely by this role will be removed immediately.`
            : undefined
        }
        variant="destructive"
        confirmText="Revoke Role"
        cancelText="Cancel"
        isLoading={isSubmittingAction}
        data-testid="revoke-role-confirm-dialog"
      >
        {roleToRevoke?.code === 'ADMIN' && (
          <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning-foreground flex items-start gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-warning mt-0.5" />
            <span>
              <strong>Last-Admin Protection:</strong> The backend strictly prevents revoking the
              Admin role if this is the last remaining active Administrator in the organization.
            </span>
          </div>
        )}
      </ConfirmDialog>

      {/* 6. Status Transition Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(statusConfirmTarget)}
        onClose={() => setStatusConfirmTarget(null)}
        onConfirm={handleUpdateStatus}
        title={
          statusConfirmTarget === 'SUSPENDED'
            ? 'Suspend Account?'
            : 'Reactivate Account?'
        }
        description={
          statusConfirmTarget === 'SUSPENDED'
            ? `Suspending this account will immediately revoke all active sessions for ${user.full_name}. The user will not be able to log in until reactivated.`
            : statusConfirmTarget === 'ACTIVE'
              ? `Reactivating this account will restore access for ${user.full_name} using their existing credentials.`
              : undefined
        }
        variant={statusConfirmTarget === 'SUSPENDED' ? 'warning' : 'primary'}
        confirmText={statusConfirmTarget === 'SUSPENDED' ? 'Suspend Account' : 'Reactivate Account'}
        cancelText="Cancel"
        isLoading={isSubmittingAction}
        data-testid="status-transition-confirm-dialog"
      >
        {statusConfirmTarget === 'SUSPENDED' && user.roles.some((r) => r.code === 'ADMIN') && (
          <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning-foreground flex items-start gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-warning mt-0.5" />
            <span>
              <strong>Last-Admin Protection:</strong> The backend strictly prevents suspending an
              Administrator if they are the last remaining active Administrator in the organization.
            </span>
          </div>
        )}
      </ConfirmDialog>

      {/* 7. Remove User From Team Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(teamToRemove)}
        onClose={() => setTeamToRemove(null)}
        onConfirm={handleRemoveUserFromTeam}
        title={teamToRemove ? `Remove from '${teamToRemove.name}'?` : 'Remove from Team?'}
        description={
          teamToRemove
            ? `Are you sure you want to remove ${user.full_name} from team '${teamToRemove.name}'?`
            : undefined
        }
        variant="destructive"
        confirmText="Remove Member"
        cancelText="Cancel"
        isLoading={isSubmittingAction}
        data-testid="remove-team-confirm-dialog"
      />
    </SubPageContainer>
  );
}

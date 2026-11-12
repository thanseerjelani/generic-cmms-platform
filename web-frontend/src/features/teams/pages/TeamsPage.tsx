import { Alert } from '@/components/feedback/Alert';
import { Table } from '@/components/ui/Table';
import { useAuthStore } from '@/store/auth.store';
import type { Team } from '@/types/api';

import { TeamsHeader } from '../components/TeamsHeader';
import { TeamModal } from '../components/dialogs/TeamModal';
import { TeamRosterModal } from '../components/dialogs/TeamRosterModal';
import { useTeamsActions } from '../hooks/useTeamsActions';
import { useTeamsData } from '../hooks/useTeamsData';
import { getTeamMemberTableColumns, getTeamTableColumns } from '../utils/teams.columns';

export function TeamsPage() {
  const { hasPermission } = useAuthStore();
  const canCreate = hasPermission('teams.create');
  const canUpdate = hasPermission('teams.update');
  const canManageMembers = hasPermission('teams.manage_members');

  const { teams, departments, allUsers, isLoading, error, setError, loadData } = useTeamsData();

  const {
    teamModalOpen,
    editingTeam,
    isSubmittingTeam,
    selectedTeam,
    membersDrawerOpen,
    isAddingMember,
    openCreateTeamModal,
    openEditTeamModal,
    closeTeamModal,
    openMembersDrawer,
    closeMembersDrawer,
    handleSaveTeam,
    handleAddMember,
    handleRemoveMember,
    handleSetLead,
  } = useTeamsActions({
    loadData,
    setError,
    canManageMembers,
  });

  const teamColumns = getTeamTableColumns({
    canUpdate,
    onOpenRoster: openMembersDrawer,
    onEditTeam: openEditTeamModal,
  });

  const memberColumns = getTeamMemberTableColumns({
    canManageMembers,
    onSetLead: handleSetLead,
    onRemoveMember: handleRemoveMember,
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <TeamsHeader canCreate={canCreate} onCreateClick={openCreateTeamModal} />

      {error && (
        <Alert type="error" title="Team Operation Alert">
          {error}
        </Alert>
      )}

      {/* Teams Grid / Table */}
      {isLoading ? (
        <div className="rounded-md border border-border bg-card p-8 text-center text-muted-foreground">
          <div className="inline-flex items-center gap-2">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            Loading maintenance teams...
          </div>
        </div>
      ) : (
        <Table<Team>
          columns={teamColumns}
          data={teams}
          rowKey="id"
          emptyMessage='No maintenance teams defined. Click "Create Team" to form an operational crew.'
        />
      )}

      {/* Create / Edit Team Modal */}
      <TeamModal
        isOpen={teamModalOpen}
        onClose={closeTeamModal}
        editingTeam={editingTeam}
        departments={departments}
        allUsers={allUsers}
        canManageMembers={canManageMembers}
        isSubmitting={isSubmittingTeam}
        onSubmit={handleSaveTeam}
      />

      {/* Team Members / Roster Modal */}
      <TeamRosterModal
        isOpen={membersDrawerOpen}
        onClose={closeMembersDrawer}
        selectedTeam={selectedTeam}
        allUsers={allUsers}
        canManageMembers={canManageMembers}
        memberColumns={memberColumns}
        isAddingMember={isAddingMember}
        onAddMember={handleAddMember}
      />
    </div>
  );
}

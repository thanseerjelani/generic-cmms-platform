import { Alert } from '@/components/feedback/Alert';
import { Table } from '@/components/ui/Table';
import { useAuthStore } from '@/store/auth.store';
import type { InvitationOut } from '@/types/api';

import { DevTokenAlert } from '../components/invitations/DevTokenAlert';
import { InvitationsFilterBar } from '../components/invitations/InvitationsFilterBar';
import { InvitationsHeader } from '../components/invitations/InvitationsHeader';
import { InviteUserModal } from '../components/invitations/dialogs/InviteUserModal';
import { useInvitationsActions } from '../hooks/useInvitationsActions';
import { useInvitationsData } from '../hooks/useInvitationsData';
import { getInvitationTableColumns } from '../utils/invitations.columns';

export function InvitationsPage() {
  const { hasPermission } = useAuthStore();
  const canInvite = hasPermission('users.invite');

  const {
    invitations,
    departments,
    assignableRoles,
    statusFilter,
    setStatusFilter,
    isLoading,
    error,
    setError,
    isRolesLoading,
    rolesError,
    loadRoles,
    loadData,
  } = useInvitationsData();

  const {
    inviteModalOpen,
    openInviteModal,
    closeInviteModal,
    isSubmitting,
    createdInvitation,
    setCreatedInvitation,
    copied,
    handleInviteSubmit,
    handleResend,
    handleRevoke,
    copyActivationLink,
  } = useInvitationsActions({
    loadData,
    setError,
  });

  const invitationColumns = getInvitationTableColumns({
    canInvite,
    onResend: handleResend,
    onRevoke: handleRevoke,
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <InvitationsHeader canInvite={canInvite} onInviteClick={openInviteModal} />

      {error && (
        <Alert type="error" title="Invitation Notice">
          {error}
        </Alert>
      )}

      {/* Dev Token Alert Dialog */}
      <DevTokenAlert
        invitation={createdInvitation}
        copied={copied}
        onCopy={copyActivationLink}
        onDismiss={() => setCreatedInvitation(null)}
      />

      {/* Filter Bar */}
      <InvitationsFilterBar
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
      />

      {/* Table */}
      {isLoading ? (
        <div className="rounded-md border border-border bg-card p-8 text-center text-muted-foreground">
          <div className="inline-flex items-center gap-2">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            Loading invitations...
          </div>
        </div>
      ) : (
        <Table<InvitationOut>
          columns={invitationColumns}
          data={invitations}
          rowKey="id"
          emptyMessage='No invitations found. Click "Invite Employee" to issue your first invite.'
        />
      )}

      {/* Invite Modal Dialog */}
      <InviteUserModal
        isOpen={inviteModalOpen}
        onClose={closeInviteModal}
        departments={departments}
        assignableRoles={assignableRoles}
        isRolesLoading={isRolesLoading}
        rolesError={rolesError}
        onRetryRoles={loadRoles}
        isSubmitting={isSubmitting}
        onSubmit={handleInviteSubmit}
      />
    </div>
  );
}

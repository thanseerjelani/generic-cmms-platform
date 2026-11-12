import { useState } from 'react';
import { UserPlus, X } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { Table, type TableColumn } from '@/components/ui/Table';
import type { Team, TeamMember, UserListItem } from '@/types/api';

export interface TeamRosterModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedTeam: (Team & { members: TeamMember[] }) | null;
  allUsers: UserListItem[];
  canManageMembers: boolean;
  memberColumns: TableColumn<TeamMember>[];
  isAddingMember: boolean;
  onAddMember: (userId: string, role: 'LEAD' | 'SUPERVISOR' | 'MEMBER') => Promise<boolean>;
}

export function TeamRosterModal({
  isOpen,
  onClose,
  selectedTeam,
  allUsers,
  canManageMembers,
  memberColumns,
  isAddingMember,
  onAddMember,
}: TeamRosterModalProps) {
  const [selectedUserIdToAdd, setSelectedUserIdToAdd] = useState('');
  const [selectedRoleToAdd, setSelectedRoleToAdd] = useState<'LEAD' | 'SUPERVISOR' | 'MEMBER'>('MEMBER');

  if (!isOpen || !selectedTeam) return null;

  const handleAddSubmit = async () => {
    if (!selectedUserIdToAdd) return;
    const ok = await onAddMember(selectedUserIdToAdd, selectedRoleToAdd);
    if (ok) {
      setSelectedUserIdToAdd('');
      setSelectedRoleToAdd('MEMBER');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-background/80 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-2xl rounded-lg border border-border bg-card p-6 shadow-xl z-10 space-y-5 max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div>
            <h2 className="font-display text-base font-bold text-foreground">
              Team Roster: {selectedTeam.name}
            </h2>
            <span className="font-mono text-xs text-muted-foreground">
              {selectedTeam.team_code}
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

        {/* Add Member Bar */}
        {canManageMembers && (
          <div className="rounded-md border border-border bg-muted/20 p-3 space-y-3">
            <span className="text-[11px] font-mono font-semibold uppercase text-muted-foreground">
              Add User to Team Roster
            </span>
            <div className="flex flex-col sm:flex-row gap-2">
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
                disabled={!selectedUserIdToAdd}
                isLoading={isAddingMember}
                onClick={handleAddSubmit}
                leftIcon={<UserPlus className="h-3.5 w-3.5" />}
              >
                Add
              </Button>
            </div>
          </div>
        )}

        {/* Members List */}
        <div className="flex-1 overflow-y-auto">
          <Table<TeamMember>
            columns={memberColumns}
            data={selectedTeam.members}
            rowKey="user_id"
            emptyMessage="No technicians or supervisors assigned to this team yet."
          />
        </div>

        <div className="flex justify-end pt-2 border-t border-border">
          <Button
            variant="secondary"
            size="sm"
            onClick={onClose}
          >
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}


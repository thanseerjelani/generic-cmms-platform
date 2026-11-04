import React, { useEffect, useState } from 'react';
import { Users, X } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { Team, UserDetail } from '@/types/api';

export interface AddUserToTeamModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserDetail;
  assignableTeams: Team[];
  isSubmitting?: boolean;
  onSubmit: (teamId: string) => Promise<boolean>;
}

export const AddUserToTeamModal: React.FC<AddUserToTeamModalProps> = ({
  isOpen,
  onClose,
  user,
  assignableTeams,
  isSubmitting = false,
  onSubmit,
}) => {
  const [selectedTeamId, setSelectedTeamId] = useState('');

  useEffect(() => {
    if (isOpen) {
      setSelectedTeamId('');
    }
  }, [isOpen]);

  const handleAdd = async () => {
    if (!selectedTeamId || isSubmitting) return;
    const success = await onSubmit(selectedTeamId);
    if (success) {
      setSelectedTeamId('');
      onClose();
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={isSubmitting ? () => {} : onClose}>
      <div className="flex items-center justify-between border-b border-border pb-3">
        <h3 className="text-base font-bold text-foreground flex items-center gap-2">
          <Users className="h-4 w-4 text-primary" />
          Add to Operational Team
        </h3>
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          className="text-muted-foreground hover:text-foreground disabled:opacity-50"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Assign <strong className="text-foreground">{user.full_name}</strong> to a maintenance team.
        </p>

        <select
          value={selectedTeamId}
          onChange={(e) => setSelectedTeamId(e.target.value)}
          disabled={isSubmitting}
          className="h-10 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-testid="add-team-select"
        >
          <option value="">Select Team...</option>
          {assignableTeams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({t.team_code})
            </option>
          ))}
        </select>

        {assignableTeams.length === 0 && (
          <p className="text-xs text-warning">
            User is already a member of all active teams in the organization.
          </p>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onClose}
          disabled={isSubmitting}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={handleAdd}
          disabled={!selectedTeamId || isSubmitting}
          isLoading={isSubmitting}
        >
          Add Member
        </Button>
      </div>
    </Modal>
  );
};


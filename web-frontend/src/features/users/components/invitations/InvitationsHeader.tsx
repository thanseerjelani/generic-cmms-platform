import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export interface InvitationsHeaderProps {
  canInvite: boolean;
  onInviteClick: () => void;
}

export function InvitationsHeader({ canInvite, onInviteClick }: InvitationsHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-4">
      <div>
        <h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
          User Invitations
        </h1>
        <p className="text-xs text-muted-foreground">
          Invite employees and technicians, track token status, and handle dispatch lifecycles.
        </p>
      </div>

      {canInvite && (
        <Button
          variant="primary"
          size="sm"
          onClick={onInviteClick}
          leftIcon={<Plus className="h-4 w-4" />}
        >
          Invite Employee
        </Button>
      )}
    </div>
  );
}


import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export interface TeamsHeaderProps {
  canCreate: boolean;
  onCreateClick: () => void;
}

export function TeamsHeader({ canCreate, onCreateClick }: TeamsHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-4">
      <div>
        <h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
          Maintenance Teams
        </h1>
        <p className="text-xs text-muted-foreground">
          Manage multi-disciplinary maintenance crews, team leads, and technician rosters.
        </p>
      </div>

      {canCreate && (
        <Button
          variant="primary"
          size="sm"
          onClick={onCreateClick}
          leftIcon={<Plus className="h-4 w-4" />}
        >
          Create Team
        </Button>
      )}
    </div>
  );
}


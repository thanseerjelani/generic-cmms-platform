import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export interface ShiftsHeaderProps {
  canManage: boolean;
  onCreateClick: () => void;
}

export function ShiftsHeader({ canManage, onCreateClick }: ShiftsHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-4">
      <div>
        <h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
          Operational Shifts
        </h1>
        <p className="text-xs text-muted-foreground">
          Configure working hours, handover intervals, and technician shifts.
        </p>
      </div>

      {canManage && (
        <Button
          variant="primary"
          size="sm"
          onClick={onCreateClick}
          leftIcon={<Plus className="h-4 w-4" />}
        >
          Create Shift
        </Button>
      )}
    </div>
  );
}


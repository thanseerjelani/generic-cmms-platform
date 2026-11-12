import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export interface DepartmentsHeaderProps {
  canManage: boolean;
  onCreateClick: () => void;
}

export function DepartmentsHeader({ canManage, onCreateClick }: DepartmentsHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-4">
      <div>
        <h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
          Departments
        </h1>
        <p className="text-xs text-muted-foreground">
          Manage organizational plant divisions and maintenance allocations.
        </p>
      </div>

      {canManage && (
        <Button
          variant="primary"
          size="sm"
          onClick={onCreateClick}
          leftIcon={<Plus className="h-4 w-4" />}
        >
          Create Department
        </Button>
      )}
    </div>
  );
}


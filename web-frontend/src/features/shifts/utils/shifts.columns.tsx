import { Edit2, PowerOff } from 'lucide-react';
import type { TableColumn } from '@/components/ui/Table';
import type { Shift } from '@/types/api';

export interface ShiftTableActions {
  canManage: boolean;
  onEdit: (shift: Shift) => void;
  onDeactivate: (shiftId: string) => void | Promise<unknown>;
}

/**
 * Column descriptors for the Shifts data table.
 */
export function getShiftTableColumns(actions: ShiftTableActions): TableColumn<Shift>[] {
  const columns: TableColumn<Shift>[] = [
    {
      key: 'shift_code',
      title: 'Code',
      sortable: true,
      className: 'font-mono font-semibold text-foreground',
    },
    {
      key: 'name',
      title: 'Name',
      sortable: true,
      className: 'font-medium text-foreground',
    },
    {
      key: 'timing',
      title: 'Timing',
      className: 'font-mono text-muted-foreground',
      render: (shift) => `${shift.start_time.slice(0, 5)} – ${shift.end_time.slice(0, 5)}`,
    },
    {
      key: 'crosses_midnight',
      title: 'Midnight',
      render: (shift) =>
        shift.crosses_midnight ? (
          <span className="rounded bg-warning/10 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
            Crosses 00:00
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'status',
      title: 'Status',
      render: (shift) => (
        <span
          className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
            shift.status === 'ACTIVE'
              ? 'bg-success/10 text-success'
              : 'bg-muted text-muted-foreground'
          }`}
        >
          {shift.status}
        </span>
      ),
    },
  ];

  if (actions.canManage) {
    columns.push({
      key: 'actions',
      title: 'Actions',
      align: 'right',
      render: (shift) => (
        <div className="space-x-2">
          <button
            type="button"
            onClick={() => actions.onEdit(shift)}
            aria-label="Edit shift"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Edit2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void actions.onDeactivate(shift.id)}
            aria-label="Deactivate shift"
            className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <PowerOff className="h-3.5 w-3.5" />
          </button>
        </div>
      ),
    });
  }

  return columns;
}


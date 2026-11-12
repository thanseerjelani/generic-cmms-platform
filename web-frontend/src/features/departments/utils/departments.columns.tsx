import { Archive, Edit2 } from 'lucide-react';
import type { TableColumn } from '@/components/ui/Table';
import type { Department } from '@/types/api';

export interface DepartmentTableActions {
  canManage: boolean;
  onEdit: (department: Department) => void;
  onArchive: (departmentId: string) => void | Promise<unknown>;
}

/**
 * Column descriptors for the Departments data table.
 */
export function getDepartmentTableColumns(actions: DepartmentTableActions): TableColumn<Department>[] {
  const columns: TableColumn<Department>[] = [
    {
      key: 'department_code',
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
      key: 'description',
      title: 'Description',
      className: 'text-muted-foreground max-w-xs truncate',
      render: (dept) => dept.description || '—',
    },
    {
      key: 'status',
      title: 'Status',
      render: (dept) => (
        <span
          className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
            dept.status === 'ACTIVE'
              ? 'bg-success/10 text-success'
              : 'bg-muted text-muted-foreground'
          }`}
        >
          {dept.status}
        </span>
      ),
    },
  ];

  if (actions.canManage) {
    columns.push({
      key: 'actions',
      title: 'Actions',
      align: 'right',
      render: (dept) => (
        <div className="space-x-2">
          <button
            type="button"
            onClick={() => actions.onEdit(dept)}
            aria-label="Edit department"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Edit2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void actions.onArchive(dept.id)}
            aria-label="Archive department"
            className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Archive className="h-3.5 w-3.5" />
          </button>
        </div>
      ),
    });
  }

  return columns;
}


import { Button } from '@/components/ui/Button';
import type { TableColumn } from '@/components/ui/Table';
import { formatRoleName } from '@/lib/utils';
import type { UserListItem } from '@/types/api';

export interface UserTableActions {
  onInspect?: (user: UserListItem) => void;
  openUserDetails?: (userId: string) => void;
}

/**
 * Column descriptors for the Users Directory data table.
 */
export function getUserTableColumns(actions: UserTableActions): TableColumn<UserListItem>[] {
  return [
    {
      key: 'user_code',
      title: 'Code',
      sortable: true,
      className: 'font-mono font-semibold',
    },
    {
      key: 'full_name',
      title: 'Employee',
      sortable: true,
      className: 'font-medium',
    },
    {
      key: 'email',
      title: 'Email',
      sortable: true,
      className: 'font-mono text-muted-foreground',
    },
    {
      key: 'status',
      title: 'Status',
      align: 'center',
      render: (u) => (
        <span
          className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
            u.status === 'ACTIVE'
              ? 'bg-success/10 text-success'
              : u.status === 'SUSPENDED'
              ? 'bg-warning/10 text-warning'
              : 'bg-destructive/10 text-destructive'
          }`}
        >
          {u.status}
        </span>
      ),
    },
    {
      key: 'roles',
      title: 'Granted Roles',
      render: (u) => (
        <div className="flex flex-wrap gap-1">
          {u.roles.map((r) => (
            <span
              key={r}
              className="rounded bg-muted px-2 py-0.5 font-sans text-xs font-semibold text-foreground border border-border/60"
            >
              {formatRoleName(r)}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: 'actions',
      title: 'Details',
      align: 'right',
      render: (u) => (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            if (actions.onInspect) {
              actions.onInspect(u);
            } else if (actions.openUserDetails) {
              void actions.openUserDetails(u.id);
            }
          }}
          data-testid={`inspect-user-${u.user_code}`}
        >
          Inspect
        </Button>
      ),
    },
  ];
}


import { RotateCw, XCircle } from 'lucide-react';
import type { TableColumn } from '@/components/ui/Table';
import type { InvitationOut } from '@/types/api';

export interface InvitationTableActions {
  canInvite: boolean;
  onResend: (id: string) => void | Promise<unknown>;
  onRevoke: (id: string) => void | Promise<unknown>;
}

/**
 * Column descriptors for the Employee Invitations data table.
 */
export function getInvitationTableColumns(actions: InvitationTableActions): TableColumn<InvitationOut>[] {
  return [
    {
      key: 'email',
      title: 'Invitee Email',
      sortable: true,
      className: 'font-mono font-medium',
    },
    {
      key: 'status',
      title: 'Status',
      align: 'left',
      render: (inv) => (
        <span
          className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
            inv.status === 'ACCEPTED'
              ? 'bg-success/10 text-success'
              : inv.status === 'PENDING'
              ? 'bg-warning/10 text-warning'
              : 'bg-muted text-muted-foreground'
          }`}
        >
          {inv.status}
        </span>
      ),
    },
    {
      key: 'created_at',
      title: 'Created',
      sortable: true,
      className: 'text-muted-foreground',
      render: (inv) => new Date(inv.created_at).toLocaleDateString(),
    },
    {
      key: 'expires_at',
      title: 'Expires At',
      sortable: true,
      className: 'text-muted-foreground',
      render: (inv) => new Date(inv.expires_at).toLocaleDateString(),
    },
    {
      key: 'actions',
      title: 'Actions',
      align: 'right',
      render: (inv) => (
        <div className="space-x-2">
          {inv.status === 'PENDING' && actions.canInvite && (
            <>
              <button
                type="button"
                onClick={() => void actions.onResend(inv.id)}
                title="Resend invitation"
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void actions.onRevoke(inv.id)}
                title="Revoke invitation"
                className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <XCircle className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      ),
    },
  ];
}


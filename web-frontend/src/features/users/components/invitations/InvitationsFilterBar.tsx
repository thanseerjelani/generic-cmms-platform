export interface InvitationsFilterBarProps {
  statusFilter: string;
  onStatusFilterChange: (status: string) => void;
}

export function InvitationsFilterBar({
  statusFilter,
  onStatusFilterChange,
}: InvitationsFilterBarProps) {
  return (
    <div className="flex items-center gap-3">
      <select
        value={statusFilter}
        onChange={(e) => onStatusFilterChange(e.target.value)}
        className="h-9 rounded-md border border-border bg-card px-3 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <option value="">All Statuses</option>
        <option value="PENDING">Pending</option>
        <option value="ACCEPTED">Accepted</option>
        <option value="REVOKED">Revoked</option>
        <option value="EXPIRED">Expired</option>
      </select>
    </div>
  );
}


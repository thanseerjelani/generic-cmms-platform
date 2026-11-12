import { Filter, Search } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { Role } from '@/types/api';

export interface UsersFilterBarProps {
  search: string;
  onSearchChange: (value: string) => void;
  statusFilter: string;
  onStatusFilterChange: (value: string) => void;
  roleFilter: string;
  onRoleFilterChange: (value: string) => void;
  roles: Role[];
  onApplyFilters: () => void;
}

export function UsersFilterBar({
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  roleFilter,
  onRoleFilterChange,
  roles,
  onApplyFilters,
}: UsersFilterBarProps) {
  return (
    <div className="flex flex-col sm:flex-row gap-3">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <input
          type="text"
          placeholder="Search by name or email..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onApplyFilters()}
          className="h-10 w-full rounded-md border border-border bg-card pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>

      <select
        value={statusFilter}
        onChange={(e) => onStatusFilterChange(e.target.value)}
        className="h-10 rounded-md border border-border bg-card px-3 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <option value="">All Statuses</option>
        <option value="ACTIVE">Active</option>
        <option value="SUSPENDED">Suspended</option>
        <option value="DISABLED">Disabled</option>
      </select>

      <select
        value={roleFilter}
        onChange={(e) => onRoleFilterChange(e.target.value)}
        className="h-10 rounded-md border border-border bg-card px-3 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <option value="">All Roles</option>
        {roles.map((r) => (
          <option key={r.code} value={r.code}>
            {r.name}
          </option>
        ))}
      </select>

      <Button variant="secondary" size="md" onClick={onApplyFilters} leftIcon={<Filter className="h-3.5 w-3.5" />}>
        Filter
      </Button>
    </div>
  );
}


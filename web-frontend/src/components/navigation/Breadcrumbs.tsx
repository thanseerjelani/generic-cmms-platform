import { ChevronRight, Home } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';

import { formatRoleName } from '@/lib/utils';
import { useUIStore } from '@/store/ui.store';

const ROUTE_LABELS: Record<string, string> = {
  assets: 'Assets Master',
  qr: 'Assets QR',
  pm: 'Preventive Maintenance',
  checklists: 'Checklist Library',
  assignments: 'PM Assignments',
  'work-orders': 'Work Orders',
  submissions: 'Submission History',
  execute: 'Execute Checklist',
  teams: 'Teams & Members',
  users: 'Users Directory',
  invitations: 'Users & Invitations',
  settings: 'Settings',
  roles: 'Roles & Permissions',
  vendors: 'Vendors',
  'access-denied': 'Access Restricted',
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function Breadcrumbs() {
  const location = useLocation();
  const { breadcrumbLabels } = useUIStore();
  const pathnames = location.pathname.split('/').filter((x) => x);

  if (pathnames.length === 0) {
    return (
      <nav aria-label="Breadcrumb" className="flex items-center text-sm text-muted-foreground font-mono">
        <span className="flex items-center gap-1.5 font-semibold text-foreground">
          <Home className="h-4 w-4 text-primary" />
          Dashboard
        </span>
      </nav>
    );
  }

  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm text-muted-foreground font-mono">
      <Link
        to="/"
        className="flex items-center gap-1.5 hover:text-foreground transition-colors"
      >
        <Home className="h-4 w-4" />
        <span>Dashboard</span>
      </Link>

      {pathnames.map((value, index) => {
        const to = `/${pathnames.slice(0, index + 1).join('/')}`;
        const isLast = index === pathnames.length - 1;

        // Check if roleName was passed in navigation state for instant zero-lag rendering
        const stateRoleName =
          isLast && location.state && typeof location.state === 'object' && 'roleName' in location.state
            ? (location.state as { roleName?: string }).roleName
            : undefined;

        // Resolve label: custom label -> state label -> route labels -> formatted role name -> clean fallback
        let label =
          breadcrumbLabels[value] ||
          stateRoleName ||
          ROUTE_LABELS[value.toLowerCase()];

        if (!label) {
          if (UUID_REGEX.test(value)) {
            const prev = index > 0 ? pathnames[index - 1] : '';
            label =
          prev === 'roles'
            ? 'Role Details'
            : prev === 'work-orders'
              ? 'Work Order Details'
              : 'Details';
          } else {
            label = formatRoleName(value) || (value.charAt(0).toUpperCase() + value.slice(1));
          }
        }

        return (
          <div key={to} className="flex items-center gap-2">
            <ChevronRight className="h-3.5 w-3.5 text-border shrink-0" />
            {isLast ? (
              <span className="font-semibold text-foreground" aria-current="page">
                {label}
              </span>
            ) : (
              <Link to={to} className="hover:text-foreground transition-colors">
                {label}
              </Link>
            )}
          </div>
        );
      })}
    </nav>
  );
}

import React, { useMemo, useState } from 'react';
import {
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';

import { Button } from '@/components/ui/Button';
import type {
  PermissionWithProvenance,
  Role,
  UserDetail,
  UserEffectivePermissions,
} from '@/types/api';

export interface UserPermissionsTabProps {
  user: UserDetail;
  effectivePerms: UserEffectivePermissions | null;
  isLoadingPerms: boolean;
  canAssignRoles: boolean;
  isSelf: boolean;
  onOpenAssignRole: () => void;
  onOpenRevokeRole: (role: Role) => void;
  onRefreshMatrix: () => void | Promise<void>;
}

export const UserPermissionsTab: React.FC<UserPermissionsTabProps> = ({
  user,
  effectivePerms,
  isLoadingPerms,
  canAssignRoles,
  isSelf,
  onOpenAssignRole,
  onOpenRevokeRole,
  onRefreshMatrix,
}) => {
  const [permSearch, setPermSearch] = useState('');
  const [selectedModule, setSelectedModule] = useState('ALL');

  // Filtered Effective Permissions
  const filteredPermissions = useMemo(() => {
    if (!effectivePerms?.permissions) return [];
    const q = permSearch.trim().toLowerCase();

    return effectivePerms.permissions.filter((p) => {
      if (selectedModule !== 'ALL' && p.module_code !== selectedModule) {
        return false;
      }
      if (q) {
        const matchesCode = p.code.toLowerCase().includes(q);
        const matchesName = p.name ? p.name.toLowerCase().includes(q) : false;
        const matchesDesc = p.description ? p.description.toLowerCase().includes(q) : false;
        const matchesRole = p.granted_by_roles.some(
          (r) =>
            r.name.toLowerCase().includes(q) ||
            r.code.toLowerCase().includes(q)
        );
        return matchesCode || matchesName || matchesDesc || matchesRole;
      }
      return true;
    });
  }, [effectivePerms, permSearch, selectedModule]);

  // Group filtered permissions by module
  const permissionsByModule = useMemo(() => {
    const groups: Record<string, PermissionWithProvenance[]> = {};
    for (const p of filteredPermissions) {
      if (!groups[p.module_code]) {
        groups[p.module_code] = [];
      }
      groups[p.module_code].push(p);
    }
    return groups;
  }, [filteredPermissions]);

  return (
    <div className="space-y-6">
      {/* Assigned Roles Section */}
      <div className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60 pb-3">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Shield className="h-4 w-4 text-primary" />
              Assigned Roles ({user.roles.length})
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Roles directly assigned to this account. Each active role contributes permissions to
              the user's effective authority set.
            </p>
          </div>

          {canAssignRoles && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={onOpenAssignRole}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              data-testid="assign-role-btn"
            >
              Assign Role
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {user.roles.map((role) => (
            <div
              key={role.id}
              className="rounded-xl border border-border/80 bg-background p-4 flex flex-col justify-between shadow-xs hover:border-primary/40 transition-colors"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${
                      role.is_system
                        ? 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border border-slate-500/20'
                        : 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20'
                    }`}
                  >
                    {role.is_system ? 'Built-in System' : 'Organization Custom'}
                  </span>
                </div>

                <h4 className="text-sm font-bold text-foreground">{role.name}</h4>
                <div className="font-mono text-xs text-primary font-semibold mt-0.5">
                  {role.code}
                </div>

                <p className="text-[11px] text-muted-foreground mt-1.5 line-clamp-2">
                  {role.description || (role.is_system ? 'System authority' : 'Custom definition')}
                </p>
              </div>

              {canAssignRoles && (
                <div className="pt-3 mt-3 border-t border-border flex items-center justify-between text-xs">
                  {isSelf && role.code === 'ADMIN' && role.is_system ? (
                    <span
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium bg-muted text-muted-foreground"
                      title="You cannot remove your own built-in ADMIN role. Another organization administrator must manage this operation."
                    >
                      <Shield className="h-3 w-3 text-primary" />
                      Self-Removal Protected
                    </span>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onOpenRevokeRole(role)}
                      className="text-destructive hover:bg-destructive/10 text-xs h-7 px-2 ml-auto"
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" />
                      Revoke Role
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Authoritative Effective Permissions & Provenance Matrix */}
      <div className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-success" />
              Authoritative Effective Permissions &amp; Provenance
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Backend-calculated union of all permissions granted across this user's active roles.
            </p>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onRefreshMatrix}
            disabled={isLoadingPerms}
            leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${isLoadingPerms ? 'animate-spin' : ''}`} />}
          >
            Refresh Matrix
          </Button>
        </div>

        {/* Metrics Cockpit */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-border bg-muted/20 p-3.5">
            <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              Active Roles
            </div>
            <div className="text-2xl font-extrabold text-foreground mt-1">
              {user.roles.length}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-muted/20 p-3.5">
            <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              Total Effective Permissions
            </div>
            <div className="text-2xl font-extrabold text-primary mt-1">
              {effectivePerms?.total_permissions ?? 0}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-muted/20 p-3.5">
            <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              Functional Modules Covered
            </div>
            <div className="text-2xl font-extrabold text-foreground mt-1">
              {effectivePerms?.modules?.length ?? 0}
            </div>
          </div>
        </div>

        {/* RBAC Transparency Callout */}
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-xs text-muted-foreground flex items-start gap-3">
          <Sparkles className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-foreground">Why does this user have these permissions? </span>
            Effective permissions are derived strictly as the union of rights from the user's active
            assigned roles. When multiple roles grant the same permission, all granting sources are
            transparently credited below. Inactive roles confer zero permissions.
          </div>
        </div>

        {/* Matrix Filters */}
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Filter permissions by code, description, or granting role..."
              value={permSearch}
              onChange={(e) => setPermSearch(e.target.value)}
              className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <select
            value={selectedModule}
            onChange={(e) => setSelectedModule(e.target.value)}
            className="h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="ALL">All Modules ({effectivePerms?.modules?.length || 0})</option>
            {effectivePerms?.modules.map((m) => (
              <option key={m} value={m}>
                Module: {m}
              </option>
            ))}
          </select>
        </div>

        {/* Grouped Permissions Table */}
        {isLoadingPerms ? (
          <div className="p-8 text-center text-xs text-muted-foreground animate-pulse">
            Computing effective permission provenance...
          </div>
        ) : Object.keys(permissionsByModule).length === 0 ? (
          <div className="rounded-lg border border-border p-8 text-center text-xs text-muted-foreground">
            No permissions match your filter.
          </div>
        ) : (
          <div className="space-y-4">
            {Object.entries(permissionsByModule).map(([moduleCode, perms]) => (
              <div
                key={moduleCode}
                className="rounded-xl border border-border overflow-hidden bg-card"
              >
                <div className="bg-muted/40 border-b border-border px-4 py-2 flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-foreground uppercase tracking-wider">
                    {moduleCode}
                  </span>
                  <span className="text-[11px] font-mono text-muted-foreground">
                    {perms.length} permission{perms.length > 1 ? 's' : ''}
                  </span>
                </div>

                <div className="divide-y divide-border/60">
                  {perms.map((p) => (
                    <div
                      key={p.code}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-muted/15 transition-colors"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-primary">
                            {p.code}
                          </span>
                          {p.assignable_to_custom_roles ? (
                            <span className="text-[10px] text-muted-foreground font-mono bg-muted px-1.5 py-0.5 rounded">
                              Standard
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-warning bg-warning/10 px-1.5 py-0.5 rounded border border-warning/20">
                              <Lock className="h-2.5 w-2.5" />
                              Restricted
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-foreground font-medium">
                          {p.name || p.code}
                        </p>
                        {p.description && p.description !== p.name && (
                          <p className="text-[11px] text-muted-foreground">{p.description}</p>
                        )}
                      </div>

                      {/* Provenance Badges (Which roles grant this permission) */}
                      <div className="shrink-0 flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider mr-1">
                          Granted by:
                        </span>
                        {p.granted_by_roles.map((r) => (
                          <span
                            key={r.id}
                            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold border ${
                              r.is_system
                                ? 'bg-primary/10 text-primary border-primary/25'
                                : 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/25'
                            }`}
                          >
                            <Shield className="h-3 w-3" />
                            {r.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};


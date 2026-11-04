import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, RefreshCw, Search, Shield } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { rolesApi } from '@/lib/api/roles.api';
import type { Permission, Role, RoleCreateResponse } from '@/types/api';
import { CreateRoleModal } from '../components/CreateRoleModal';
import { DeactivateRoleDialog } from '../components/DeactivateRoleDialog';
import { RoleCard } from '../components/RoleCard';
import { sortRoles } from '../utils/role-sorting';

type RoleFilter = 'all' | 'builtin' | 'custom';

export function RolesPage() {
  const navigate = useNavigate();

  const [roles, setRoles] = useState<Role[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeFilter, setActiveFilter] = useState<RoleFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [deactivateRole, setDeactivateRole] = useState<Role | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  const loadData = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [rolesData, permsData] = await Promise.all([
        rolesApi.listRoles(),
        rolesApi.listPermissions().catch(() => []),
      ]);
      setRoles(rolesData);
      setPermissions(permsData);
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Unable to load roles and permissions directory.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Filter roles
  const filteredRoles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = roles.filter((role) => {
      // Type filter
      if (activeFilter === 'builtin' && !role.is_system) return false;
      if (activeFilter === 'custom' && role.is_system) return false;

      // Search filter
      if (q) {
        const matchesName = role.name.toLowerCase().includes(q);
        const matchesCode = role.code.toLowerCase().includes(q);
        const matchesDesc = role.description?.toLowerCase().includes(q);
        return matchesName || matchesCode || matchesDesc;
      }
      return true;
    });

    return sortRoles(filtered);
  }, [roles, activeFilter, searchQuery]);

  const builtInRoles = useMemo(() => roles.filter((r) => r.is_system), [roles]);
  const customRoles = useMemo(() => roles.filter((r) => !r.is_system), [roles]);

  const handleRoleCreated = (newRole: RoleCreateResponse) => {
    setFeedback({
      type: 'success',
      message: `Custom role '${newRole.name}' (${newRole.code}) created successfully.`,
    });
    loadData();
  };

  const handleRoleDeactivated = () => {
    setFeedback({
      type: 'success',
      message: 'Role has been successfully deactivated.',
    });
    loadData();
  };

  return (
    <div className="space-y-6" data-testid="roles-overview-page">
      {/* ── Page Header ────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
              Roles &amp; Permissions
            </h1>
            <span className="rounded-full bg-primary/10 border border-primary/20 px-2.5 py-0.5 font-mono text-xs font-bold text-primary">
              RBAC Matrix
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Manage organization roles and control access to platform capabilities.
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-stretch sm:self-auto">
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={loadData}
            disabled={isLoading}
            leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />}
          >
            Refresh
          </Button>

          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={() => navigate('/settings/roles/create')}
            leftIcon={<Plus className="h-4 w-4" />}
            data-testid="create-custom-role-btn"
          >
            Create Custom Role
          </Button>
        </div>
      </div>

      {feedback && (
        <Alert type={feedback.type} title={feedback.type === 'success' ? 'Success' : 'Notice'}>
          {feedback.message}
        </Alert>
      )}

      {error && (
        <Alert type="error" title="Error Loading Roles">
          {error}
        </Alert>
      )}

      {/* ── Filter Tabs & Search Bar ────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-card p-3 rounded-xl border border-border">
        {/* Tabs */}
        <div className="flex items-center gap-1.5 p-1 rounded-lg bg-muted/30 border border-border/60">
          <button
            type="button"
            onClick={() => setActiveFilter('all')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeFilter === 'all'
                ? 'bg-background text-foreground font-semibold shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            All Roles ({roles.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveFilter('builtin')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeFilter === 'builtin'
                ? 'bg-background text-foreground font-semibold shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Built-in ({builtInRoles.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveFilter('custom')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeFilter === 'custom'
                ? 'bg-background text-foreground font-semibold shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Custom Roles ({customRoles.length})
          </button>
        </div>

        {/* Search Input */}
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search roles by name or code..."
            className="w-full rounded-md border border-border bg-background pl-9 pr-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            data-testid="search-roles-input"
          />
        </div>
      </div>

      {/* ── Role Directory Grid ─────────────────────────────────────────────── */}
      {isLoading ? (
        <div className="py-16 text-center text-xs text-muted-foreground animate-pulse flex flex-col items-center gap-2">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span>Loading organization role catalogue...</span>
        </div>
      ) : filteredRoles.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border py-12 text-center space-y-2 bg-card">
          <Shield className="h-8 w-8 text-muted-foreground mx-auto stroke-1" />
          <h3 className="text-sm font-semibold text-foreground">No roles found</h3>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            {searchQuery
              ? `No roles match search '${searchQuery}'.`
              : activeFilter === 'custom'
              ? 'No custom roles have been created yet. Click "Create Custom Role" to define specialized roles.'
              : 'No roles found in the catalogue.'}
          </p>
          {activeFilter === 'custom' && !searchQuery && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setCreateModalOpen(true)}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              className="mt-2"
            >
              Create First Custom Role
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredRoles.map((role) => (
            <RoleCard
              key={role.id}
              role={role}
              onInspect={(r) => navigate(`/settings/roles/${r.id}`, { state: { roleName: r.name } })}
              onEdit={(r) => navigate(`/settings/roles/${r.id}?edit=true`, { state: { roleName: r.name } })}
              onDeactivate={(r) => setDeactivateRole(r)}
            />
          ))}
        </div>
      )}

      {/* ── Modals ──────────────────────────────────────────────────────────── */}
      <CreateRoleModal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        onCreated={handleRoleCreated}
        builtInRoles={builtInRoles}
        permissions={permissions}
      />

      <DeactivateRoleDialog
        role={deactivateRole}
        isOpen={!!deactivateRole}
        onClose={() => setDeactivateRole(null)}
        onDeactivated={handleRoleDeactivated}
      />
    </div>
  );
}

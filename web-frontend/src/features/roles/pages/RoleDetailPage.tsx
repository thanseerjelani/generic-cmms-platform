import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Edit2,
  PowerOff,
  RotateCcw,
  Save,
  Users,
  X,
} from 'lucide-react';
import { z } from 'zod';

import { Alert } from '@/components/feedback/Alert';
import { TextField, TextareaField } from '@/components/forms';
import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { BackButton } from '@/components/navigation/BackButton';
import { Button } from '@/components/ui/Button';
import { rolesApi } from '@/lib/api/roles.api';
import { toast } from '@/store/toast.store';
import { useUIStore } from '@/store/ui.store';
import type { Permission, Role, RoleDetail } from '@/types/api';
import { DeactivateRoleDialog } from '../components/DeactivateRoleDialog';
import { PermissionMatrix } from '../components/PermissionMatrix';

const editRoleSchema = z.object({
  name: z
    .string()
    .min(2, 'Role name must be at least 2 characters')
    .max(100, 'Role name cannot exceed 100 characters'),
  description: z.string().max(500, 'Description cannot exceed 500 characters').optional(),
});

type EditRoleFormData = z.infer<typeof editRoleSchema>;

export function RoleDetailPage() {
  const { roleId } = useParams<{ roleId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { setBreadcrumbLabel } = useUIStore();

  const [role, setRole] = useState<RoleDetail | null>(null);
  const [allRoles, setAllRoles] = useState<Role[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Instantly apply roleName from route state if passed
  useEffect(() => {
    const passedName = (location.state as { roleName?: string } | undefined)?.roleName;
    if (roleId && passedName) {
      setBreadcrumbLabel(roleId, passedName);
    }
  }, [roleId, location.state, setBreadcrumbLabel]);

  const isEditing = searchParams.get('edit') === 'true';
  const setIsEditing = (val: boolean) => {
    setSearchParams(val ? { edit: 'true' } : {});
  };

  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [deactivateDialogOpen, setDeactivateDialogOpen] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<EditRoleFormData>({
    resolver: zodResolver(editRoleSchema),
    mode: 'onTouched',
  });

  const loadRoleData = useCallback(async () => {
    if (!roleId) return;
    setIsLoading(true);
    setError(null);
    try {
      const [roleData, permsData, rolesList] = await Promise.all([
        rolesApi.getRole(roleId),
        rolesApi.listPermissions().catch(() => []),
        rolesApi.listRoles().catch(() => []),
      ]);
      setRole(roleData);
      setAllRoles(rolesList);
      setBreadcrumbLabel(roleId, roleData.name);
      setPermissions(permsData);
      setSelectedPermissions(roleData.permission_codes || []);
      reset({
        name: roleData.name,
        description: roleData.description || '',
      });
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Failed to load role details.');
    } finally {
      setIsLoading(false);
    }
  }, [roleId, reset, setBreadcrumbLabel]);

  useEffect(() => {
    loadRoleData();
  }, [loadRoleData]);

  const handleSave = async (data: EditRoleFormData) => {
    if (!roleId || !role) return;
    setIsSaving(true);

    try {
      const updated = await rolesApi.updateRole(role.id, {
        name: data.name.trim(),
        description: data.description?.trim() || null,
        permission_codes: selectedPermissions,
      });

      setRole(updated);
      setBreadcrumbLabel(roleId, updated.name);
      setSelectedPermissions(updated.permission_codes || []);
      toast.success(
        role.is_system
          ? 'Built-in role updated successfully.'
          : 'Custom role updated successfully.',
      );
      setIsEditing(false);
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      toast.error(errorObj.response?.data?.message || 'Failed to update role.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeactivated = () => {
    navigate('/settings/roles');
  };

  if (isLoading) {
    return (
      <SubPageContainer data-testid="role-detail-page">
        <div className="py-20 text-center text-xs text-muted-foreground animate-pulse flex flex-col items-center gap-2">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span>Loading role permissions and metadata...</span>
        </div>
      </SubPageContainer>
    );
  }

  if (error || !role) {
    return (
      <SubPageContainer data-testid="role-detail-page">
        <div className="space-y-4 max-w-xl mx-auto py-12">
          <Alert type="error" title="Role Not Found">
            {error || 'The requested role could not be found or you do not have permission to view it.'}
          </Alert>
          <div className="text-center">
            <BackButton
              to="/settings/roles"
              label="Back to Roles Directory"
              data-testid="back-to-roles-btn"
            />
          </div>
        </div>
      </SubPageContainer>
    );
  }

  const isSystem = role.is_system;
  const isActive = role.is_active !== false;

  return (
    <SubPageContainer data-testid="role-detail-page">
      {/* ── Breadcrumb & Back Link ─────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-3">
        <BackButton
          to="/settings/roles"
          label="Back to Roles Directory"
          data-testid="back-to-roles-btn"
        />
      </div>

      {/* ── Top Role Summary Bar (matching Role Permissions reference) ───────── */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6">
            {/* Select Role Dropdown */}
            <div className="space-y-1">
              <label
                htmlFor="select-role-switcher"
                className="block text-[11px] font-medium text-muted-foreground"
              >
                Select Role
              </label>
              <div className="relative flex items-center">
                <Users
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-primary"
                  aria-hidden="true"
                />
                <select
                  id="select-role-switcher"
                  value={role.id}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    if (nextId && nextId !== role.id) {
                      const nextRole = allRoles.find((r) => r.id === nextId);
                      navigate(
                        `/settings/roles/${encodeURIComponent(nextRole?.code || nextId)}${isEditing ? '?edit=true' : ''}`
                      );
                    }
                  }}
                  className="h-9 min-w-[200px] rounded-lg border border-input bg-background pl-8 pr-8 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {allRoles.length > 0 ? (
                    allRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))
                  ) : (
                    <option value={role.id}>{role.name}</option>
                  )}
                </select>
              </div>
            </div>

            {/* Permissions Granted Counter */}
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Users className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <div className="text-[11px] font-medium text-muted-foreground">
                  Permissions Granted
                </div>
                <div className="font-mono text-base font-bold tabular-nums text-foreground">
                  {selectedPermissions.length} / {permissions.length}
                </div>
              </div>
            </div>

            {/* Active / Inactive Badge + System Badge */}
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                  isActive
                    ? 'bg-success/10 text-success'
                    : 'bg-warning/10 text-warning'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isActive ? 'bg-success' : 'bg-warning'
                  }`}
                />
                {isActive ? 'Active Role' : 'Inactive Role'}
              </span>
              <span className="rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-muted-foreground">
                {isSystem ? 'Built-in' : 'Custom'}
              </span>
            </div>
          </div>

          {/* Right Action Buttons */}
          <div className="flex items-center gap-2">
            {!isEditing ? (
              <>
                {!isSystem && isActive && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeactivateDialogOpen(true)}
                    className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                    leftIcon={<PowerOff className="h-3.5 w-3.5" />}
                    data-testid="deactivate-role-detail-btn"
                  >
                    Deactivate
                  </Button>
                )}
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => setIsEditing(true)}
                  leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                  data-testid="edit-role-btn"
                >
                  Edit Role
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSelectedPermissions(role.permission_codes || []);
                    reset({ name: role.name, description: role.description || '' });
                  }}
                  leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                >
                  Reset
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setIsEditing(false);
                    setSelectedPermissions(role.permission_codes || []);
                    reset({ name: role.name, description: role.description || '' });
                  }}
                  leftIcon={<X className="h-3.5 w-3.5" />}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  form="edit-role-form"
                  variant="primary"
                  size="sm"
                  isLoading={isSaving}
                  leftIcon={<Save className="h-3.5 w-3.5" />}
                  data-testid="save-role-changes-btn"
                >
                  Save Changes
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Editable Metadata Form when editing */}
        {isEditing && (
          <form
            id="edit-role-form"
            onSubmit={handleSubmit(handleSave)}
            className="border-t border-border pt-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextField
                id="edit-role-name"
                label="Role Display Name"
                required
                error={errors.name?.message}
                {...register('name')}
              />

              <TextareaField
                id="edit-role-desc"
                label="Description"
                rows={1}
                error={errors.description?.message}
                {...register('description')}
              />
            </div>
          </form>
        )}
      </div>

      {/* ── Permission Matrix Table ─────────────────────────────────────────── */}
      <PermissionMatrix
        permissions={permissions}
        selectedCodes={selectedPermissions}
        onChange={isEditing ? setSelectedPermissions : undefined}
        readOnly={!isEditing}
        allowRestricted={isSystem}
      />

      {/* ── Deactivate Dialog ──────────────────────────────────────────────── */}
      {!isSystem && (
        <DeactivateRoleDialog
          role={role}
          isOpen={deactivateDialogOpen}
          onClose={() => setDeactivateDialogOpen(false)}
          onDeactivated={handleDeactivated}
        />
      )}
    </SubPageContainer>
  );
}

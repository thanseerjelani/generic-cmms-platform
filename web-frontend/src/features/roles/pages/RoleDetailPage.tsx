import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Edit2,
  PowerOff,
  Save,
  ShieldCheck,
  X,
} from 'lucide-react';
import { z } from 'zod';

import { Alert } from '@/components/feedback/Alert';
import { TextField, TextareaField } from '@/components/forms';
import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { BackButton } from '@/components/navigation/BackButton';
import { Button } from '@/components/ui/Button';
import { rolesApi } from '@/lib/api/roles.api';
import { useUIStore } from '@/store/ui.store';
import type { Permission, RoleDetail } from '@/types/api';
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
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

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
      const [roleData, permsData] = await Promise.all([
        rolesApi.getRole(roleId),
        rolesApi.listPermissions().catch(() => []),
      ]);
      setRole(roleData);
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
    setFeedback(null);

    try {
      const updated = await rolesApi.updateRole(roleId, {
        name: data.name.trim(),
        description: data.description?.trim() || null,
        permission_codes: selectedPermissions,
      });

      setRole(updated);
      setBreadcrumbLabel(roleId, updated.name);
      setSelectedPermissions(updated.permission_codes || []);
      setFeedback({
        type: 'success',
        message: 'Custom role updated successfully.',
      });
      setIsEditing(false);
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setFeedback({
        type: 'error',
        message: errorObj.response?.data?.message || 'Failed to update custom role.',
      });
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
      <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
        <BackButton
          to="/settings/roles"
          label="Back to Roles Directory"
          data-testid="back-to-roles-btn"
        />

        <div className="flex items-center gap-2">
          {/* Built-in roles must NEVER expose Edit or Deactivate */}
          {!isSystem && !isEditing && (
            <>
              {isActive && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeactivateDialogOpen(true)}
                  className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                  leftIcon={<PowerOff className="h-3.5 w-3.5" />}
                  data-testid="deactivate-role-detail-btn"
                >
                  Deactivate Role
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
          )}

          {!isSystem && isEditing && (
            <Button
              type="button"
              variant="secondary"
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
          )}
        </div>
      </div>

      {feedback && (
        <Alert type={feedback.type} title={feedback.type === 'success' ? 'Success' : 'Error'}>
          {feedback.message}
        </Alert>
      )}

      {/* ── System Role Read-Only Banner ───────────────────────────────────── */}
      {isSystem && (
        <div className="rounded-xl border border-border bg-muted/20 p-4 flex items-start gap-3">
          <ShieldCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs">
            <div className="font-semibold text-foreground flex items-center gap-2">
              <span>System-Managed Role</span>
              <span className="rounded bg-primary/10 border border-primary/20 px-1.5 py-0.2 font-mono text-[10px] text-primary">
                Built-in
              </span>
            </div>
            <p className="text-muted-foreground leading-relaxed">
              This is a global built-in system role. System roles are immutable and cannot be edited
              or deactivated. You can use its permission grants as a starting template when creating
              new organization custom roles.
            </p>
          </div>
        </div>
      )}

      {/* ── Role Metadata Card ──────────────────────────────────────────────── */}
      <div className="rounded-xl border border-border bg-card p-6 shadow-xs space-y-4">
        {isEditing ? (
          <form id="edit-role-form" onSubmit={handleSubmit(handleSave)} className="space-y-4">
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
                rows={2}
                error={errors.description?.message}
                {...register('description')}
              />
            </div>
          </form>
        ) : (
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <h1 className="font-display text-xl font-bold tracking-tight text-foreground">
                  {role.name}
                </h1>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                    isSystem
                      ? 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border border-slate-500/20'
                      : 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20'
                  }`}
                >
                  {isSystem ? 'System Role' : 'Custom Role'}
                </span>
                {isActive ? (
                  <span className="rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-bold">
                    Active
                  </span>
                ) : (
                  <span className="rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 px-2 py-0.5 text-[10px] font-bold">
                    Inactive
                  </span>
                )}
              </div>
              <div className="font-mono text-xs text-primary font-bold">{role.code}</div>
              <p className="text-xs text-muted-foreground pt-1 leading-relaxed max-w-2xl">
                {role.description || (isSystem ? 'Built-in platform role' : 'No description provided.')}
              </p>
            </div>

            <div className="flex flex-col items-end gap-1 shrink-0 text-xs">
              <span className="text-muted-foreground uppercase text-[10px]">Permission Grants</span>
              <span className="font-mono text-base font-bold text-foreground">
                {role.permission_codes?.length || 0}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* ── Permission Matrix Section ──────────────────────────────────────── */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {isEditing ? 'Edit Permission Grants' : 'Granted Permissions Matrix'}
            </h2>
            <p className="text-[11px] text-muted-foreground">
              {isEditing
                ? 'Select or deselect eligible permissions. Restricted permissions are locked.'
                : isSystem
                ? 'Showing all active permissions granted to this built-in role.'
                : 'Showing active permission grants for this custom role.'}
            </p>
          </div>

          {isEditing && (
            <Button
              type="submit"
              form="edit-role-form"
              variant="primary"
              size="md"
              isLoading={isSaving}
              leftIcon={<Save className="h-4 w-4" />}
              data-testid="save-role-changes-btn"
            >
              Save Permission Changes
            </Button>
          )}
        </div>

        <PermissionMatrix
          permissions={permissions}
          selectedCodes={selectedPermissions}
          onChange={isEditing ? setSelectedPermissions : undefined}
          readOnly={!isEditing}
        />
      </div>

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

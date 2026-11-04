import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  CheckCircle2,
  Copy,
  Info,
  Lock,
  Plus,
  Shield,
  Sparkles,
} from 'lucide-react';
import { z } from 'zod';

import { Alert } from '@/components/feedback/Alert';
import { TextField, TextareaField } from '@/components/forms';
import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { Button } from '@/components/ui/Button';
import { rolesApi } from '@/lib/api/roles.api';
import type { Permission, Role, RoleCreateResponse, RoleDetail } from '@/types/api';
import { sortRoles } from '../utils/role-sorting';
import { PermissionMatrix } from '../components/PermissionMatrix';

const roleFormSchema = z.object({
  name: z
    .string()
    .min(2, 'Role name must be at least 2 characters')
    .max(100, 'Role name cannot exceed 100 characters'),
  description: z.string().max(500, 'Description cannot exceed 500 characters').optional(),
});

type RoleFormData = z.infer<typeof roleFormSchema>;

export function CreateRolePage() {
  const navigate = useNavigate();

  const [roles, setRoles] = useState<Role[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<'template' | 'scratch'>('template');
  const [selectedTemplateRole, setSelectedTemplateRole] = useState<Role | null>(null);
  const [templateDetail, setTemplateDetail] = useState<RoleDetail | null>(null);
  const [loadingTemplate, setLoadingTemplate] = useState(false);

  // Scratch mode selected permission codes
  const [scratchPermissions, setScratchPermissions] = useState<string[]>([]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [creationResult, setCreationResult] = useState<RoleCreateResponse | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RoleFormData>({
    resolver: zodResolver(roleFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: { name: '', description: '' },
  });

  useEffect(() => {
    async function init() {
      setIsLoading(true);
      setError(null);
      try {
        const [rolesData, permsData] = await Promise.all([
          rolesApi.listRoles(),
          rolesApi.listPermissions().catch(() => []),
        ]);
        setRoles(rolesData);
        setPermissions(permsData);

        const builtIns = sortRoles(rolesData.filter((r) => r.is_system));
        if (builtIns.length > 0) {
          const defaultTemplate =
            builtIns.find((r) => r.code === 'SUPERVISOR') || builtIns[0];
          setSelectedTemplateRole(defaultTemplate);
        }
      } catch (err: unknown) {
        const errorObj = err as { response?: { data?: { message?: string } } };
        setError(errorObj.response?.data?.message || 'Failed to initialize role creation form.');
      } finally {
        setIsLoading(false);
      }
    }
    init();
  }, []);

  const builtInRoles = useMemo(
    () => sortRoles(roles.filter((r) => r.is_system)),
    [roles]
  );

  useEffect(() => {
    if (mode === 'template' && selectedTemplateRole) {
      setLoadingTemplate(true);
      rolesApi
        .getRole(selectedTemplateRole.id)
        .then((detail) => setTemplateDetail(detail))
        .catch(() => setTemplateDetail(null))
        .finally(() => setLoadingTemplate(false));
    }
  }, [mode, selectedTemplateRole]);

  const templateEligibleCodes = useMemo(() => {
    if (!templateDetail) return [];
    const eligiblePermSet = new Set(
      permissions.filter((p) => p.assignable_to_custom_roles).map((p) => p.code)
    );
    return templateDetail.permission_codes.filter((c) => eligiblePermSet.has(c));
  }, [templateDetail, permissions]);

  const templateRestrictedCodes = useMemo(() => {
    if (!templateDetail) return [];
    const eligiblePermSet = new Set(
      permissions.filter((p) => p.assignable_to_custom_roles).map((p) => p.code)
    );
    return templateDetail.permission_codes.filter((c) => !eligiblePermSet.has(c));
  }, [templateDetail, permissions]);

  const onSubmit = async (data: RoleFormData) => {
    setError(null);
    setIsSubmitting(true);

    try {
      if (mode === 'template') {
        if (!selectedTemplateRole) {
          setError('Please select a built-in role to use as a template.');
          setIsSubmitting(false);
          return;
        }

        const res = await rolesApi.createRole({
          name: data.name.trim(),
          description: data.description?.trim() || null,
          template_role_code: selectedTemplateRole.code,
        });

        if (res.excluded_permissions && res.excluded_permissions.length > 0) {
          setCreationResult(res);
        } else {
          navigate('/settings/roles');
        }
      } else {
        if (scratchPermissions.length === 0) {
          setError('Please select at least one permission for this custom role.');
          setIsSubmitting(false);
          return;
        }

        await rolesApi.createRole({
          name: data.name.trim(),
          description: data.description?.trim() || null,
          permission_codes: scratchPermissions,
        });

        navigate('/settings/roles');
      }
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(
        errorObj.response?.data?.message ||
          'Failed to create custom role. Check that the role name is unique.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (creationResult) {
    return (
      <SubPageContainer
        header={{
          backTo: '/settings/roles',
          backLabel: 'Back to Roles',
          backTestId: 'back-to-roles-btn',
        }}
      >
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm space-y-6">
          <div className="flex items-center gap-3 text-success">
            <CheckCircle2 className="h-6 w-6 shrink-0" />
            <div>
              <h2 className="text-lg font-bold text-foreground">
                Custom Role '{creationResult.name}' Created
              </h2>
              <p className="text-xs text-muted-foreground font-mono">
                Code: {creationResult.code}
              </p>
            </div>
          </div>

          <Alert type="info" title="Security Boundary Enforcement Notice">
            The role was created via template snapshot copying. Restricted platform-administration
            permissions were excluded to prevent unauthorized privilege escalation.
          </Alert>

          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">
              Excluded Restricted Permissions ({creationResult.excluded_permissions.length})
            </h4>
            <div className="flex flex-wrap gap-1.5 p-3 rounded-lg bg-muted/40 border border-border">
              {creationResult.excluded_permissions.map((p) => (
                <span
                  key={p}
                  className="inline-flex items-center gap-1 rounded bg-destructive/10 border border-destructive/20 px-2 py-0.5 text-[11px] font-mono text-destructive"
                >
                  <Lock className="h-3 w-3 shrink-0" />
                  {p}
                </span>
              ))}
            </div>
          </div>

          <div className="flex justify-end pt-4 border-t border-border">
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => navigate('/settings/roles')}
            >
              Done & Return to Directory
            </Button>
          </div>
        </div>
      </SubPageContainer>
    );
  }

  return (
    <SubPageContainer
      header={{
        backTo: '/settings/roles',
        backLabel: 'Back to Roles',
        backTestId: 'back-to-roles-btn',
        title: 'Create Custom Role',
        subtitle: 'Define a new organization-scoped custom role with customized authority.',
      }}
    >
      {error && (
        <Alert type="error" title="Creation Error">
          {error}
        </Alert>
      )}

      {/* ── Main Form ────────────────────────────────────────────────────── */}
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        {/* Role Identity Details */}
        <div className="rounded-xl border border-border bg-card p-5 shadow-xs space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
            <Shield className="h-4 w-4 text-primary" />
            1. Role Identity
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <TextField
              id="create-role-name"
              label="Role Name"
              placeholder="e.g. Electrical Maintenance Specialist"
              required
              {...register('name')}
              error={errors.name?.message}
              hint="Must be unique within your organization."
              disabled={isSubmitting || isLoading}
            />

            <TextareaField
              id="create-role-description"
              label="Description (Optional)"
              placeholder="Summarize the operational responsibilities of this custom role..."
              rows={2}
              {...register('description')}
              error={errors.description?.message}
              disabled={isSubmitting || isLoading}
            />
          </div>
        </div>

        {/* Creation Strategy Selection (Template first, Scratch second) */}
        <div className="rounded-xl border border-border bg-card p-5 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60 pb-3">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-accent" />
                2. Creation Method
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Choose how permissions will be granted to this role.
              </p>
            </div>

            {/* Mode Switcher */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-muted/40 border border-border">
              <button
                type="button"
                onClick={() => setMode('template')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  mode === 'template'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Copy className="h-3.5 w-3.5" />
                Start from Built-in Template
              </button>
              <button
                type="button"
                onClick={() => setMode('scratch')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  mode === 'scratch'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                Create from Scratch
              </button>
            </div>
          </div>

          {/* ── Mode 1: Built-in Template ── */}
          {mode === 'template' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">
                  Select Starting Template
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                  {builtInRoles.map((role) => {
                    const isSelected = selectedTemplateRole?.id === role.id;
                    return (
                      <button
                        key={role.id}
                        type="button"
                        onClick={() => setSelectedTemplateRole(role)}
                        className={`text-left rounded-xl border p-3.5 transition-all flex flex-col justify-between ${
                          isSelected
                            ? 'border-primary bg-primary/5 shadow-xs ring-1 ring-primary'
                            : 'border-border bg-background hover:bg-muted/30'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="font-mono text-[10px] font-bold text-primary">
                              {role.code}
                            </span>
                            {isSelected && <CheckCircle2 className="h-4 w-4 text-primary" />}
                          </div>
                          <h4 className="text-sm font-bold text-foreground">{role.name}</h4>
                          <p className="text-[11px] text-muted-foreground mt-1 line-clamp-2">
                            {role.description}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Template Inspection Preview */}
              {loadingTemplate ? (
                <div className="p-6 text-center text-xs text-muted-foreground animate-pulse">
                  Loading template permission snapshot...
                </div>
              ) : templateDetail ? (
                <div className="space-y-3 rounded-lg border border-border/80 bg-muted/20 p-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      Snapshot Preview for '{templateDetail.name}'
                    </span>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-success bg-success/10 px-2 py-0.5 rounded">
                        {templateEligibleCodes.length} eligible
                      </span>
                      {templateRestrictedCodes.length > 0 && (
                        <span className="font-mono font-semibold text-warning bg-warning/10 px-2 py-0.5 rounded flex items-center gap-1">
                          <Lock className="h-3 w-3" />
                          {templateRestrictedCodes.length} restricted
                        </span>
                      )}
                    </div>
                  </div>

                  {templateRestrictedCodes.length > 0 && (
                    <div className="rounded border border-warning/30 bg-warning/5 p-2.5 text-[11px] text-warning-foreground flex items-start gap-2">
                      <Info className="h-4 w-4 shrink-0 text-warning mt-0.5" />
                      <div>
                        <span className="font-semibold">Security Boundary Notice: </span>
                        {templateRestrictedCodes.length} permissions in this template are restricted
                        system privileges and will not be granted to this custom role.
                      </div>
                    </div>
                  )}

                  <div className="rounded border border-border bg-background p-3 text-[11px] text-muted-foreground flex items-start gap-2">
                    <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-foreground">
                        Snapshot Copying Policy:{' '}
                      </span>
                      Permissions are copied as independent records. Future changes to the template
                      role will not affect this custom role.
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* ── Mode 2: Scratch Permission Matrix ── */}
          {mode === 'scratch' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Select Granted Permissions
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Assign exact permissions required for this role. Restricted system permissions
                    cannot be assigned to custom roles.
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold text-primary bg-primary/10 px-2.5 py-1 rounded-md">
                  {scratchPermissions.length} selected
                </span>
              </div>

              <div className="max-h-[500px] overflow-y-auto rounded-xl border border-border p-3 bg-background">
                <PermissionMatrix
                  permissions={permissions}
                  selectedCodes={scratchPermissions}
                  onChange={setScratchPermissions}
                  readOnly={false}
                />
              </div>
            </div>
          )}
        </div>

        {/* ── Form Actions ─────────────────────────────────────────────────── */}
        <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4 shadow-xs">
          <div className="text-xs text-muted-foreground font-mono">
            {mode === 'scratch'
              ? `${scratchPermissions.length} permissions selected`
              : `${templateEligibleCodes.length} permissions will be copied`}
          </div>

          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => navigate('/settings/roles')}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              isLoading={isSubmitting}
              data-testid="submit-create-role-btn"
            >
              Create Custom Role
            </Button>
          </div>
        </div>
      </form>
    </SubPageContainer>
  );
}

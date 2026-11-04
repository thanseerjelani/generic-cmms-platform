import { useEffect, useMemo, useState } from 'react';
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
  X,
} from 'lucide-react';
import { z } from 'zod';

import { Alert } from '@/components/feedback/Alert';
import { TextField, TextareaField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { rolesApi } from '@/lib/api/roles.api';
import type { Permission, Role, RoleCreateResponse, RoleDetail } from '@/types/api';
import { sortRoles } from '../utils/role-sorting';
import { PermissionMatrix } from './PermissionMatrix';

const roleFormSchema = z.object({
  name: z
    .string()
    .min(2, 'Role name must be at least 2 characters')
    .max(100, 'Role name cannot exceed 100 characters'),
  description: z.string().max(500, 'Description cannot exceed 500 characters').optional(),
});

type RoleFormData = z.infer<typeof roleFormSchema>;

export interface CreateRoleModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (created: RoleCreateResponse) => void;
  builtInRoles: Role[];
  permissions: Permission[];
}

export function CreateRoleModal({
  isOpen,
  onClose,
  onCreated,
  builtInRoles,
  permissions,
}: CreateRoleModalProps) {
  const [mode, setMode] = useState<'template' | 'scratch'>('template');
  const [selectedTemplateRole, setSelectedTemplateRole] = useState<Role | null>(null);
  const [templateDetail, setTemplateDetail] = useState<RoleDetail | null>(null);
  const [loadingTemplate, setLoadingTemplate] = useState(false);

  // Scratch mode selected permission codes
  const [scratchPermissions, setScratchPermissions] = useState<string[]>([]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Result state after template creation to show excluded permissions
  const [creationResult, setCreationResult] = useState<RoleCreateResponse | null>(null);

  const sortedTemplates = useMemo(() => sortRoles(builtInRoles), [builtInRoles]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<RoleFormData>({
    resolver: zodResolver(roleFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: { name: '', description: '' },
  });

  // Reset state when opening modal
  useEffect(() => {
    if (isOpen) {
      reset({ name: '', description: '' });
      setMode('template');
      setSelectedTemplateRole(
        sortedTemplates.find((r) => r.code === 'SUPERVISOR') || sortedTemplates[0] || null,
      );
      setScratchPermissions([]);
      setError(null);
      setCreationResult(null);
    }
  }, [isOpen, reset, sortedTemplates]);

  // Load template role details when template selection changes
  useEffect(() => {
    if (mode === 'template' && selectedTemplateRole) {
      setLoadingTemplate(true);
      Promise.resolve(rolesApi.getRole(selectedTemplateRole.id))
        .then((detail) => setTemplateDetail(detail))
        .catch(() => setTemplateDetail(null))
        .finally(() => setLoadingTemplate(false));
    }
  }, [mode, selectedTemplateRole]);

  if (!isOpen) return null;

  // Breakdown of template permissions into eligible vs restricted
  const templateEligibleCodes = templateDetail
    ? templateDetail.permission_codes.filter((code) => {
        const p = permissions.find((perm) => perm.code === code);
        return p?.assignable_to_custom_roles;
      })
    : [];

  const templateExcludedCodes = templateDetail
    ? templateDetail.permission_codes.filter((code) => {
        const p = permissions.find((perm) => perm.code === code);
        return p && !p.assignable_to_custom_roles;
      })
    : [];

  const onSubmit = async (data: RoleFormData) => {
    setError(null);
    setIsSubmitting(true);

    try {
      if (mode === 'scratch') {
        const res = await rolesApi.createRole({
          name: data.name.trim(),
          description: data.description?.trim() || null,
          permission_codes: scratchPermissions,
        });
        onCreated(res);
        onClose();
      } else {
        if (!selectedTemplateRole) {
          setError('Please select a built-in template role.');
          setIsSubmitting(false);
          return;
        }

        const res = await rolesApi.createRole({
          name: data.name.trim(),
          description: data.description?.trim() || null,
          template_role_code: selectedTemplateRole.code,
        });

        // If template mode had excluded permissions, show the result modal first
        if (res.excluded_permissions && res.excluded_permissions.length > 0) {
          setCreationResult(res);
        } else {
          onCreated(res);
          onClose();
        }
      }
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string; detail?: unknown } } };
      const msg =
        errorObj.response?.data?.message ||
        'Failed to create custom role. Please check name and permissions.';
      setError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  // If creation completed with excluded permissions report
  if (creationResult) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="w-full max-w-lg rounded-xl border border-border bg-card p-6 shadow-xl space-y-4 animate-scale-in">
          <div className="flex items-center gap-3 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-6 w-6 shrink-0" />
            <div>
              <h3 className="font-display text-base font-bold text-foreground">
                Custom Role Created Successfully
              </h3>
              <p className="text-xs text-muted-foreground">
                Role &apos;{creationResult.name}&apos; ({creationResult.code}) is ready.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3.5 space-y-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-amber-600 dark:text-amber-400">
              <Lock className="h-4 w-4" />
              <span>{creationResult.excluded_permissions.length} Restricted Permissions Excluded</span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              To enforce platform security boundaries, system administration and RBAC management
              permissions are not assignable to custom roles and were omitted from this snapshot copy:
            </p>
            <div className="flex flex-wrap gap-1 pt-1 max-h-32 overflow-y-auto">
              {creationResult.excluded_permissions.map((code) => (
                <span
                  key={code}
                  className="rounded bg-background/80 border border-border px-1.5 py-0.5 font-mono text-[10px] text-foreground"
                >
                  {code}
                </span>
              ))}
            </div>
          </div>

          <div className="rounded-md border border-border bg-muted/20 p-3 text-xs space-y-1">
            <div className="font-medium text-foreground flex items-center gap-1.5">
              <Info className="h-3.5 w-3.5 text-primary" />
              <span>Independent Snapshot</span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              This custom role has its own independent grants. You can freely edit its permissions
              at any time without affecting the template role.
            </p>
          </div>

          <div className="flex justify-end pt-2">
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => {
                onCreated(creationResult);
                onClose();
              }}
            >
              Done &amp; View Directory
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-4 overflow-hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-xl border border-border bg-card shadow-2xl overflow-hidden animate-scale-in">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-border bg-muted/20 px-6 py-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Plus className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-foreground">
                Create Organization Custom Role
              </h2>
              <p className="text-xs text-muted-foreground">
                Define specialized responsibilities tailored to your maintenance workflow.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Selector Tabs (Tab 1: Start from Built-in Template, Tab 2: Create from Scratch) */}
        <div className="flex border-b border-border bg-muted/10 px-6 shrink-0">
          <button
            type="button"
            onClick={() => setMode('template')}
            className={`flex items-center gap-2 py-3 px-4 text-xs font-semibold border-b-2 transition-colors ${
              mode === 'template'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Copy className="h-3.5 w-3.5" />
            Start from Built-in Template
          </button>
          <button
            type="button"
            onClick={() => setMode('scratch')}
            className={`flex items-center gap-2 py-3 px-4 text-xs font-semibold border-b-2 transition-colors ${
              mode === 'scratch'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Create from Scratch
          </button>
        </div>

        {/* Form Body - Scrollable Viewport */}
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col flex-1 min-h-0 overflow-hidden" noValidate>
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {error && (
              <Alert type="error" title="Creation Failed">
                {error}
              </Alert>
            )}

            {/* Role Metadata Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextField
                id="custom-role-name"
                label="Role Name"
                required
                placeholder="e.g. Lead Reliability Specialist"
                error={errors.name?.message}
                {...register('name')}
              />

              <TextareaField
                id="custom-role-desc"
                label="Description"
                placeholder="Primary duties, scope, and qualifications..."
                rows={2}
                error={errors.description?.message}
                {...register('description')}
              />
            </div>

            {/* ── Mode B: Template Selector & Snapshot Preview ──────────────── */}
            {mode === 'template' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    1. Choose Built-in Starting Template
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Select a built-in role to snapshot-copy its eligible permission grants into your
                    new role.
                  </p>
                </div>

                {/* Template Cards Grid sorted Admin -> Manager -> Supervisor -> Technician */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {sortedTemplates.map((tpl) => {
                    const isSelected = selectedTemplateRole?.id === tpl.id;
                    return (
                      <div
                        key={tpl.id}
                        onClick={() => setSelectedTemplateRole(tpl)}
                        className={`cursor-pointer rounded-lg border p-3.5 transition-all text-xs space-y-1.5 ${
                          isSelected
                            ? 'border-primary bg-primary/5 ring-2 ring-primary/20 shadow-xs'
                            : 'border-border bg-card hover:bg-muted/30'
                        }`}
                      >
                        <div className="flex items-center justify-between font-bold text-foreground">
                          <span>{tpl.name}</span>
                          <Shield className="h-3.5 w-3.5 text-primary" />
                        </div>
                        <div className="font-mono text-[10px] text-muted-foreground uppercase">
                          {tpl.code}
                        </div>
                        <p className="text-[11px] text-muted-foreground line-clamp-2">
                          {tpl.description || 'System built-in role'}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Template Snapshot Copy Preview */}
                <div className="rounded-lg border border-border bg-muted/15 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Copy className="h-4 w-4 text-primary" />
                      <span className="text-xs font-bold text-foreground">
                        Snapshot Preview: {selectedTemplateRole?.name}
                      </span>
                    </div>
                    {loadingTemplate ? (
                      <span className="text-[11px] font-mono text-muted-foreground animate-pulse">
                        Loading permissions...
                      </span>
                    ) : (
                      <span className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        {templateEligibleCodes.length} eligible permissions to copy
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {/* Eligible to copy */}
                    <div className="rounded border border-emerald-500/20 bg-emerald-500/5 p-3 space-y-1.5">
                      <div className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
                        <span>Eligible Permissions ({templateEligibleCodes.length})</span>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Will be independently assigned to your custom role.
                      </p>
                    </div>

                    {/* Restricted - excluded */}
                    <div className="rounded border border-amber-500/20 bg-amber-500/5 p-3 space-y-1.5">
                      <div className="font-semibold text-amber-700 dark:text-amber-300 flex items-center justify-between">
                        <span>Restricted Permissions Excluded ({templateExcludedCodes.length})</span>
                        <Lock className="h-3.5 w-3.5" />
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Cannot be assigned to custom roles (e.g. system administration).
                      </p>
                    </div>
                  </div>

                  <div className="rounded border border-border bg-background p-3 text-[11px] text-muted-foreground flex items-start gap-2">
                    <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-foreground">
                        Snapshot Copying Policy:{' '}
                      </span>
                      The backend copies current eligible permissions into independent records. Future
                      changes to the template role will NOT automatically propagate to this custom
                      role.
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ── Mode A: Scratch Permission Matrix ─────────────────────────── */}
            {mode === 'scratch' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Select Granted Permissions
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      Assign exact permissions required for this role. Restricted permissions cannot
                      be selected.
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded">
                    {scratchPermissions.length} selected
                  </span>
                </div>

                <PermissionMatrix
                  permissions={permissions}
                  selectedCodes={scratchPermissions}
                  onChange={setScratchPermissions}
                  readOnly={false}
                />
              </div>
            )}
          </div>

          {/* Modal Actions - Pinned to bottom */}
          <div className="flex items-center justify-between border-t border-border px-6 py-4 bg-muted/10 shrink-0">
            <div className="text-xs text-muted-foreground">
              {mode === 'scratch'
                ? `${scratchPermissions.length} permissions will be granted`
                : `${templateEligibleCodes.length} permissions will be snapshot-copied`}
            </div>

            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" size="md" onClick={onClose} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="md" isLoading={isSubmitting}>
                Create Custom Role
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

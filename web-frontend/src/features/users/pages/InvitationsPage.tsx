import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Copy, Mail, Plus, RotateCw, X, XCircle } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { EmailField, NameField, PhoneField, SelectField, TextField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { departmentsApi } from '@/lib/api/departments.api';
import { usersApi } from '@/lib/api/users.api';
import { userInviteSchema, type UserInviteFormData } from '@/lib/validation';
import { useAuthStore } from '@/store/auth.store';
import { confirmAction } from '@/store/confirm.store';
import { toast } from '@/store/toast.store';
import type { Department, InvitationOut, Role } from '@/types/api';

export function InvitationsPage() {
  const { hasPermission } = useAuthStore();
  const canInvite = hasPermission('users.invite');

  const [invitations, setInvitations] = useState<InvitationOut[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Role loading & error states
  const [isRolesLoading, setIsRolesLoading] = useState(false);
  const [rolesError, setRolesError] = useState<string | null>(null);

  // Invite modal
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Dev Token Display
  const [createdInvitation, setCreatedInvitation] = useState<InvitationOut | null>(null);
  const [copied, setCopied] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<UserInviteFormData>({
    resolver: zodResolver(userInviteSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      full_name: '',
      email: '',
      role_code: 'TECHNICIAN',
      department_id: '',
      mobile_number: '',
      employee_id: '',
    },
  });

  const loadRoles = useCallback(async () => {
    setIsRolesLoading(true);
    setRolesError(null);
    try {
      const rolesData = await usersApi.listRoles({ assignable_only: true });
      setRoles(rolesData);
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setRolesError(
        errorObj.response?.data?.message || 'Failed to load assignable roles. Please retry.'
      );
    } finally {
      setIsRolesLoading(false);
    }
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [invsData, deptsData] = await Promise.all([
        usersApi.listInvitations(statusFilter || undefined),
        departmentsApi.listDepartments().catch(() => []),
      ]);
      setInvitations(invsData);
      setDepartments(deptsData);
    } catch {
      setError('Unable to load employee invitations.');
    } finally {
      setIsLoading(false);
    }
    await loadRoles();
  }, [statusFilter, loadRoles]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const onInviteSubmit = async (data: UserInviteFormData) => {
    setIsSubmitting(true);
    setError(null);

    try {
      const result = await usersApi.createInvitation({
        full_name: data.full_name.trim(),
        email: data.email.trim(),
        role_codes: [data.role_code],
        department_id: data.department_id || null,
        mobile_number: data.mobile_number || null,
        employee_id: data.employee_id || null,
      });

      setInviteModalOpen(false);
      reset();
      setCreatedInvitation(result);
      await loadData();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Failed to dispatch invitation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = async (id: string) => {
    try {
      const res = await usersApi.resendInvitation(id);
      setCreatedInvitation(res);
      await loadData();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Failed to resend invitation.');
    }
  };

  const handleRevoke = async (id: string) => {
    const { confirmed } = await confirmAction({
      title: 'Confirm Revoke',
      message: 'Are you sure you want to revoke this invitation? The token will become invalid.',
      confirmText: 'Revoke',
      variant: 'destructive',
      showRemarks: false,
    });
    if (!confirmed) return;
    try {
      await usersApi.revokeInvitation(id);
      await loadData();
      toast.success('Invitation revoked.');
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      toast.error(errorObj.response?.data?.message || 'Failed to revoke invitation.');
    }
  };

  const copyActivationLink = (token: string) => {
    const link = `${window.location.origin}/invitations/accept?token=${encodeURIComponent(token)}`;
    navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Only assignable roles returned by PolicyEngine
  const assignableRoles = roles.filter((r) => r.is_assignable !== false);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-4">
        <p className="text-xs text-muted-foreground">
          Invite employees and technicians, track token status, and handle dispatch lifecycles.
        </p>

        {canInvite && (
          <Button
            variant="primary"
            size="sm"
            onClick={() => setInviteModalOpen(true)}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            Invite Employee
          </Button>
        )}
      </div>

      {error && (
        <Alert type="error" title="Invitation Notice">
          {error}
        </Alert>
      )}

      {/* Dev Token Alert Dialog */}
      {createdInvitation?.dev_raw_token && (
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-bold text-primary uppercase">
              Local Development Token Generated
            </span>
            <button
              type="button"
              onClick={() => setCreatedInvitation(null)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Because this deployment is in local development mode without an SMTP provider, the raw
            invitation token is provided below for immediate testing.
          </p>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={createdInvitation.dev_raw_token}
              className="flex-1 rounded border border-border bg-card px-3 py-1 font-mono text-xs text-foreground select-all"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => copyActivationLink(createdInvitation.dev_raw_token!)}
              leftIcon={copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
            >
              {copied ? 'Copied Link' : 'Copy Link'}
            </Button>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex items-center gap-3">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-md border border-border bg-card px-3 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">All Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="ACCEPTED">Accepted</option>
          <option value="REVOKED">Revoked</option>
          <option value="EXPIRED">Expired</option>
        </select>
      </div>

      {/* Table */}
      <div className="rounded-md border border-border bg-card overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-muted/40 font-mono text-[11px] font-semibold text-muted-foreground uppercase">
            <tr>
              <th className="px-4 py-3">Invitee Email</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Created</th>
              <th className="px-4 py-3">Expires At</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-muted-foreground">
                  <div className="inline-flex items-center gap-2">
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                    Loading invitations...
                  </div>
                </td>
              </tr>
            ) : invitations.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-muted-foreground">
                  No invitations found. Click &quot;Invite Employee&quot; to issue your first invite.
                </td>
              </tr>
            ) : (
              invitations.map((inv) => (
                <tr key={inv.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-4 py-3 font-mono font-medium text-foreground">{inv.email}</td>
                  <td className="px-4 py-3">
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
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {new Date(inv.created_at).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {new Date(inv.expires_at).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    {inv.status === 'PENDING' && canInvite && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleResend(inv.id)}
                          title="Resend invitation"
                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevoke(inv.id)}
                          title="Revoke invitation"
                          className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Dialog */}
      {inviteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-background/80 backdrop-blur-sm"
            onClick={() => setInviteModalOpen(false)}
          />

          {/* Panel */}
          <div className="relative w-full sm:max-w-lg rounded-t-2xl sm:rounded-lg border border-border bg-card shadow-xl z-10 flex flex-col max-h-[92dvh] sm:max-h-[90vh]">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-border px-5 py-4 shrink-0">
              <h2 className="font-display text-base font-bold text-foreground">
                Invite Employee to CMMS
              </h2>
              <button
                type="button"
                onClick={() => setInviteModalOpen(false)}
                className="rounded-md p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable body */}
            <div className="overflow-y-auto flex-1 px-5 py-4">
              <form
                id="invite-employee-form"
                onSubmit={handleSubmit(onInviteSubmit)}
                className="space-y-4"
                noValidate
              >
                <NameField
                  id="full_name"
                  label="Full Name"
                  required
                  placeholder="Enter Full Name"
                  error={errors.full_name?.message}
                  {...register('full_name')}
                />

                <EmailField
                  id="email"
                  label="Business Email"
                  required
                  placeholder="Enter Email"
                  error={errors.email?.message}
                  {...register('email')}
                />

                {/* Role loading & error feedback */}
                {isRolesLoading && (
                  <div className="flex items-center gap-2 p-2.5 rounded-lg border border-border bg-muted/40 text-xs text-muted-foreground">
                    <RotateCw className="h-3.5 w-3.5 animate-spin text-primary" />
                    <span>Loading assignable roles...</span>
                  </div>
                )}

                {rolesError && (
                  <div className="flex items-center justify-between gap-2 p-3 rounded-lg border border-destructive/30 bg-destructive/10 text-xs text-destructive">
                    <div className="flex items-center gap-2">
                      <XCircle className="h-4 w-4 shrink-0" />
                      <span>{rolesError}</span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void loadRoles()}
                      leftIcon={<RotateCw className="h-3 w-3" />}
                    >
                      Retry
                    </Button>
                  </div>
                )}

                {!isRolesLoading && !rolesError && assignableRoles.length === 0 && (
                  <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-400">
                    No assignable roles found for your account permissions.
                  </div>
                )}

                <SelectField
                  id="role_code"
                  label="Assigned System Role"
                  required
                  disabled={isRolesLoading || Boolean(rolesError) || assignableRoles.length === 0}
                  options={assignableRoles.map((r) => ({
                    value: r.code,
                    label: `${r.name} (${r.code})`,
                  }))}
                  error={errors.role_code?.message}
                  {...register('role_code')}
                />

                <SelectField
                  id="department_id"
                  label="Department Allocation"
                  placeholder="Select department (optional)"
                  options={departments.map((d) => ({
                    value: d.id,
                    label: `${d.name} (${d.department_code})`,
                  }))}
                  error={errors.department_id?.message}
                  {...register('department_id')}
                />

                {/* Phone + Employee ID — stacked on mobile, side-by-side on sm+ */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <PhoneField
                    id="mobile_number"
                    name="mobile_number"
                    control={control}
                    label="Phone Number"
                    error={errors.mobile_number?.message}
                  />
                  <TextField
                    id="employee_id"
                    label="Employee ID"
                    placeholder="EMP-..."
                    error={errors.employee_id?.message}
                    {...register('employee_id')}
                  />
                </div>
              </form>
            </div>

            {/* Footer actions */}
            <div className="flex justify-end gap-2 px-5 py-4 border-t border-border shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setInviteModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form="invite-employee-form"
                variant="primary"
                size="sm"
                isLoading={isSubmitting}
                disabled={isRolesLoading || Boolean(rolesError) || assignableRoles.length === 0}
                leftIcon={<Mail className="h-3.5 w-3.5" />}
              >
                Dispatch Invitation
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

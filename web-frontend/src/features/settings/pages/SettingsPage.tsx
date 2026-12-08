import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { Building2, Edit3, Key, KeyRound, Sliders, User } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import {
  ConfirmPasswordField,
  PasswordField,
  PasswordStrengthMeter,
  SelectField,
  TextField,
  TextareaField,
} from '@/components/forms';
import { WorkingDaysSelector } from '@/components/forms/WorkingDaysSelector';
import { Button } from '@/components/ui/Button';
import { PagePillTabs } from '@/components/ui/PillNav';
import { OrgShiftsAndWorkingDaysSection } from '@/features/settings/components/OrgShiftsAndWorkingDaysSection';
import { authApi } from '@/lib/api/auth.api';
import { organizationApi } from '@/lib/api/organization.api';
import { usersApi } from '@/lib/api/users.api';
import {
  changePasswordSchema,
  orgPolicySchema,
  orgProfileSchema,
  type ChangePasswordFormData,
  type OrgPolicyFormData,
  type OrgProfileFormData,
} from '@/lib/validation';
import { useAuthStore } from '@/store/auth.store';
import type { OrganizationProfile, OrganizationSettings, Permission, Role } from '@/types/api';

type SettingsTab = 'account' | 'security' | 'profile' | 'policies' | 'permissions';

export function SettingsPage() {
  const { user, hasPermission } = useAuthStore();
  const [searchParams, setSearchParams] = useSearchParams();

  const canReadProfile = hasPermission('organization.profile.read');
  const canManageProfile = hasPermission('organization.profile.manage');
  const canManageSettings = hasPermission('organization.settings.manage');
  const canReadPermissions = hasPermission('rbac.permissions.read');
  const canManageRoles = hasPermission('rbac.roles.manage');

  // Sync and validate active tab from search params with permissions
  const tabParam = searchParams.get('tab');
  const activeTab: SettingsTab = (() => {
    if (tabParam === 'profile' && canReadProfile) return 'profile';
    if (tabParam === 'policies' && canManageSettings) return 'policies';
    if (tabParam === 'permissions' && canReadPermissions) return 'permissions';
    if (tabParam === 'account') return 'account';
    if (tabParam === 'security') return 'security';
    if (canReadProfile) return 'profile';
    return 'account';
  })();

  const setActiveTab = (tab: SettingsTab) => {
    setSearchParams({ tab });
  };

  const [profile, setProfile] = useState<OrganizationProfile | null>(null);
  const [settings, setSettings] = useState<OrganizationSettings | null>(null);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isEditingOrgProfile, setIsEditingOrgProfile] = useState(false);
  const [workingDaysDraft, setWorkingDaysDraft] = useState<number[]>([1, 2, 3, 4, 5]);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  const profileForm = useForm<OrgProfileFormData>({
    resolver: zodResolver(orgProfileSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: { website: '', address: '', timezone: '' },
  });

  const policyForm = useForm<OrgPolicyFormData>({
    resolver: zodResolver(orgPolicySchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      default_work_order_priority: 'MEDIUM',
      require_work_order_approval: true,
    },
  });

  const passwordForm = useForm<ChangePasswordFormData>({
    resolver: zodResolver(changePasswordSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      current_password: '',
      new_password: '',
      confirm_new_password: '',
    },
  });

  useEffect(() => {
    async function loadData() {
      setIsLoading(true);
      try {
        const [profData, settData, permData, roleData] = await Promise.allSettled([
          canReadProfile ? organizationApi.getProfile() : Promise.resolve(null),
          canReadProfile || canManageSettings ? organizationApi.getSettings() : Promise.resolve(null),
          canReadPermissions ? organizationApi.listPermissions() : Promise.resolve([]),
          canReadPermissions ? usersApi.listRoles() : Promise.resolve([]),
        ]);

        if (profData.status === 'fulfilled' && profData.value) {
          setProfile(profData.value);
          profileForm.reset({
            website: profData.value.website || '',
            address: profData.value.address || '',
            timezone: profData.value.timezone,
          });
        }

        if (settData.status === 'fulfilled' && settData.value) {
          setSettings(settData.value);
          setWorkingDaysDraft(
            [...(settData.value.working_days ?? [1, 2, 3, 4, 5])].sort((a, b) => a - b),
          );
          policyForm.reset({
            default_work_order_priority:
              (settData.value.default_work_order_priority as
                | 'LOW'
                | 'MEDIUM'
                | 'HIGH'
                | 'CRITICAL') || 'MEDIUM',
            require_work_order_approval: settData.value.require_work_order_approval,
          });
        }

        if (permData.status === 'fulfilled' && permData.value) {
          setPermissions(permData.value);
        }

        if (roleData.status === 'fulfilled' && roleData.value) {
          setRoles(roleData.value);
        }
      } finally {
        setIsLoading(false);
      }
    }

    loadData();
  }, [canReadProfile, canManageSettings, canReadPermissions, policyForm, profileForm]);

  const beginOrgProfileEdit = () => {
    if (!profile) return;
    profileForm.reset({
      website: profile.website || '',
      address: profile.address || '',
      timezone: profile.timezone,
    });
    setWorkingDaysDraft([...(settings?.working_days ?? [1, 2, 3, 4, 5])].sort((a, b) => a - b));
    setIsEditingOrgProfile(true);
  };

  const cancelOrgProfileEdit = () => {
    if (profile) {
      profileForm.reset({
        website: profile.website || '',
        address: profile.address || '',
        timezone: profile.timezone,
      });
    }
    setWorkingDaysDraft([...(settings?.working_days ?? [1, 2, 3, 4, 5])].sort((a, b) => a - b));
    setIsEditingOrgProfile(false);
  };

  const onProfileSubmit = async (data: OrgProfileFormData) => {
    setFeedback(null);
    try {
      const updated = await organizationApi.updateProfile({
        website: data.website || null,
        address: data.address || null,
        timezone: data.timezone,
      });
      setProfile(updated);

      if (canManageSettings) {
        const savedDays = [...(settings?.working_days ?? [1, 2, 3, 4, 5])].sort((a, b) => a - b);
        const draftDays = [...workingDaysDraft].sort((a, b) => a - b);
        if (JSON.stringify(savedDays) !== JSON.stringify(draftDays)) {
          const updatedSettings = await organizationApi.updateSettings({
            working_days: draftDays,
          });
          setSettings(updatedSettings);
        }
      }

      setIsEditingOrgProfile(false);
      setFeedback({ type: 'success', message: 'Organization profile updated successfully.' });
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setFeedback({
        type: 'error',
        message: errorObj.response?.data?.message || 'Failed to update organization profile.',
      });
    }
  };

  const watchedNewPassword = passwordForm.watch('new_password');

  const onPolicySubmit = async (data: OrgPolicyFormData) => {
    setFeedback(null);
    try {
      const updated = await organizationApi.updateSettings({
        default_work_order_priority: data.default_work_order_priority,
        require_work_order_approval: data.require_work_order_approval,
      });
      setSettings(updated);
      setFeedback({ type: 'success', message: 'Maintenance policies updated successfully.' });
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setFeedback({
        type: 'error',
        message: errorObj.response?.data?.message || 'Failed to update operational settings.',
      });
    }
  };

  const onPasswordSubmit = async (data: ChangePasswordFormData) => {
    setFeedback(null);
    try {
      await authApi.changePassword({
        current_password: data.current_password,
        new_password: data.new_password,
        confirm_new_password: data.confirm_new_password,
      });
      passwordForm.reset();
      setFeedback({
        type: 'success',
        message:
          'Password changed successfully. Your other active refresh sessions have been revoked.',
      });
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setFeedback({
        type: 'error',
        message: errorObj.response?.data?.message || 'Password change failed.',
      });
    }
  };

  if (isLoading) {
    return (
      <div className="py-12 text-center text-xs text-muted-foreground animate-pulse">
        Loading settings...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-4">
        <p className="text-xs text-muted-foreground">
          Configure operating enterprise identity, operational governance, and personal credentials.
        </p>
      </div>

      {feedback && (
        <Alert type={feedback.type} title={feedback.type === 'success' ? 'Success' : 'Error'}>
          {feedback.message}
        </Alert>
      )}

      {/* Navigation Tabs */}
      <PagePillTabs
        ariaLabel="Settings sections"
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as SettingsTab)}
        items={[
          ...(canReadProfile
            ? [
                {
                  id: 'profile',
                  label: 'Organization Profile',
                  icon: <Building2 className="h-4 w-4" />,
                },
              ]
            : []),
          ...(canManageSettings
            ? [
                {
                  id: 'policies',
                  label: 'Operating Policies',
                  icon: <Sliders className="h-4 w-4" />,
                },
              ]
            : []),
          ...(canReadPermissions
            ? [
                {
                  id: 'permissions',
                  label: 'Access & Permissions',
                  icon: <KeyRound className="h-4 w-4" />,
                },
              ]
            : []),
          {
            id: 'account',
            label: 'Account Profile',
            icon: <User className="h-4 w-4" />,
          },
          {
            id: 'security',
            label: 'Security & Password',
            icon: <Key className="h-4 w-4" />,
          },
        ]}
      />

      {/* ── 1. Organization Profile Tab ────────────────────────────────────── */}
      {activeTab === 'profile' && canReadProfile && (
        <div className="space-y-6">
          <div className="w-full rounded-lg border border-border bg-card p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Organization Profile
            </div>
            {canManageProfile &&
              (isEditingOrgProfile ? (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={cancelOrgProfileEdit}
                    disabled={profileForm.formState.isSubmitting}
                    className="text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    form="org-profile-edit-form"
                    variant="primary"
                    size="sm"
                    isLoading={profileForm.formState.isSubmitting}
                    className="text-xs"
                  >
                    Save
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={beginOrgProfileEdit}
                  className="flex items-center gap-1.5 text-xs"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit
                </Button>
              ))}
          </div>

          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-border p-3 bg-muted/20">
              <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                Organization Name
              </span>
              <div className="font-semibold text-foreground mt-0.5">{profile?.name || '—'}</div>
            </div>
            <div className="rounded-lg border border-border p-3 bg-muted/20">
              <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                Organization Code
              </span>
              <div className="font-mono font-bold text-foreground mt-0.5">
                {profile?.organization_code || '—'}
              </div>
            </div>
            <div className="rounded-lg border border-border p-3 bg-muted/20">
              <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                Industry
              </span>
              <div className="font-medium text-foreground mt-0.5">{profile?.industry || '—'}</div>
            </div>
            <div className="rounded-lg border border-border p-3 bg-muted/20">
              <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                Country
              </span>
              <div className="font-medium text-foreground mt-0.5">{profile?.country_code || '—'}</div>
            </div>
          </div>

          {isEditingOrgProfile && canManageProfile ? (
            <form
              id="org-profile-edit-form"
              onSubmit={profileForm.handleSubmit(onProfileSubmit)}
              className="grid grid-cols-1 gap-4 lg:grid-cols-2"
              noValidate
            >
              <TextField
                id="timezone"
                label="Operating Timezone"
                required
                error={profileForm.formState.errors.timezone?.message}
                {...profileForm.register('timezone')}
              />

              <TextField
                id="website"
                label="Website URL"
                placeholder="Enter Website URL"
                error={profileForm.formState.errors.website?.message}
                {...profileForm.register('website')}
              />

              <div className="lg:col-span-2">
                <TextareaField
                  id="address"
                  label="Physical Facility Address"
                  rows={3}
                  placeholder="Enter Address"
                  error={profileForm.formState.errors.address?.message}
                  {...profileForm.register('address')}
                />
              </div>
            </form>
          ) : (
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-border p-3 bg-muted/20">
                <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                  Operating Timezone
                </span>
                <div className="font-semibold text-foreground mt-0.5">{profile?.timezone || '—'}</div>
              </div>
              <div className="rounded-lg border border-border p-3 bg-muted/20">
                <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                  Website URL
                </span>
                <div className="font-mono text-foreground mt-0.5 break-all">
                  {profile?.website || 'Not set'}
                </div>
              </div>
              <div className="rounded-lg border border-border p-3 bg-muted/20 sm:col-span-2">
                <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                  Physical Facility Address
                </span>
                <div className="font-medium text-foreground mt-0.5 whitespace-pre-wrap">
                  {profile?.address || 'Not set'}
                </div>
              </div>
            </div>
          )}

          <WorkingDaysSelector
            variant="inline"
            value={
              isEditingOrgProfile
                ? workingDaysDraft
                : (settings?.working_days ?? [1, 2, 3, 4, 5])
            }
            onChange={setWorkingDaysDraft}
            disabled={!isEditingOrgProfile || !canManageSettings || profileForm.formState.isSubmitting}
          />
          </div>

          <OrgShiftsAndWorkingDaysSection settings={settings} />
        </div>
      )}

      {/* ── 2. Maintenance Policies Tab ────────────────────────────────────── */}
      {activeTab === 'policies' && canManageSettings && (
        <div className="w-full rounded-lg border border-border bg-card p-6 space-y-5">
          {settings?.updated_at && (
            <p className="text-[11px] text-muted-foreground pb-1">
              Policy last updated: {new Date(settings.updated_at).toLocaleString()}
            </p>
          )}
          <form onSubmit={policyForm.handleSubmit(onPolicySubmit)} className="space-y-4">
            <SelectField
              id="default_work_order_priority"
              label="Default Work Order Priority"
              options={[
                { value: 'LOW', label: 'Low' },
                { value: 'MEDIUM', label: 'Medium' },
                { value: 'HIGH', label: 'High' },
                { value: 'CRITICAL', label: 'Critical' },
              ]}
              error={policyForm.formState.errors.default_work_order_priority?.message}
              {...policyForm.register('default_work_order_priority')}
            />

            <div className="flex items-start gap-3 rounded border border-border p-3.5 bg-muted/20">
              <input
                id="require_work_order_approval"
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary"
                {...policyForm.register('require_work_order_approval')}
              />
              <div className="text-xs">
                <label htmlFor="require_work_order_approval" className="font-semibold text-foreground">
                  Require Supervisor Approval on Work Completion
                </label>
                <p className="text-muted-foreground mt-0.5">
                  When enabled, completed work orders transition to REVIEW status before final sign-off.
                </p>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="md"
              isLoading={policyForm.formState.isSubmitting}
            >
              Save Policies
            </Button>
          </form>
        </div>
      )}

      {/* ── 3. Access & Permissions Tab ────────────────────────────────────── */}
      {activeTab === 'permissions' && canReadPermissions && (
        <div className="w-full rounded-lg border border-border bg-card p-6 space-y-6">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div>
              <div className="text-sm font-semibold text-foreground">RBAC Security Catalogue</div>
              <p className="text-xs text-muted-foreground">
                Authoritative system permissions seeded in database revision 0003.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded bg-primary/10 border border-primary/20 px-2 py-0.5 font-mono text-[10px] font-bold text-primary">
                {permissions.length} Seeded Permissions
              </span>
              {canManageRoles && (
                <Link to="/settings/roles">
                  <Button type="button" variant="secondary" size="sm">
                    Manage Custom Roles
                  </Button>
                </Link>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Built-in System Roles
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {roles.map((r) => (
                <div key={r.id} className="rounded border border-border p-3 bg-muted/20 text-xs">
                  <div className="flex items-center justify-between font-semibold text-foreground">
                    <span>{r.name}</span>
                    <span className="font-mono text-[10px] text-primary">{r.code}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1">{r.description}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Active Permissions Matrix
            </div>
            <div className="max-h-64 overflow-y-auto rounded border border-border divide-y divide-border">
              {permissions.map((p) => (
                <div key={p.code} className="p-2.5 text-xs flex items-center justify-between bg-card">
                  <div>
                    <span className="font-mono font-medium text-foreground">{p.code}</span>
                    <p className="text-[10px] text-muted-foreground">{p.description}</p>
                  </div>
                  <span className="font-mono text-[10px] text-muted-foreground uppercase">
                    {p.module_code}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── 4. Account Profile Tab ─────────────────────────────────────────── */}
      {activeTab === 'account' && (
        <div className="w-full rounded-lg border border-border bg-card p-6 space-y-4">
          <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            User Account Details
          </div>

          <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded border border-border p-3 bg-muted/20">
              <span className="text-muted-foreground uppercase text-[10px]">Full Name</span>
              <div className="font-semibold text-foreground mt-0.5">{user?.full_name}</div>
            </div>

            <div className="rounded border border-border p-3 bg-muted/20">
              <span className="text-muted-foreground uppercase text-[10px]">User Code</span>
              <div className="font-mono font-semibold text-foreground mt-0.5">{user?.user_code}</div>
            </div>

            <div className="rounded border border-border p-3 bg-muted/20">
              <span className="text-muted-foreground uppercase text-[10px]">Email Address</span>
              <div className="font-mono text-foreground mt-0.5">{user?.email}</div>
            </div>

            <div className="rounded border border-border p-3 bg-muted/20">
              <span className="text-muted-foreground uppercase text-[10px]">Account Status</span>
              <div className="font-mono font-bold text-success mt-0.5">{user?.status || 'ACTIVE'}</div>
            </div>
          </div>

          <div className="rounded border border-border p-3 bg-muted/20 text-xs">
            <span className="text-muted-foreground uppercase text-[10px]">Assigned System Roles</span>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {user?.roles?.map((r) => (
                <span
                  key={r}
                  className="rounded bg-primary/10 border border-primary/20 px-2 py-0.5 font-mono text-[10px] font-bold text-primary"
                >
                  {r}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── 5. Security & Password Tab ─────────────────────────────────────── */}
      {activeTab === 'security' && (
        <div className="w-full rounded-lg border border-border bg-card p-6 space-y-5">
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Change Account Password
            </div>
            <p className="text-xs text-muted-foreground">
              Passphrase changes enforce NIST SP 800-63B standards and revoke other active refresh
              sessions.
            </p>
          </div>

          <form
            onSubmit={passwordForm.handleSubmit(onPasswordSubmit)}
            className="grid w-full grid-cols-1 gap-4 md:grid-cols-2"
            noValidate
          >
            <PasswordField
              id="current_password"
              label="Current Password"
              required
              error={passwordForm.formState.errors.current_password?.message}
              {...passwordForm.register('current_password')}
            />

            <div className="space-y-3 md:row-span-2">
              <PasswordField
                id="new_password"
                label="New Password"
                required
                error={passwordForm.formState.errors.new_password?.message}
                {...passwordForm.register('new_password')}
              />
              <PasswordStrengthMeter password={watchedNewPassword || ''} />
            </div>

            <ConfirmPasswordField
              id="confirm_new_password"
              label="Confirm New Password"
              required
              error={passwordForm.formState.errors.confirm_new_password?.message}
              {...passwordForm.register('confirm_new_password')}
            />

            <div className="md:col-span-2">
              <Button
                type="submit"
                variant="primary"
                size="md"
                isLoading={passwordForm.formState.isSubmitting}
              >
                Update Password
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

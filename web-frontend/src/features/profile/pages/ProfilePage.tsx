import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Crown,
  Edit3,
  Layers,
  Lock,
  Mail,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { NameField, PhoneField, TextField } from '@/components/forms';
import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { PagePillTabs } from '@/components/ui/PillNav';
import { departmentsApi } from '@/lib/api/departments.api';
import { usersApi } from '@/lib/api/users.api';
import { formatDate } from '@/lib/utils';
import {
  emailChangeSchema,
  userEditSchema,
  type EmailChangeFormData,
  type UserEditFormData,
} from '@/lib/validation';
import { useAuthStore } from '@/store/auth.store';
import type {
  Department,
  EmailChangeVerification,
  MyProfile,
  PermissionWithProvenance,
  UserEffectivePermissions,
} from '@/types/api';

type TabKey = 'overview' | 'work' | 'permissions' | 'security';

const DAY_LABELS: Record<number, string> = {
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
  7: 'Sun',
};

function formatWorkingDays(days?: number[]): string {
  if (!days || days.length === 0) return 'Days unassigned';
  return days.map((d) => DAY_LABELS[d] || `Day ${d}`).join(', ');
}

export function ProfilePage() {
  const { hasPermission } = useAuthStore();
  const canManageProfiles = hasPermission('users.manage_profiles');

  const [activeTab, setActiveTab] = useState<TabKey>('overview');

  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [effectivePerms, setEffectivePerms] = useState<UserEffectivePermissions | null>(null);
  const [pendingEmailChange, setPendingEmailChange] = useState<EmailChangeVerification | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Inline overview edit
  const [isEditingOverview, setIsEditingOverview] = useState(false);
  const [isSavingOverview, setIsSavingOverview] = useState(false);

  // Email Change Modal (verification flow still uses modal)
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [isSubmittingEmail, setIsSubmittingEmail] = useState(false);

  // Permissions filtering
  const [permSearch, setPermSearch] = useState('');
  const [selectedModule, setSelectedModule] = useState('ALL');

  // Inline overview form (preferred always; official fields when permitted)
  const {
    register: registerOverview,
    handleSubmit: handleSubmitOverview,
    control: controlOverview,
    reset: resetOverview,
    formState: { errors: overviewErrors },
  } = useForm<UserEditFormData>({
    resolver: zodResolver(userEditSchema),
    defaultValues: {
      full_name: '',
      preferred_display_name: '',
      mobile_number: '',
      employee_id: '',
      department_id: '',
    },
  });

  // Form for email change
  const {
    register: registerEmail,
    handleSubmit: handleSubmitEmail,
    reset: resetEmail,
    formState: { errors: emailErrors },
  } = useForm<EmailChangeFormData>({
    resolver: zodResolver(emailChangeSchema),
    defaultValues: { new_email: '' },
  });

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [profileData, permsData] = await Promise.all([
        usersApi.getMyProfile(),
        usersApi.getMyEffectivePermissions(),
      ]);
      setProfile(profileData);
      setEffectivePerms(permsData);

      // Check pending email change
      try {
        const pending = await usersApi.getPendingEmailChange(profileData.id);
        setPendingEmailChange(pending);
      } catch {
        // Pending check is non-fatal
      }

      // Load departments if admin
      if (canManageProfiles) {
        try {
          const depts = await departmentsApi.listDepartments({ status: 'ACTIVE' });
          setDepartments(depts);
        } catch {
          // Non-fatal
        }
      }
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(
        errorObj.response?.data?.message ||
        'Failed to load user profile and permissions. Please retry.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [canManageProfiles]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Derived filtered permissions
  const filteredPermissions = useMemo(() => {
    if (!effectivePerms?.permissions) return [];

    let list = effectivePerms.permissions;

    if (selectedModule !== 'ALL') {
      list = list.filter((p) => p.module_code === selectedModule);
    }

    if (permSearch.trim()) {
      const query = permSearch.toLowerCase().trim();
      list = list.filter(
        (p) =>
          p.code.toLowerCase().includes(query) ||
          p.description?.toLowerCase().includes(query) ||
          p.module_code.toLowerCase().includes(query) ||
          p.granted_by_roles.some((r) => r.name.toLowerCase().includes(query) || r.code.toLowerCase().includes(query))
      );
    }

    return list;
  }, [effectivePerms, selectedModule, permSearch]);

  // Group filtered permissions by module
  const permissionsByModule = useMemo(() => {
    const map = new Map<string, PermissionWithProvenance[]>();
    for (const p of filteredPermissions) {
      const existing = map.get(p.module_code) || [];
      existing.push(p);
      map.set(p.module_code, existing);
    }
    return map;
  }, [filteredPermissions]);

  const beginOverviewEdit = () => {
    if (!profile) return;
    resetOverview({
      full_name: profile.full_name,
      preferred_display_name: profile.preferred_display_name || '',
      mobile_number: profile.mobile_number || '',
      employee_id: profile.employee_id || '',
      department_id: profile.department?.id || '',
    });
    setIsEditingOverview(true);
  };

  const cancelOverviewEdit = () => {
    setIsEditingOverview(false);
    if (!profile) return;
    resetOverview({
      full_name: profile.full_name,
      preferred_display_name: profile.preferred_display_name || '',
      mobile_number: profile.mobile_number || '',
      employee_id: profile.employee_id || '',
      department_id: profile.department?.id || '',
    });
  };

  const onSaveOverview = async (data: UserEditFormData) => {
    if (!profile) return;
    setIsSavingOverview(true);
    setFeedback(null);
    try {
      if (canManageProfiles) {
        await usersApi.updateUser(profile.id, {
          full_name: data.full_name,
          preferred_display_name: data.preferred_display_name?.trim() || null,
          mobile_number: data.mobile_number?.trim() || null,
          employee_id: data.employee_id?.trim() || null,
          department_id: data.department_id || null,
        });
        const fresh = await usersApi.getMyProfile();
        setProfile(fresh);
        setFeedback({ type: 'success', message: 'Profile updated successfully.' });
      } else {
        const updated = await usersApi.updateMyProfile({
          preferred_display_name: data.preferred_display_name?.trim() || null,
        });
        setProfile(updated);
        setFeedback({ type: 'success', message: 'Preferred display name updated successfully.' });
      }
      setIsEditingOverview(false);
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setFeedback({
        type: 'error',
        message: errorObj.response?.data?.message || 'Failed to update profile.',
      });
    } finally {
      setIsSavingOverview(false);
    }
  };

  // Handle Email Change Initiation
  const onInitiateEmailChange = async (data: EmailChangeFormData) => {
    if (!profile) return;
    setIsSubmittingEmail(true);
    setFeedback(null);
    try {
      const pending = await usersApi.initiateEmailChange(profile.id, data.new_email.trim());
      setPendingEmailChange(pending);
      setEmailModalOpen(false);
      resetEmail();
      setFeedback({
        type: 'success',
        message: `Email change verification initiated for ${pending.new_email}. A verification link has been generated.`,
      });
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setFeedback({
        type: 'error',
        message: errorObj.response?.data?.message || 'Failed to initiate email change.',
      });
    } finally {
      setIsSubmittingEmail(false);
    }
  };

  // Handle Resend Email Verification
  const handleResendEmail = async () => {
    if (!profile) return;
    setFeedback(null);
    try {
      const res = await usersApi.resendEmailChange(profile.id);
      setPendingEmailChange(res);
      setFeedback({
        type: 'success',
        message: `Fresh email verification link generated for ${res.new_email}.`,
      });
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setFeedback({
        type: 'error',
        message: errorObj.response?.data?.message || 'Failed to resend email verification.',
      });
    }
  };

  // Handle Cancel Email Verification
  const handleCancelEmail = async () => {
    if (!profile) return;
    setFeedback(null);
    try {
      await usersApi.cancelEmailChange(profile.id);
      setPendingEmailChange(null);
      setFeedback({
        type: 'success',
        message: 'Pending email change request cancelled.',
      });
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setFeedback({
        type: 'error',
        message: errorObj.response?.data?.message || 'Failed to cancel email change request.',
      });
    }
  };

  if (isLoading) {
    return (
      <SubPageContainer data-testid="profile-page" className="w-full">
        <div className="space-y-6 animate-pulse">
          <div className="h-28 rounded-lg border border-border bg-card p-6" />
          <div className="h-10 w-80 rounded-lg bg-muted" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="h-64 rounded-xl border border-border bg-card p-6" />
            <div className="h-64 rounded-xl border border-border bg-card p-6" />
          </div>
        </div>
      </SubPageContainer>
    );
  }

  if (error || !profile) {
    return (
      <SubPageContainer data-testid="profile-page" className="w-full">
        <div className="max-w-2xl mx-auto py-12 space-y-4">
          <Alert type="error" title="Profile Unavailable">
            {error || 'Profile could not be loaded.'}
          </Alert>
          <Button onClick={() => void loadData()} className="flex items-center gap-2">
            <RefreshCw className="h-4 w-4" />
            Retry loading
          </Button>
        </div>
      </SubPageContainer>
    );
  }

  const roles = profile.roles || [];
  const officialLocked = !canManageProfiles;

  return (
    <SubPageContainer data-testid="profile-page" className="w-full">
      <h1 className="sr-only">My Profile</h1>

      {/* ── Feedback Banner ──────────────────────────────────────────────── */}
      {feedback && (
        <Alert
          type={feedback.type === 'error' ? 'error' : 'success'}
          title={feedback.type === 'error' ? 'Action Failed' : 'Success'}
        >
          {feedback.message}
        </Alert>
      )}

      {/* ── Pending Email Change Banner ──────────────────────────────────── */}
      {pendingEmailChange && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-amber-900 dark:text-amber-200 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <Mail className="h-5 w-5 text-amber-500 shrink-0" />
            <div className="text-xs">
              <span className="font-bold">Pending Email Change:</span> A change to{' '}
              <span className="font-mono font-semibold">{pendingEmailChange.new_email}</span> is awaiting verification.
              Your current login remains <span className="font-mono">{profile.email}</span> until verified.
            </div>
          </div>
          {canManageProfiles && (
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleResendEmail()}
                className="text-xs h-7 border-amber-500/40 hover:bg-amber-500/20"
              >
                Resend Link
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleCancelEmail()}
                className="text-xs h-7 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
              >
                Cancel
              </Button>
            </div>
          )}
        </div>
      )}

      {/* ── Navigation Tabs ────────────────────────────────────────────── */}
      <PagePillTabs
        ariaLabel="My Profile sections"
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as TabKey)}
        items={[
          {
            id: 'overview',
            label: 'Profile Overview',
            icon: <UserIcon className="h-4 w-4" />,
          },
          {
            id: 'work',
            label: 'Organization & Work',
            icon: <Building2 className="h-4 w-4" />,
          },
          {
            id: 'permissions',
            label: effectivePerms
              ? `Roles & Effective Permissions (${effectivePerms.total_permissions})`
              : 'Roles & Effective Permissions',
            icon: <ShieldCheck className="h-4 w-4" />,
          },
          {
            id: 'security',
            label: 'Account Security',
            icon: <Lock className="h-4 w-4" />,
          },
        ]}
      />

      {/* ── Tab 1: Profile Overview ────────────────────────────────────── */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <form
            onSubmit={handleSubmitOverview(onSaveOverview)}
            className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-sm xl:col-span-2"
            noValidate
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-sm font-bold text-foreground flex items-center gap-2">
                <UserIcon className="h-4 w-4 text-primary" />
                Personal Identification
              </h3>
              <div className="flex items-center gap-2">
                {!isEditingOverview ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={beginOverviewEdit}
                    className="flex items-center gap-1.5 text-xs"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit Profile
                  </Button>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={cancelOverviewEdit}
                      disabled={isSavingOverview}
                      className="text-xs"
                    >
                      Cancel
                    </Button>
                    <Button type="submit" size="sm" disabled={isSavingOverview} className="text-xs">
                      {isSavingOverview ? 'Saving...' : 'Save Changes'}
                    </Button>
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {isEditingOverview ? (
                <>
                  <TextField
                    id="overview-preferred-name"
                    label="Preferred Display Name"
                    placeholder="Enter Display Name"
                    {...registerOverview('preferred_display_name')}
                    error={overviewErrors.preferred_display_name?.message}
                  />
                  <NameField
                    id="overview-full-name"
                    label="Full / Legal Name"
                    required
                    disabled={officialLocked}
                    className={officialLocked ? 'cursor-not-allowed opacity-80' : undefined}
                    {...registerOverview('full_name')}
                    error={overviewErrors.full_name?.message}
                  />
                  <TextField
                    id="overview-employee-id"
                    label="Employee ID"
                    placeholder="Enter Employee ID"
                    disabled={officialLocked}
                    className={officialLocked ? 'cursor-not-allowed opacity-80' : undefined}
                    {...registerOverview('employee_id')}
                    error={overviewErrors.employee_id?.message}
                  />
                  <div>
                    <label htmlFor="overview-dept-select" className="mb-1 block text-xs font-semibold text-foreground">
                      Department
                    </label>
                    <select
                      id="overview-dept-select"
                      disabled={officialLocked}
                      {...registerOverview('department_id')}
                      className={`h-9 w-full rounded border border-border bg-muted/60 px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-primary ${
                        officialLocked ? 'cursor-not-allowed opacity-80 bg-muted/40' : ''
                      }`}
                    >
                      <option value="">Unassigned</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.department_code})
                        </option>
                      ))}
                      {profile.department &&
                        !departments.some((d) => d.id === profile.department?.id) && (
                          <option value={profile.department.id}>
                            {profile.department.name} ({profile.department.department_code})
                          </option>
                        )}
                    </select>
                  </div>
                  <div>
                    <TextField
                      id="overview-email"
                      label="Email Address"
                      value={profile.email}
                      disabled
                      readOnly
                      className="cursor-not-allowed opacity-80"
                    />
                    {pendingEmailChange && (
                      <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold mt-1">
                        Pending change to: {pendingEmailChange.new_email}
                      </div>
                    )}
                  </div>
                  <PhoneField
                    id="overview-phone"
                    name="mobile_number"
                    label="Phone Number"
                    control={controlOverview}
                    disabled={officialLocked}
                    error={overviewErrors.mobile_number?.message}
                  />
                </>
              ) : (
                <>
                  <div className="rounded-lg border border-border p-3 bg-muted/20">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                      Preferred Display Name
                    </span>
                    <div className="font-semibold text-foreground mt-0.5">
                      {profile.preferred_display_name || 'Not set'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border p-3 bg-muted/20">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                      Full / Legal Name
                    </span>
                    <div className="font-semibold text-foreground mt-0.5">{profile.full_name}</div>
                  </div>
                  <div className="rounded-lg border border-border p-3 bg-muted/20">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                      Employee ID
                    </span>
                    <div className="font-mono text-foreground mt-0.5">
                      {profile.employee_id || 'Not assigned'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border p-3 bg-muted/20">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                      Department
                    </span>
                    <div className="font-semibold text-foreground mt-0.5">
                      {profile.department ? profile.department.name : 'Unassigned'}
                    </div>
                    {profile.department && (
                      <div className="font-mono text-[11px] text-muted-foreground mt-0.5">
                        {profile.department.department_code}
                      </div>
                    )}
                  </div>
                  <div className="rounded-lg border border-border p-3 bg-muted/20">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                      Email Address
                    </span>
                    <div className="font-mono text-foreground mt-0.5 break-all">{profile.email}</div>
                    {pendingEmailChange && (
                      <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold mt-1">
                        Pending change to: {pendingEmailChange.new_email}
                      </div>
                    )}
                  </div>
                  <div className="rounded-lg border border-border p-3 bg-muted/20 sm:col-span-2">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">
                      Phone Number
                    </span>
                    <div className="font-mono text-foreground mt-0.5">
                      {profile.mobile_number || 'Not provided'}
                    </div>
                  </div>
                </>
              )}

              <div className="rounded-lg border border-border p-3 bg-muted/20 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Clock className="h-3 w-3 text-primary" />
                    Applicable Operational Shift
                  </span>
                  <div className="flex items-center gap-1.5">
                    {profile.shift_resolution_status === 'DEPARTMENT_SHIFT' && (
                      <span className="text-[10px] font-semibold text-sky-600 dark:text-sky-400 bg-sky-500/10 border border-sky-500/20 rounded px-1.5 py-0.5">
                        Department Shift
                      </span>
                    )}
                    {profile.shift_resolution_status === 'ORGANIZATION_DEFAULT' && (
                      <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded px-1.5 py-0.5">
                        Organization Default
                      </span>
                    )}
                    {profile.shift && (
                      <span className="font-mono text-[10px] font-bold text-primary bg-primary/10 border border-primary/20 rounded px-1.5 py-0.5">
                        {profile.shift.shift_code}
                      </span>
                    )}
                  </div>
                </div>
                {profile.shift ? (
                  <div className="mt-1 space-y-0.5">
                    <div className="font-semibold text-foreground">{profile.shift.name}</div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {profile.shift.start_time.slice(0, 5)} – {profile.shift.end_time.slice(0, 5)}
                      {profile.shift.crosses_midnight && ' (+1 day)'}
                    </div>
                    <div className="text-[11px] text-muted-foreground/80">
                      {formatWorkingDays(profile.shift.working_days)}
                    </div>
                  </div>
                ) : (
                  <div className="text-muted-foreground text-xs mt-1">
                    {profile.shift_resolution_status === 'AMBIGUOUS_DEPARTMENT' && (
                      'Multiple active shifts are configured for your department. Individual roster assignment is not available yet.'
                    )}
                    {profile.shift_resolution_status === 'AMBIGUOUS_ORGANIZATION_DEFAULT' && (
                      'Multiple organization-wide shifts are configured. Individual roster assignment is not available yet.'
                    )}
                    {(profile.shift_resolution_status === 'NO_SHIFT' || !profile.shift_resolution_status) && (
                      'No active shift is configured for your department or organization.'
                    )}
                  </div>
                )}
              </div>
            </div>

            {canManageProfiles && (
              <div className="pt-2 border-t border-border flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    resetEmail();
                    setEmailModalOpen(true);
                  }}
                  className="text-xs"
                >
                  <Mail className="h-3.5 w-3.5 mr-1" />
                  Initiate Email Change
                </Button>
              </div>
            )}
          </form>

          <div className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-sm">
            <h3 className="font-display text-sm font-bold text-foreground flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Assigned Access Profile
            </h3>

            <div className="space-y-3">
              <div className="rounded-lg border border-border p-3 bg-muted/20">
                <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">Account Status</span>
                <div className="font-mono font-bold text-foreground mt-0.5 flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  {profile.status}
                </div>
              </div>

              <div className="rounded-lg border border-border p-3 bg-muted/20">
                <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">Assigned Roles</span>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {roles.map((r) => (
                    <span
                      key={r.id}
                      className="rounded bg-primary/10 border border-primary/20 px-2.5 py-1 text-xs font-semibold text-primary"
                    >
                      {r.name}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Tab 2: Organization & Work Information ─────────────────────── */}
      {activeTab === 'work' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-border bg-card p-4 space-y-1 shadow-sm">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Building2 className="h-4 w-4 text-primary" />
                <span>Operating Facility</span>
              </div>
              <div className="text-sm font-bold text-foreground">
                {profile.organization ? profile.organization.name : 'Unassigned'}
              </div>
              {profile.organization && (
                <div className="font-mono text-xs text-muted-foreground">
                  Org Code: {profile.organization.organization_code}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-border bg-card p-4 space-y-1 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Clock className="h-4 w-4 text-primary" />
                  <span>Applicable Operational Shift</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {profile.shift_resolution_status === 'DEPARTMENT_SHIFT' && (
                    <span className="text-[10px] font-semibold text-sky-600 dark:text-sky-400 bg-sky-500/10 border border-sky-500/20 rounded px-1.5 py-0.5">
                      Department Shift
                    </span>
                  )}
                  {profile.shift_resolution_status === 'ORGANIZATION_DEFAULT' && (
                    <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded px-1.5 py-0.5">
                      Organization Default
                    </span>
                  )}
                  {profile.shift && (
                    <span className="font-mono text-[10px] font-bold text-primary bg-primary/10 border border-primary/20 rounded px-1.5 py-0.5">
                      {profile.shift.shift_code}
                    </span>
                  )}
                </div>
              </div>
              {profile.shift ? (
                <div>
                  <div className="text-sm font-bold text-foreground">{profile.shift.name}</div>
                  <div className="font-mono text-xs text-muted-foreground mt-0.5">
                    {profile.shift.start_time.slice(0, 5)} – {profile.shift.end_time.slice(0, 5)}
                    {profile.shift.crosses_midnight && ' (+1 day)'}
                  </div>
                  <div className="text-[11px] text-muted-foreground/80 mt-1">
                    {formatWorkingDays(profile.shift.working_days)}
                  </div>
                </div>
              ) : (
                <div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {profile.shift_resolution_status === 'AMBIGUOUS_DEPARTMENT' && (
                      'Multiple active shifts are configured for your department. Individual roster assignment is not available yet.'
                    )}
                    {profile.shift_resolution_status === 'AMBIGUOUS_ORGANIZATION_DEFAULT' && (
                      'Multiple organization-wide shifts are configured. Individual roster assignment is not available yet.'
                    )}
                    {(profile.shift_resolution_status === 'NO_SHIFT' || !profile.shift_resolution_status) && (
                      'No active shift is configured for your department or organization.'
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Teams Table */}
          <div className="rounded-xl border border-border bg-card p-5 space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-foreground flex items-center gap-2">
                <Users className="h-4 w-4 text-primary" />
                Active Team Memberships
              </h3>
              <span className="text-xs text-muted-foreground font-mono">
                {profile.teams.length} assigned
              </span>
            </div>

            {profile.teams.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                No active team memberships assigned to your account.
              </div>
            ) : (
              <div className="divide-y divide-border rounded-lg border border-border overflow-hidden">
                {profile.teams.map((tm) => (
                  <div
                    key={tm.id}
                    className="flex flex-col sm:flex-row sm:items-center sm:justify-between p-3 gap-2 bg-muted/10 hover:bg-muted/20 transition-colors"
                  >
                    <div>
                      <div className="text-xs font-bold text-foreground flex items-center gap-2">
                        {tm.name}
                        <span className="font-mono text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                          {tm.team_code}
                        </span>
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        Role: <span className="font-semibold text-foreground">{tm.membership_role}</span>
                        {tm.joined_at && (
                          <span className="ml-2 font-mono text-[10px]">
                            Joined: {formatDate(tm.joined_at)}
                          </span>
                        )}
                      </div>
                    </div>

                    {tm.is_team_lead && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                        <Crown className="h-3 w-3" />
                        Lead
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Tab 3: Authoritative Effective Permissions & Provenance ───── */}
      {activeTab === 'permissions' && (
        <div className="space-y-4">
          {/* Assigned Roles Breakdown */}
          <div className="rounded-xl border border-border bg-card p-5 space-y-3 shadow-sm">
            <h3 className="font-display text-sm font-bold text-foreground flex items-center gap-2">
              <Shield className="h-4 w-4 text-primary" />
              Assigned Roles ({roles.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {roles.map((r) => (
                <div key={r.id} className="rounded-lg border border-border p-3 bg-muted/10 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-foreground">{r.name}</span>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${r.is_system
                          ? 'bg-primary/10 text-primary border-primary/20'
                          : 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20'
                        }`}
                    >
                      {r.is_system ? 'System' : 'Custom'}
                    </span>
                  </div>
                  <div className="font-mono text-[10px] text-muted-foreground">{r.code}</div>
                  {r.description && <p className="text-[11px] text-muted-foreground">{r.description}</p>}
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl border border-border bg-card p-4 space-y-1 shadow-sm">
              <div className="text-xs text-muted-foreground">Active Roles</div>
              <div className="text-2xl font-black font-display text-foreground">{roles.length}</div>
            </div>
            <div className="rounded-xl border border-border bg-card p-4 space-y-1 shadow-sm">
              <div className="text-xs text-muted-foreground">Total Effective Permissions</div>
              <div className="text-2xl font-black font-display text-primary">
                {effectivePerms?.total_permissions || 0}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-card p-4 space-y-1 shadow-sm">
              <div className="text-xs text-muted-foreground">Functional Modules Covered</div>
              <div className="text-2xl font-black font-display text-foreground">
                {effectivePerms?.modules.length || 0}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-xs text-foreground shadow-sm flex items-start gap-3">
            <Sparkles className="h-4 w-4 text-primary shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Why do I have these permissions?</span> Effective permissions are derived
              strictly as the union of rights from your active assigned roles. When multiple roles grant the same
              permission, all granting sources are credited below. Inactive roles confer zero permissions.
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search permissions..."
                value={permSearch}
                onChange={(e) => setPermSearch(e.target.value)}
                className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <select
              value={selectedModule}
              onChange={(e) => setSelectedModule(e.target.value)}
              className="rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="ALL">All Modules ({effectivePerms?.modules.length || 0})</option>
              {effectivePerms?.modules.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <Button variant="outline" size="sm" onClick={() => void loadData()} className="flex items-center gap-1 text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Refresh Matrix
            </Button>
          </div>

          {permissionsByModule.size === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center text-xs text-muted-foreground">
              No permissions match your filter.
            </div>
          ) : (
            <div className="space-y-4">
              {Array.from(permissionsByModule.entries()).map(([moduleCode, perms]) => (
                <div key={moduleCode} className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-sm">
                  <div className="flex items-center justify-between border-b border-border pb-2">
                    <h4 className="font-mono text-xs font-bold text-primary flex items-center gap-2">
                      <Layers className="h-3.5 w-3.5" />
                      {moduleCode}
                    </h4>
                    <span className="text-[10px] text-muted-foreground font-mono">{perms.length} rights</span>
                  </div>

                  <div className="divide-y divide-border">
                    {perms.map((p) => (
                      <div
                        key={p.id}
                        className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 hover:bg-muted/10 px-2 rounded-lg transition-colors"
                      >
                        <div>
                          <div className="font-mono text-xs font-bold text-foreground">{p.code}</div>
                          <div className="text-[11px] text-muted-foreground">{p.description || p.name}</div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1 sm:justify-end">
                          <span className="text-[10px] text-muted-foreground mr-1">Granted by:</span>
                          {p.granted_by_roles.map((r) => (
                            <span
                              key={r.id}
                              className="rounded bg-muted px-2 py-0.5 text-[10px] font-semibold text-foreground border border-border"
                            >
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
      )}

      {/* ── Tab 4: Account Security ────────────────────────────────────── */}
      {activeTab === 'security' && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-sm">
          <h3 className="font-display text-sm font-bold text-foreground flex items-center gap-2">
            <Lock className="h-4 w-4 text-primary" />
            Security &amp; Session Audit
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-border p-3 bg-muted/20">
              <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">Account Status</span>
              <div className="font-semibold text-foreground mt-0.5 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                {profile.status}
              </div>
            </div>

            <div className="rounded-lg border border-border p-3 bg-muted/20">
              <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">Account Created</span>
              <div className="font-mono text-foreground mt-0.5 flex items-center gap-2">
                <Calendar className="h-4 w-4 text-muted-foreground" />
                {formatDate(profile.created_at)}
              </div>
            </div>

            <div className="rounded-lg border border-border p-3 bg-muted/20">
              <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">Last Login</span>
              <div className="font-mono text-foreground mt-0.5 flex items-center gap-2">
                <Clock className="h-4 w-4 text-muted-foreground" />
                {profile.last_login_at ? formatDate(profile.last_login_at) : 'Never'}
              </div>
            </div>

            <div className="rounded-lg border border-border p-3 bg-muted/20">
              <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground">Login Identity</span>
              <div className="font-mono text-foreground mt-0.5 break-all">{profile.email}</div>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-muted/10 p-3 text-xs text-muted-foreground flex items-start gap-2">
            <ShieldCheck className="h-4 w-4 text-primary shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-foreground">Password & Identity Standard: </span>
              Authentication adheres to NIST SP 800-63B guidelines with salted Argon2id password hashing. Secrets and raw tokens are never exposed over API telemetry.
            </div>
          </div>
        </div>
      )}

      {/* ── Initiate Email Change Modal ────────────────────────────────── */}
      {canManageProfiles && (
        <Modal
          isOpen={emailModalOpen}
          onClose={() => setEmailModalOpen(false)}
        >
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div>
              <h3 className="text-base font-bold text-foreground">Initiate Verified Email Change</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                A verification link will be sent to the proposed address. Your active login credentials remain unchanged until verification succeeds.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEmailModalOpen(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <form onSubmit={handleSubmitEmail(onInitiateEmailChange)} className="space-y-4 pt-4">
            <div className="rounded-lg border border-border p-3 bg-muted/20 text-xs">
              <span className="text-muted-foreground">Current Active Email:</span>
              <div className="font-mono font-bold text-foreground mt-0.5">{profile.email}</div>
            </div>

            <TextField
              id="change-email-input"
              label="Proposed New Email Address"
              type="email"
              placeholder="Enter Email Address"
              {...registerEmail('new_email')}
              error={emailErrors.new_email?.message}
              required
            />

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEmailModalOpen(false)}
                disabled={isSubmittingEmail}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmittingEmail} className="flex items-center gap-1.5">
                <Send className="h-3.5 w-3.5" />
                {isSubmittingEmail ? 'Sending...' : 'Send Verification Link'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </SubPageContainer>
  );
}

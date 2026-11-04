import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { formatDate } from '@/lib/utils';
import type { Department, EmailChangeVerification, UserDetail } from '@/types/api';

import { formatWorkingDays } from '../../utils/userDetails.utils';

export interface UserOverviewTabProps {
  user: UserDetail;
  departments: Department[];
  pendingEmailChange: EmailChangeVerification | null;
  canUpdate: boolean;
  isSubmittingAction?: boolean;
  onOpenEmailChangeModal: () => void;
  onResendEmailChange: () => void | Promise<void>;
  onCancelEmailChange: () => void | Promise<void>;
}

export const UserOverviewTab: React.FC<UserOverviewTabProps> = ({
  user,
  departments,
  pendingEmailChange,
  canUpdate,
  isSubmittingAction = false,
  onOpenEmailChangeModal,
  onResendEmailChange,
  onCancelEmailChange,
}) => {
  return (
    <div className="space-y-5">
      {pendingEmailChange && (
        <div className="rounded-xl border border-warning/40 bg-warning/5 p-4 text-xs space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-warning-foreground font-semibold">
              <AlertTriangle className="h-4 w-4 text-warning shrink-0" />
              <span>Pending Email Change Verification</span>
            </div>
            {canUpdate && (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onResendEmailChange}
                  isLoading={isSubmittingAction}
                  disabled={isSubmittingAction}
                >
                  <RefreshCw className="h-3 w-3 mr-1" />
                  Resend Link
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onCancelEmailChange}
                  isLoading={isSubmittingAction}
                  disabled={isSubmittingAction}
                  className="text-destructive hover:bg-destructive/10"
                >
                  <X className="h-3 w-3 mr-1" />
                  Cancel Request
                </Button>
              </div>
            )}
          </div>
          <p className="text-muted-foreground">
            A verification link was sent to <strong className="text-foreground">{pendingEmailChange.new_email}</strong>.
            The user's active login identity will remain <strong className="text-foreground">{user.email}</strong> until confirmed.
            Link expires at {formatDate(pendingEmailChange.expires_at)}.
          </p>
          {pendingEmailChange.dev_verification_url && (
            <div className="p-2 bg-muted/40 rounded border border-border/60 text-[11px] font-mono break-all text-muted-foreground">
              <span className="text-primary font-sans font-semibold">Dev Verification Link: </span>
              <a
                href={pendingEmailChange.dev_verification_url}
                className="text-primary underline hover:text-primary/80"
                target="_blank"
                rel="noreferrer"
              >
                {pendingEmailChange.dev_verification_url}
              </a>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Personal & Employment Details */}
        <div className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-xs">
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
            <UserIcon className="h-4 w-4 text-primary" />
            Employee &amp; Personal Info
          </h3>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-muted/20 border border-border/60 p-3">
              <dt className="text-muted-foreground text-[11px] font-medium">Full Legal Name</dt>
              <dd className="font-semibold text-foreground mt-0.5">{user.full_name}</dd>
            </div>

            <div className="rounded-lg bg-muted/20 border border-border/60 p-3">
              <dt className="text-muted-foreground text-[11px] font-medium">Preferred Display Name</dt>
              <dd className="font-semibold text-foreground mt-0.5">
                {user.preferred_display_name || <span className="text-muted-foreground font-normal italic">None configured</span>}
              </dd>
            </div>

            <div className="rounded-lg bg-muted/20 border border-border/60 p-3">
              <dt className="text-muted-foreground text-[11px] font-medium">User Code</dt>
              <dd className="font-mono font-semibold text-foreground mt-0.5">{user.user_code}</dd>
            </div>

            <div className="rounded-lg bg-muted/20 border border-border/60 p-3">
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground text-[11px] font-medium">Email Address</dt>
                {canUpdate && (
                  <button
                    type="button"
                    onClick={onOpenEmailChangeModal}
                    className="text-[11px] text-primary hover:underline font-medium"
                  >
                    Change
                  </button>
                )}
              </div>
              <dd className="font-mono font-medium text-foreground mt-0.5 truncate">{user.email}</dd>
            </div>

            <div className="rounded-lg bg-muted/20 border border-border/60 p-3">
              <dt className="text-muted-foreground text-[11px] font-medium">Mobile Number</dt>
              <dd className="font-mono font-medium text-foreground mt-0.5">
                {user.mobile_number || 'Not provided'}
              </dd>
            </div>

            <div className="rounded-lg bg-muted/20 border border-border/60 p-3">
              <dt className="text-muted-foreground text-[11px] font-medium">Employee / Staff ID</dt>
              <dd className="font-mono font-medium text-foreground mt-0.5">
                {user.employee_id || 'Not assigned'}
              </dd>
            </div>

            <div className="rounded-lg bg-muted/20 border border-border/60 p-3 sm:col-span-2">
              <dt className="text-muted-foreground text-[11px] font-medium">Department</dt>
              <dd className="font-medium text-foreground mt-0.5">
                {departments.find((d) => d.id === user.department_id)?.name ||
                  (user.department_id ? 'Assigned' : 'Unassigned')}
              </dd>
            </div>

            <div className="rounded-lg bg-muted/20 border border-border/60 p-3 sm:col-span-2">
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground text-[11px] font-medium flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-primary" />
                  Applicable Operational Shift
                </dt>
                <div className="flex items-center gap-1.5">
                  {user.shift_resolution_status === 'DEPARTMENT_SHIFT' && (
                    <span className="text-[10px] font-semibold text-sky-600 dark:text-sky-400 bg-sky-500/10 border border-sky-500/20 rounded px-1.5 py-0.5">
                      Department Shift
                    </span>
                  )}
                  {user.shift_resolution_status === 'ORGANIZATION_DEFAULT' && (
                    <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded px-1.5 py-0.5">
                      Organization Default
                    </span>
                  )}
                  {user.shift && (
                    <span className="font-mono text-[10px] font-bold text-primary bg-primary/10 border border-primary/20 rounded px-1.5 py-0.5">
                      {user.shift.shift_code}
                    </span>
                  )}
                </div>
              </div>
              {user.shift ? (
                <dd className="mt-1 space-y-0.5">
                  <div className="font-semibold text-foreground text-xs">{user.shift.name}</div>
                  <div className="font-mono text-xs text-muted-foreground">
                    {user.shift.start_time.slice(0, 5)} – {user.shift.end_time.slice(0, 5)}
                    {user.shift.crosses_midnight && ' (+1 day)'}
                  </div>
                  <div className="text-[11px] text-muted-foreground/80">
                    {formatWorkingDays(user.shift.working_days)}
                  </div>
                </dd>
              ) : (
                <dd className="font-normal text-muted-foreground mt-1 text-xs">
                  {user.shift_resolution_status === 'AMBIGUOUS_DEPARTMENT' && (
                    'Multiple active shifts are configured for your department. Individual roster assignment is not available yet.'
                  )}
                  {user.shift_resolution_status === 'AMBIGUOUS_ORGANIZATION_DEFAULT' && (
                    'Multiple organization-wide shifts are configured. Individual roster assignment is not available yet.'
                  )}
                  {(user.shift_resolution_status === 'NO_SHIFT' || !user.shift_resolution_status) && (
                    'No active shift is configured for your department or organization.'
                  )}
                </dd>
              )}
            </div>
          </dl>
        </div>

        {/* Account Lifecycle & Security */}
        <div className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-xs">
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
            <Lock className="h-4 w-4 text-primary" />
            Security &amp; Lifecycle State
          </h3>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-muted/20 border border-border/60 p-3">
              <dt className="text-muted-foreground text-[11px] font-medium">Account Status</dt>
              <dd className="mt-0.5">
                <span
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    user.status === 'ACTIVE'
                      ? 'bg-success/10 text-success'
                      : user.status === 'SUSPENDED'
                      ? 'bg-warning/10 text-warning'
                      : 'bg-destructive/10 text-destructive'
                  }`}
                >
                  {user.status}
                </span>
              </dd>
            </div>

            <div className="rounded-lg bg-muted/20 border border-border/60 p-3">
              <dt className="text-muted-foreground text-[11px] font-medium">Email Verification</dt>
              <dd className="mt-0.5 flex items-center gap-1 font-medium text-foreground">
                {user.email_verified_at ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                    Verified
                  </>
                ) : (
                  <span className="text-muted-foreground">Pending</span>
                )}
              </dd>
            </div>

            <div className="rounded-lg bg-muted/20 border border-border/60 p-3">
              <dt className="text-muted-foreground text-[11px] font-medium">Created On</dt>
              <dd className="font-medium text-foreground mt-0.5">{formatDate(user.created_at)}</dd>
            </div>

            <div className="rounded-lg bg-muted/20 border border-border/60 p-3">
              <dt className="text-muted-foreground text-[11px] font-medium">Last Login</dt>
              <dd className="font-medium text-foreground mt-0.5">
                {user.last_login_at ? formatDate(user.last_login_at) : 'Never logged in'}
              </dd>
            </div>
          </dl>

          <div className="pt-2">
            <div className="rounded-lg border border-border bg-muted/10 p-3 text-xs text-muted-foreground flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-foreground">RBAC Authority Enforcement: </span>
                All capabilities and menu options accessible by this user are governed strictly by
                the permissions granted through active assigned roles.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};


import React from 'react';
import {
  Clock,
  Edit2,
  Lock,
  Mail,
  Phone,
  Shield,
  Sparkles,
  UserCheck,
  UserX,
} from 'lucide-react';

import { BackButton } from '@/components/navigation/BackButton';
import { Button } from '@/components/ui/Button';
import { formatDate } from '@/lib/utils';
import type { UserDetail } from '@/types/api';

export interface UserDetailsHeaderProps {
  user: UserDetail;
  isSelf: boolean;
  canUpdate: boolean;
  canDeactivate: boolean;
  onEditProfile: () => void;
  onChangeEmail: () => void;
  onSuspend: () => void;
  onReactivate: () => void;
}

export const UserDetailsHeader: React.FC<UserDetailsHeaderProps> = ({
  user,
  isSelf,
  canUpdate,
  canDeactivate,
  onEditProfile,
  onChangeEmail,
  onSuspend,
  onReactivate,
}) => {
  const userInitial = user.full_name?.charAt(0)?.toUpperCase() || 'U';

  return (
    <div className="space-y-4">
      {/* ── Top Navigation Bar ────────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-4 border-b border-border/80 pb-3">
        <BackButton
          to="/users"
          label="Back to Users Directory"
          data-testid="back-to-users-btn"
        />

        <div className="flex items-center gap-2">
          {canUpdate && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onEditProfile}
                leftIcon={<Edit2 className="h-3.5 w-3.5" />}
              >
                Edit Profile
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onChangeEmail}
                leftIcon={<Mail className="h-3.5 w-3.5" />}
              >
                Change Email
              </Button>
            </>
          )}

          {canDeactivate && user.status === 'ACTIVE' && (
            isSelf ? (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-muted/60 text-muted-foreground border border-border"
                title="You cannot suspend or deactivate your own administrator account."
              >
                <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                Self-Suspension Protected
              </span>
            ) : (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={onSuspend}
                leftIcon={<UserX className="h-3.5 w-3.5" />}
              >
                Suspend Account
              </Button>
            )
          )}

          {canDeactivate && user.status === 'SUSPENDED' && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onReactivate}
              leftIcon={<UserCheck className="h-3.5 w-3.5 text-success" />}
            >
              Reactivate Account
            </Button>
          )}
        </div>
      </div>

      {/* ── Identity Cockpit Banner ───────────────────────────────────────── */}
      <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-accent text-white font-extrabold text-xl shadow-md">
              {userInitial}
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-foreground">
                  {user.preferred_display_name || user.full_name}
                </h1>
                {user.preferred_display_name && (
                  <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                    <Sparkles className="h-3 w-3" />
                    Preferred
                  </span>
                )}
                <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-muted text-muted-foreground border border-border/80">
                  {user.user_code}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    user.status === 'ACTIVE'
                      ? 'bg-success/10 text-success border border-success/20'
                      : user.status === 'SUSPENDED'
                      ? 'bg-warning/10 text-warning border border-warning/20'
                      : 'bg-destructive/10 text-destructive border border-destructive/20'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      user.status === 'ACTIVE'
                        ? 'bg-success'
                        : user.status === 'SUSPENDED'
                        ? 'bg-warning'
                        : 'bg-destructive'
                    }`}
                  />
                  {user.status}
                </span>
              </div>

              {user.preferred_display_name && (
                <p className="text-xs text-muted-foreground mt-0.5">
                  Full Legal Name: <span className="font-medium text-foreground">{user.full_name}</span>
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground mt-1">
                <span className="flex items-center gap-1 font-mono">
                  <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                  {user.email}
                </span>
                {user.mobile_number && (
                  <span className="flex items-center gap-1 font-mono">
                    <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                    {user.mobile_number}
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                  Joined {formatDate(user.created_at)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 self-stretch sm:self-center">
            {user.roles.map((r) => (
              <span
                key={r.id}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold border ${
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
      </div>
    </div>
  );
};


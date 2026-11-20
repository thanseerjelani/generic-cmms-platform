import React from 'react';
import { MapPin, ShieldCheck, User as UserIcon, Users } from 'lucide-react';

export type UserDetailsTabKey = 'overview' | 'permissions' | 'teams' | 'location_scope';

export interface UserDetailsTabsProps {
  activeTab: UserDetailsTabKey;
  onTabChange: (tab: UserDetailsTabKey) => void;
  effectivePermissionCount?: number;
  teamCount: number;
  canManageScopes?: boolean;
}

export const UserDetailsTabs: React.FC<UserDetailsTabsProps> = ({
  activeTab,
  onTabChange,
  effectivePermissionCount,
  teamCount,
  canManageScopes = false,
}) => {
  return (
    <div className="flex items-center gap-2 border-b border-border">
      <button
        type="button"
        onClick={() => onTabChange('overview')}
        data-testid="tab-overview"
        className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors ${
          activeTab === 'overview'
            ? 'border-primary text-primary'
            : 'border-transparent text-muted-foreground hover:text-foreground'
        }`}
      >
        <UserIcon className="h-4 w-4" />
        Account Overview
      </button>

      <button
        type="button"
        onClick={() => onTabChange('permissions')}
        data-testid="tab-permissions"
        className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors ${
          activeTab === 'permissions'
            ? 'border-primary text-primary'
            : 'border-transparent text-muted-foreground hover:text-foreground'
        }`}
      >
        <ShieldCheck className="h-4 w-4" />
        Roles &amp; Effective Permissions
        {typeof effectivePermissionCount === 'number' && (
          <span className="rounded-full bg-primary/10 text-primary px-2 py-0.5 text-[10px] font-mono">
            {effectivePermissionCount}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => onTabChange('teams')}
        data-testid="tab-teams"
        className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors ${
          activeTab === 'teams'
            ? 'border-primary text-primary'
            : 'border-transparent text-muted-foreground hover:text-foreground'
        }`}
      >
        <Users className="h-4 w-4" />
        Team Memberships ({teamCount})
      </button>

      {canManageScopes && (
        <button
          type="button"
          onClick={() => onTabChange('location_scope')}
          data-testid="tab-location-scope"
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors ${
            activeTab === 'location_scope'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <MapPin className="h-4 w-4" />
          Location Scope
        </button>
      )}
    </div>
  );
};


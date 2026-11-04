import React from 'react';
import { Crown, Plus, Trash2, Users } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import type { Team, UserDetail } from '@/types/api';

export interface UserTeamsTabProps {
  user: UserDetail;
  userTeams: Team[];
  isLoadingTeams: boolean;
  canManageMembers: boolean;
  onOpenAddTeam: () => void;
  onOpenRemoveTeam: (team: Team) => void;
}

export const UserTeamsTab: React.FC<UserTeamsTabProps> = ({
  user,
  userTeams,
  isLoadingTeams,
  canManageMembers,
  onOpenAddTeam,
  onOpenRemoveTeam,
}) => {
  return (
    <div className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60 pb-3">
        <div>
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" />
            Operational Teams ({userTeams.length})
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Maintenance teams, shift groups, and plant divisions this user belongs to.
          </p>
        </div>

        {canManageMembers && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={onOpenAddTeam}
            leftIcon={<Plus className="h-3.5 w-3.5" />}
          >
            Add to Team
          </Button>
        )}
      </div>

      {isLoadingTeams ? (
        <div className="p-8 text-center text-xs text-muted-foreground animate-pulse">
          Loading team memberships...
        </div>
      ) : userTeams.length === 0 ? (
        <div className="rounded-lg border border-border p-8 text-center text-xs text-muted-foreground">
          This user is not currently assigned to any operational teams.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {userTeams.map((team) => {
            const isLead = team.team_lead_user_id === user.id;
            return (
              <div
                key={team.id}
                className="rounded-xl border border-border bg-background p-4 flex flex-col justify-between shadow-xs hover:border-primary/40 transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-mono text-[10px] font-bold text-primary bg-primary/10 px-1.5 py-0.5 rounded">
                      {team.team_code}
                    </span>
                    {isLead && (
                      <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                        <Crown className="h-3 w-3" />
                        Team Lead
                      </span>
                    )}
                  </div>

                  <h4 className="text-sm font-bold text-foreground">{team.name}</h4>
                  <p className="text-[11px] text-muted-foreground mt-1 line-clamp-2">
                    {team.description || 'Operational maintenance team'}
                  </p>

                  <div className="mt-3 text-[11px] text-muted-foreground flex items-center gap-1">
                    <Users className="h-3 w-3 text-muted-foreground" />
                    <span>{team.member_count} total members</span>
                  </div>
                </div>

                {canManageMembers && (
                  <div className="pt-3 mt-3 border-t border-border flex justify-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onOpenRemoveTeam(team)}
                      className="text-destructive hover:bg-destructive/10 text-xs h-7 px-2"
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" />
                      Remove
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};


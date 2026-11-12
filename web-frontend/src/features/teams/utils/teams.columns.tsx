import { Crown, Edit2, Trash2, Users } from 'lucide-react';
import type { TableColumn } from '@/components/ui/Table';
import type { Team, TeamMember } from '@/types/api';

export interface TeamTableActions {
  canUpdate: boolean;
  onOpenRoster: (team: Team) => void;
  onEditTeam: (team: Team) => void;
}

export interface TeamMemberTableActions {
  canManageMembers: boolean;
  onSetLead: (userId: string | null) => void | Promise<unknown>;
  onRemoveMember: (userId: string) => void | Promise<unknown>;
}

/**
 * Column descriptors for the Teams data table.
 */
export function getTeamTableColumns(actions: TeamTableActions): TableColumn<Team>[] {
  return [
    {
      key: 'team_code',
      title: 'Team Code',
      sortable: true,
      className: 'font-mono font-semibold text-foreground',
    },
    {
      key: 'name',
      title: 'Name',
      sortable: true,
      className: 'font-medium text-foreground',
      render: (team) => (
        <div>
          <div>{team.name}</div>
          {team.description && (
            <div className="text-[11px] text-muted-foreground truncate max-w-xs">
              {team.description}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'team_lead_name',
      title: 'Team Lead',
      render: (team) =>
        team.team_lead_name ? (
          <span className="inline-flex items-center gap-1 font-medium text-foreground">
            <Crown className="h-3 w-3 text-warning" />
            {team.team_lead_name}
          </span>
        ) : (
          <span className="text-muted-foreground italic">No Lead Assigned</span>
        ),
    },
    {
      key: 'member_count',
      title: 'Roster Count',
      sortable: true,
      className: 'font-mono',
      render: (team) => (
        <span className="rounded bg-muted px-2 py-0.5 text-[10px] font-bold text-foreground">
          {team.member_count} {team.member_count === 1 ? 'member' : 'members'}
        </span>
      ),
    },
    {
      key: 'status',
      title: 'Status',
      render: (team) => (
        <span
          className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
            team.status === 'ACTIVE'
              ? 'bg-success/10 text-success'
              : 'bg-muted text-muted-foreground'
          }`}
        >
          {team.status}
        </span>
      ),
    },
    {
      key: 'actions',
      title: 'Actions',
      align: 'right',
      render: (team) => (
        <div className="space-x-2">
          <button
            type="button"
            onClick={() => actions.onOpenRoster(team)}
            className="inline-flex items-center gap-1 rounded bg-muted px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted/80"
          >
            <Users className="h-3 w-3" />
            Roster
          </button>
          {actions.canUpdate && (
            <button
              type="button"
              onClick={() => actions.onEditTeam(team)}
              aria-label="Edit team details"
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Edit2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];
}

/**
 * Column descriptors for the Team Members roster data table.
 */
export function getTeamMemberTableColumns(actions: TeamMemberTableActions): TableColumn<TeamMember>[] {
  const columns: TableColumn<TeamMember>[] = [
    {
      key: 'full_name',
      title: 'User',
      sortable: true,
      className: 'font-medium text-foreground',
      render: (member) => (
        <div className="inline-flex items-center">
          <span>{member.full_name}</span>
          {member.is_lead && (
            <span className="ml-2 inline-flex items-center gap-1 rounded bg-warning/10 px-1.5 py-0.5 font-mono text-[9px] font-bold text-warning uppercase">
              <Crown className="h-2.5 w-2.5" /> LEAD
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'email',
      title: 'Email',
      sortable: true,
      className: 'text-muted-foreground font-mono',
    },
    {
      key: 'membership_role',
      title: 'Role in Team',
      className: 'font-mono text-[10px] uppercase font-bold text-muted-foreground',
    },
  ];

  if (actions.canManageMembers) {
    columns.push({
      key: 'actions',
      title: 'Actions',
      align: 'right',
      render: (member) => (
        <div className="space-x-2">
          {!member.is_lead ? (
            <button
              type="button"
              onClick={() => void actions.onSetLead(member.user_id)}
              title="Promote to Team Lead"
              className="rounded px-2 py-1 text-[10px] font-semibold text-primary hover:bg-primary/10"
            >
              Set Lead
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void actions.onSetLead(null)}
              title="Clear Team Lead"
              className="rounded px-2 py-1 text-[10px] font-semibold text-muted-foreground hover:bg-muted"
            >
              Clear Lead
            </button>
          )}
          <button
            type="button"
            onClick={() => void actions.onRemoveMember(member.user_id)}
            aria-label="Remove member"
            className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ),
    });
  }

  return columns;
}


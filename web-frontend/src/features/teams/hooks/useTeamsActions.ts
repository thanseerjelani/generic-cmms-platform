import { useCallback, useState } from 'react';

import { teamsApi } from '@/lib/api/teams.api';
import type { Team, TeamMember } from '@/types/api';
import type { TeamCreatePayload } from '../schemas/team.schema';

export interface UseTeamsActionsParams {
  loadData: () => Promise<void>;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
  canManageMembers: boolean;
}

export interface UseTeamsActionsReturn {
  teamModalOpen: boolean;
  setTeamModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  editingTeam: Team | null;
  setEditingTeam: React.Dispatch<React.SetStateAction<Team | null>>;
  isSubmittingTeam: boolean;
  selectedTeam: (Team & { members: TeamMember[] }) | null;
  setSelectedTeam: React.Dispatch<React.SetStateAction<(Team & { members: TeamMember[] }) | null>>;
  membersDrawerOpen: boolean;
  setMembersDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isAddingMember: boolean;
  openCreateTeamModal: () => void;
  openEditTeamModal: (team: Team) => void;
  closeTeamModal: () => void;
  openMembersDrawer: (team: Team) => Promise<void>;
  closeMembersDrawer: () => void;
  handleSaveTeam: (data: TeamCreatePayload) => Promise<boolean>;
  handleAddMember: (userId: string, role: 'LEAD' | 'SUPERVISOR' | 'MEMBER') => Promise<boolean>;
  handleRemoveMember: (userId: string) => Promise<boolean>;
  handleSetLead: (userId: string | null) => Promise<boolean>;
}

interface ApiErrorResponse {
  response?: {
    data?: {
      message?: string;
    };
  };
}

function extractErrorMessage(err: unknown, fallback: string): string {
  const errorObj = err as ApiErrorResponse;
  return errorObj?.response?.data?.message || fallback;
}

export function useTeamsActions({
  loadData,
  setError,
  canManageMembers,
}: UseTeamsActionsParams): UseTeamsActionsReturn {
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<Team | null>(null);
  const [isSubmittingTeam, setIsSubmittingTeam] = useState(false);

  // Members Drawer / Modal
  const [selectedTeam, setSelectedTeam] = useState<(Team & { members: TeamMember[] }) | null>(null);
  const [membersDrawerOpen, setMembersDrawerOpen] = useState(false);
  const [isAddingMember, setIsAddingMember] = useState(false);

  const openCreateTeamModal = useCallback(() => {
    setEditingTeam(null);
    setTeamModalOpen(true);
  }, []);

  const openEditTeamModal = useCallback((team: Team) => {
    setEditingTeam(team);
    setTeamModalOpen(true);
  }, []);

  const closeTeamModal = useCallback(() => {
    setTeamModalOpen(false);
    setEditingTeam(null);
  }, []);

  const openMembersDrawer = useCallback(
    async (team: Team) => {
      setError(null);
      try {
        const full = await teamsApi.getTeam(team.id);
        setSelectedTeam(full);
        setMembersDrawerOpen(true);
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to load team roster.'));
      }
    },
    [setError]
  );

  const closeMembersDrawer = useCallback(() => {
    setMembersDrawerOpen(false);
    setSelectedTeam(null);
  }, []);

  const handleSaveTeam = useCallback(
    async (data: TeamCreatePayload): Promise<boolean> => {
      setIsSubmittingTeam(true);
      setError(null);

      try {
        if (editingTeam) {
          await teamsApi.updateTeam(editingTeam.id, {
            name: data.name,
            description: data.description || null,
            department_id: data.department_id || null,
          });
        } else {
          await teamsApi.createTeam({
            team_code: data.team_code.toUpperCase(),
            name: data.name,
            description: data.description || null,
            department_id: data.department_id || null,
            status: data.status,
            member_user_ids:
              canManageMembers && data.member_user_ids && data.member_user_ids.length > 0
                ? data.member_user_ids
                : undefined,
            lead_user_id: canManageMembers && data.lead_user_id ? data.lead_user_id : null,
          });
        }
        setTeamModalOpen(false);
        setEditingTeam(null);
        await loadData();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Team operation failed.'));
        return false;
      } finally {
        setIsSubmittingTeam(false);
      }
    },
    [editingTeam, canManageMembers, loadData, setError]
  );

  const handleAddMember = useCallback(
    async (userId: string, role: 'LEAD' | 'SUPERVISOR' | 'MEMBER'): Promise<boolean> => {
      if (!selectedTeam || !userId) return false;
      setIsAddingMember(true);
      setError(null);
      try {
        await teamsApi.addMember(selectedTeam.id, {
          user_id: userId,
          membership_role: role,
        });
        const updated = await teamsApi.getTeam(selectedTeam.id);
        setSelectedTeam(updated);
        await loadData();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to add member.'));
        return false;
      } finally {
        setIsAddingMember(false);
      }
    },
    [selectedTeam, loadData, setError]
  );

  const handleRemoveMember = useCallback(
    async (userId: string): Promise<boolean> => {
      if (!selectedTeam || !window.confirm('Remove this member from the team?')) return false;
      setError(null);
      try {
        await teamsApi.removeMember(selectedTeam.id, userId);
        const updated = await teamsApi.getTeam(selectedTeam.id);
        setSelectedTeam(updated);
        await loadData();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to remove team member.'));
        return false;
      }
    },
    [selectedTeam, loadData, setError]
  );

  const handleSetLead = useCallback(
    async (userId: string | null): Promise<boolean> => {
      if (!selectedTeam) return false;
      setError(null);
      try {
        await teamsApi.setTeamLead(selectedTeam.id, userId);
        const updated = await teamsApi.getTeam(selectedTeam.id);
        setSelectedTeam(updated);
        await loadData();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to update team lead.'));
        return false;
      }
    },
    [selectedTeam, loadData, setError]
  );

  return {
    teamModalOpen,
    setTeamModalOpen,
    editingTeam,
    setEditingTeam,
    isSubmittingTeam,
    selectedTeam,
    setSelectedTeam,
    membersDrawerOpen,
    setMembersDrawerOpen,
    isAddingMember,
    openCreateTeamModal,
    openEditTeamModal,
    closeTeamModal,
    openMembersDrawer,
    closeMembersDrawer,
    handleSaveTeam,
    handleAddMember,
    handleRemoveMember,
    handleSetLead,
  };
}


import apiClient from '@/lib/axios/client';
import type { Team, TeamExternalMember, TeamMember, TeamType } from '@/types/api';

export type TeamDetailResponse = Team & {
  members: TeamMember[];
  external_members?: TeamExternalMember[];
};

export const teamsApi = {
  listTeams: async (params?: {
    status?: string;
    user_id?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }): Promise<Team[]> => {
    const res = await apiClient.get<Team[]>('/teams', { params });
    return res.data;
  },

  getUserTeams: async (userId: string): Promise<Team[]> => {
    const res = await apiClient.get<Team[]>(`/users/${userId}/teams`);
    return res.data;
  },

  getTeam: async (teamId: string): Promise<TeamDetailResponse> => {
    const res = await apiClient.get<TeamDetailResponse>(`/teams/${teamId}`);
    return res.data;
  },

  createTeam: async (payload: {
    name: string;
    team_code: string;
    description?: string | null;
    team_type?: TeamType;
    status?: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
    member_user_ids?: string[];
    lead_user_id?: string | null;
    external_members?: Array<{
      full_name: string;
      role_label?: 'LEAD' | 'SUPERVISOR' | 'MEMBER';
    }>;
  }): Promise<TeamDetailResponse> => {
    const res = await apiClient.post<TeamDetailResponse>('/teams', payload);
    return res.data;
  },

  updateTeam: async (
    teamId: string,
    payload: {
      name?: string;
      description?: string | null;
    }
  ): Promise<Team> => {
    const res = await apiClient.patch<Team>(`/teams/${teamId}`, payload);
    return res.data;
  },

  updateStatus: async (
    teamId: string,
    status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED'
  ): Promise<Team> => {
    const res = await apiClient.patch<Team>(`/teams/${teamId}/status`, { status });
    return res.data;
  },

  setTeamLead: async (teamId: string, userId: string | null): Promise<Team> => {
    const res = await apiClient.put<Team>(`/teams/${teamId}/lead`, { user_id: userId });
    return res.data;
  },

  addMember: async (
    teamId: string,
    payload: {
      user_id?: string;
      full_name?: string;
      membership_role?: 'LEAD' | 'SUPERVISOR' | 'MEMBER';
    }
  ): Promise<TeamDetailResponse | TeamMember> => {
    const res = await apiClient.post<TeamDetailResponse | TeamMember>(
      `/teams/${teamId}/members`,
      payload
    );
    return res.data;
  },

  removeMember: async (teamId: string, userId: string): Promise<{ message: string }> => {
    const res = await apiClient.delete<{ message: string }>(`/teams/${teamId}/members/${userId}`);
    return res.data;
  },

  updateExternalMember: async (
    teamId: string,
    memberId: string,
    payload: {
      full_name?: string;
      membership_role?: 'LEAD' | 'SUPERVISOR' | 'MEMBER';
    }
  ): Promise<TeamDetailResponse> => {
    const res = await apiClient.patch<TeamDetailResponse>(
      `/teams/${teamId}/members/${memberId}`,
      payload
    );
    return res.data;
  },
};

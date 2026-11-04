import apiClient from '@/lib/axios/client';
import type { Team, TeamMember } from '@/types/api';

export const teamsApi = {
  listTeams: async (params?: {
    department_id?: string;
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

  getTeam: async (teamId: string): Promise<Team & { members: TeamMember[] }> => {
    const res = await apiClient.get<Team & { members: TeamMember[] }>(`/teams/${teamId}`);
    return res.data;
  },

  createTeam: async (payload: {
    name: string;
    team_code: string;
    description?: string | null;
    department_id?: string | null;
    status?: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
    member_user_ids?: string[];
    lead_user_id?: string | null;
  }): Promise<Team & { members?: TeamMember[] }> => {
    const res = await apiClient.post<Team & { members?: TeamMember[] }>('/teams', payload);
    return res.data;
  },

  updateTeam: async (
    teamId: string,
    payload: {
      name?: string;
      description?: string | null;
      department_id?: string | null;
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
    payload: { user_id: string; membership_role?: 'LEAD' | 'SUPERVISOR' | 'MEMBER' }
  ): Promise<TeamMember> => {
    const res = await apiClient.post<TeamMember>(`/teams/${teamId}/members`, payload);
    return res.data;
  },

  removeMember: async (teamId: string, userId: string): Promise<{ message: string }> => {
    const res = await apiClient.delete<{ message: string }>(`/teams/${teamId}/members/${userId}`);
    return res.data;
  },
};

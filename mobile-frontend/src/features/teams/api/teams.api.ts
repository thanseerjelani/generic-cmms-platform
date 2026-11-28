import { apiClient } from '../../../lib/api/client';
import type { Team, TeamDetail } from '../types/team.types';

export const teamsApi = {
  /**
   * List operational teams for the caller's organization.
   * Can be filtered by user_id to find the technician's assigned team.
   */
  listTeams: async (params?: {
    department_id?: string;
    status?: string;
    user_id?: string;
    search?: string;
  }): Promise<Team[]> => {
    const res = await apiClient.get<Team[]>('/teams', { params });
    return res.data;
  },

  /**
   * Fetch a single team with its full member roster.
   */
  getTeamDetail: async (teamId: string): Promise<TeamDetail> => {
    const res = await apiClient.get<TeamDetail>(`/teams/${teamId}`);
    return res.data;
  },
};

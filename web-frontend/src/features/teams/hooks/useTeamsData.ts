import { useCallback, useEffect, useRef, useState } from 'react';

import { departmentsApi } from '@/lib/api/departments.api';
import { teamsApi } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';
import type { Department, Team, UserListItem } from '@/types/api';

export interface UseTeamsDataReturn {
  teams: Team[];
  departments: Department[];
  allUsers: UserListItem[];
  isLoading: boolean;
  error: string | null;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
  loadData: () => Promise<void>;
}

export function useTeamsData(): UseTeamsDataReturn {
  const [teams, setTeams] = useState<Team[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [allUsers, setAllUsers] = useState<UserListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Request sequence generation counter to discard stale out-of-order network responses
  const reqSeqRef = useRef(0);

  const loadData = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setIsLoading(true);
    try {
      const [teamsData, deptsData, usersData] = await Promise.all([
        teamsApi.listTeams(),
        departmentsApi.listDepartments().catch(() => []),
        usersApi.listUsers({ limit: 100 }).catch(() => ({ items: [] })),
      ]);
      if (seq === reqSeqRef.current) {
        setTeams(teamsData);
        setDepartments(deptsData);
        setAllUsers(usersData.items || []);
      }
    } catch {
      if (seq === reqSeqRef.current) {
        setError('Unable to load operational teams.');
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadData();
    return () => {
      reqSeqRef.current += 1;
    };
  }, [loadData]);

  return {
    teams,
    departments,
    allUsers,
    isLoading,
    error,
    setError,
    loadData,
  };
}


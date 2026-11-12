import { useCallback, useState } from 'react';

import { teamsApi } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';
import type { UserEditFormData } from '@/lib/validation';
import type { Team, UserDetail } from '@/types/api';

export interface UseUsersActionsParams {
  canReadTeams: boolean;
  loadUsers: () => Promise<void>;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
}

export interface UseUsersActionsReturn {
  selectedUser: UserDetail | null;
  setSelectedUser: React.Dispatch<React.SetStateAction<UserDetail | null>>;
  userModalOpen: boolean;
  setUserModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  userTeams: Team[];
  allOrgTeams: Team[];
  isLoadingTeams: boolean;
  isUpdatingStatus: boolean;
  isAssigningRole: boolean;
  isAssigningTeam: boolean;
  openUserDetails: (userId: string) => Promise<void>;
  handleUpdateProfile: (data: UserEditFormData) => Promise<boolean>;
  handleStatusChange: (newStatus: 'ACTIVE' | 'SUSPENDED' | 'DISABLED') => Promise<boolean>;
  handleAssignRole: (roleCode: string) => Promise<boolean>;
  handleRevokeRole: (roleCode: string) => Promise<boolean>;
  handleAddUserToTeam: (teamId: string) => Promise<boolean>;
  handleRemoveUserFromTeam: (teamId: string) => Promise<boolean>;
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

export function useUsersActions({
  canReadTeams,
  loadUsers,
  setError,
}: UseUsersActionsParams): UseUsersActionsReturn {
  const [selectedUser, setSelectedUser] = useState<UserDetail | null>(null);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [userTeams, setUserTeams] = useState<Team[]>([]);
  const [allOrgTeams, setAllOrgTeams] = useState<Team[]>([]);
  const [isLoadingTeams, setIsLoadingTeams] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isAssigningRole, setIsAssigningRole] = useState(false);
  const [isAssigningTeam, setIsAssigningTeam] = useState(false);

  const openUserDetails = useCallback(
    async (userId: string) => {
      setError(null);
      try {
        const detail = await usersApi.getUser(userId);
        setSelectedUser(detail);
        setUserModalOpen(true);

        if (canReadTeams) {
          setIsLoadingTeams(true);
          try {
            const [uTeams, oTeams] = await Promise.all([
              teamsApi.getUserTeams(userId).catch(() => []),
              teamsApi.listTeams().catch(() => []),
            ]);
            setUserTeams(uTeams);
            setAllOrgTeams(oTeams);
          } catch {
            setUserTeams([]);
          } finally {
            setIsLoadingTeams(false);
          }
        }
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to load user profile details.'));
      }
    },
    [canReadTeams, setError]
  );

  const handleUpdateProfile = useCallback(
    async (data: UserEditFormData): Promise<boolean> => {
      if (!selectedUser) return false;
      setError(null);
      try {
        const updated = await usersApi.updateUser(selectedUser.id, {
          full_name: data.full_name,
          mobile_number: data.mobile_number || null,
          employee_id: data.employee_id || null,
        });
        setSelectedUser(updated);
        await loadUsers();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to update profile.'));
        return false;
      }
    },
    [selectedUser, loadUsers, setError]
  );

  const handleStatusChange = useCallback(
    async (newStatus: 'ACTIVE' | 'SUSPENDED' | 'DISABLED'): Promise<boolean> => {
      if (!selectedUser) return false;
      setIsUpdatingStatus(true);
      setError(null);
      try {
        await usersApi.updateStatus(selectedUser.id, newStatus);
        const updated = await usersApi.getUser(selectedUser.id);
        setSelectedUser(updated);
        await loadUsers();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to update user status.'));
        return false;
      } finally {
        setIsUpdatingStatus(false);
      }
    },
    [selectedUser, loadUsers, setError]
  );

  const handleAssignRole = useCallback(
    async (roleCode: string): Promise<boolean> => {
      if (!selectedUser || !roleCode) return false;
      setIsAssigningRole(true);
      setError(null);
      try {
        await usersApi.assignRole(selectedUser.id, roleCode);
        const updated = await usersApi.getUser(selectedUser.id);
        setSelectedUser(updated);
        await loadUsers();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to assign role.'));
        return false;
      } finally {
        setIsAssigningRole(false);
      }
    },
    [selectedUser, loadUsers, setError]
  );

  const handleRevokeRole = useCallback(
    async (roleCode: string): Promise<boolean> => {
      if (!selectedUser) return false;
      setError(null);
      try {
        await usersApi.revokeRole(selectedUser.id, roleCode);
        const updated = await usersApi.getUser(selectedUser.id);
        setSelectedUser(updated);
        await loadUsers();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to revoke role.'));
        return false;
      }
    },
    [selectedUser, loadUsers, setError]
  );

  const handleAddUserToTeam = useCallback(
    async (teamId: string): Promise<boolean> => {
      if (!selectedUser || !teamId) return false;
      setIsAssigningTeam(true);
      setError(null);
      try {
        await teamsApi.addMember(teamId, {
          user_id: selectedUser.id,
          membership_role: 'MEMBER',
        });
        const updated = await teamsApi.getUserTeams(selectedUser.id);
        setUserTeams(updated);
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to assign team membership.'));
        return false;
      } finally {
        setIsAssigningTeam(false);
      }
    },
    [selectedUser, setError]
  );

  const handleRemoveUserFromTeam = useCallback(
    async (teamId: string): Promise<boolean> => {
      if (!selectedUser || !window.confirm('Remove user from this team?')) return false;
      setError(null);
      try {
        await teamsApi.removeMember(teamId, selectedUser.id);
        const updated = await teamsApi.getUserTeams(selectedUser.id);
        setUserTeams(updated);
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to remove team membership.'));
        return false;
      }
    },
    [selectedUser, setError]
  );

  return {
    selectedUser,
    setSelectedUser,
    userModalOpen,
    setUserModalOpen,
    userTeams,
    allOrgTeams,
    isLoadingTeams,
    isUpdatingStatus,
    isAssigningRole,
    isAssigningTeam,
    openUserDetails,
    handleUpdateProfile,
    handleStatusChange,
    handleAssignRole,
    handleRevokeRole,
    handleAddUserToTeam,
    handleRemoveUserFromTeam,
  };
}


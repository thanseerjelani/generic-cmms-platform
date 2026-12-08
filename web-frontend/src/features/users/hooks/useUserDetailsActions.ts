import { useCallback, useState } from 'react';

import { teamsApi } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';
import { toast } from '@/store/toast.store';
import type { EmailChangeFormData, UserEditFormData } from '@/lib/validation';
import type {
  EmailChangeVerification,
  Role,
  Team,
  UserDetail,
} from '@/types/api';

export type UserStatusTarget = 'SUSPENDED' | 'ACTIVE' | 'DISABLED';

export interface UseUserDetailsActionsParams {
  user: UserDetail | null;
  setUser: React.Dispatch<React.SetStateAction<UserDetail | null>>;
  setPendingEmailChange: React.Dispatch<React.SetStateAction<EmailChangeVerification | null>>;
  loadUserData: () => Promise<void>;
  loadPermissionsData: () => Promise<void>;
  loadTeamsData: () => Promise<void>;
  loadRoles: () => Promise<void>;
}

export interface ActionFeedback {
  type: 'success' | 'error';
  message: string;
}

export interface UseUserDetailsActionsReturn {
  isSubmittingAction: boolean;
  isSubmittingEmail: boolean;
  feedback: ActionFeedback | null;
  setFeedback: React.Dispatch<React.SetStateAction<ActionFeedback | null>>;
  clearFeedback: () => void;
  updateProfile: (formData: UserEditFormData) => Promise<boolean>;
  initiateEmailChange: (data: EmailChangeFormData) => Promise<boolean>;
  resendEmailChange: () => Promise<boolean>;
  cancelEmailChange: () => Promise<boolean>;
  updateStatus: (targetStatus: UserStatusTarget) => Promise<boolean>;
  assignRole: (roleCode: string) => Promise<boolean>;
  revokeRole: (role: Role) => Promise<boolean>;
  addUserToTeam: (teamId: string) => Promise<boolean>;
  removeUserFromTeam: (team: Team) => Promise<boolean>;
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

export function useUserDetailsActions({
  user,
  setUser,
  setPendingEmailChange,
  loadUserData,
  loadPermissionsData,
  loadTeamsData,
  loadRoles,
}: UseUserDetailsActionsParams): UseUserDetailsActionsReturn {
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);
  const [isSubmittingEmail, setIsSubmittingEmail] = useState(false);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);

  const clearFeedback = useCallback(() => {
    setFeedback(null);
  }, []);

  const updateProfile = useCallback(
    async (formData: UserEditFormData): Promise<boolean> => {
      if (!user) return false;
      setIsSubmittingAction(true);
      setFeedback(null);
      try {
        const updated = await usersApi.updateUser(user.id, {
          full_name: formData.full_name,
          preferred_display_name: formData.preferred_display_name || null,
          mobile_number: formData.mobile_number || null,
          employee_id: formData.employee_id || null,
        });
        setUser(updated);
        setFeedback({ type: 'success', message: 'User profile updated successfully.' });
        return true;
      } catch (err: unknown) {
        const msg = extractErrorMessage(err, 'Failed to update user profile.');
        setFeedback({
          type: 'error',
          message: msg,
        });
        toast.error(msg);
        return false;
      } finally {
        setIsSubmittingAction(false);
      }
    },
    [user, setUser]
  );

  const initiateEmailChange = useCallback(
    async (data: EmailChangeFormData): Promise<boolean> => {
      if (!user) return false;
      setIsSubmittingEmail(true);
      setFeedback(null);
      try {
        const res = await usersApi.initiateEmailChange(user.id, data.new_email);
        setPendingEmailChange(res);
        setFeedback({
          type: 'success',
          message: `Email change initiated. Verification email sent to ${res.new_email}.`,
        });
        return true;
      } catch (err: unknown) {
        const msg = extractErrorMessage(err, 'Failed to initiate email change.');
        setFeedback({
          type: 'error',
          message: msg,
        });
        toast.error(msg);
        return false;
      } finally {
        setIsSubmittingEmail(false);
      }
    },
    [user, setPendingEmailChange]
  );

  const resendEmailChange = useCallback(async (): Promise<boolean> => {
    if (!user) return false;
    setIsSubmittingAction(true);
    setFeedback(null);
    try {
      const res = await usersApi.resendEmailChange(user.id);
      setPendingEmailChange(res);
      setFeedback({
        type: 'success',
        message: `Verification link resent to ${res.new_email}.`,
      });
      return true;
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: extractErrorMessage(err, 'Failed to resend verification link.'),
      });
      return false;
    } finally {
      setIsSubmittingAction(false);
    }
  }, [user, setPendingEmailChange]);

  const cancelEmailChange = useCallback(async (): Promise<boolean> => {
    if (!user) return false;
    setIsSubmittingAction(true);
    setFeedback(null);
    try {
      await usersApi.cancelEmailChange(user.id);
      setPendingEmailChange(null);
      setFeedback({
        type: 'success',
        message: 'Pending email change request cancelled.',
      });
      return true;
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: extractErrorMessage(err, 'Failed to cancel email change request.'),
      });
      return false;
    } finally {
      setIsSubmittingAction(false);
    }
  }, [user, setPendingEmailChange]);

  const updateStatus = useCallback(
    async (targetStatus: UserStatusTarget): Promise<boolean> => {
      if (!user) return false;
      setIsSubmittingAction(true);
      setFeedback(null);
      try {
        const updated = await usersApi.updateStatus(user.id, targetStatus);
        setUser(updated);
        await Promise.all([loadUserData(), loadPermissionsData()]);
        setFeedback({
          type: 'success',
          message: `User account status transitioned to ${targetStatus}.`,
        });
        return true;
      } catch (err: unknown) {
        setFeedback({
          type: 'error',
          message: extractErrorMessage(err, 'Failed to update account status.'),
        });
        return false;
      } finally {
        setIsSubmittingAction(false);
      }
    },
    [user, setUser, loadUserData, loadPermissionsData]
  );

  const assignRole = useCallback(
    async (roleCode: string): Promise<boolean> => {
      if (!user) return false;
      setIsSubmittingAction(true);
      setFeedback(null);
      try {
        const updated = await usersApi.assignRole(user.id, roleCode);
        setUser(updated);
        await Promise.all([loadUserData(), loadPermissionsData(), loadRoles()]);
        setFeedback({
          type: 'success',
          message: 'Role assigned successfully. Effective permissions synchronized.',
        });
        return true;
      } catch (err: unknown) {
        setFeedback({
          type: 'error',
          message: extractErrorMessage(err, 'Failed to assign role.'),
        });
        return false;
      } finally {
        setIsSubmittingAction(false);
      }
    },
    [user, setUser, loadUserData, loadPermissionsData, loadRoles]
  );

  const revokeRole = useCallback(
    async (role: Role): Promise<boolean> => {
      if (!user) return false;
      setIsSubmittingAction(true);
      setFeedback(null);
      try {
        const updated = await usersApi.revokeRole(user.id, role.code);
        setUser(updated);
        await Promise.all([loadUserData(), loadPermissionsData(), loadRoles()]);
        setFeedback({
          type: 'success',
          message: `Role '${role.name}' revoked. Effective permissions updated.`,
        });
        return true;
      } catch (err: unknown) {
        setFeedback({
          type: 'error',
          message: extractErrorMessage(err, 'Failed to revoke role.'),
        });
        return false;
      } finally {
        setIsSubmittingAction(false);
      }
    },
    [user, setUser, loadUserData, loadPermissionsData, loadRoles]
  );

  const addUserToTeam = useCallback(
    async (teamId: string): Promise<boolean> => {
      if (!user) return false;
      setIsSubmittingAction(true);
      setFeedback(null);
      try {
        await teamsApi.addMember(teamId, {
          user_id: user.id,
          membership_role: 'MEMBER',
        });
        void loadTeamsData();
        setFeedback({ type: 'success', message: 'User added to team successfully.' });
        return true;
      } catch (err: unknown) {
        setFeedback({
          type: 'error',
          message: extractErrorMessage(err, 'Failed to add user to team.'),
        });
        return false;
      } finally {
        setIsSubmittingAction(false);
      }
    },
    [user, loadTeamsData]
  );

  const removeUserFromTeam = useCallback(
    async (team: Team): Promise<boolean> => {
      if (!user) return false;
      setIsSubmittingAction(true);
      setFeedback(null);
      try {
        await teamsApi.removeMember(team.id, user.id);
        void loadTeamsData();
        setFeedback({ type: 'success', message: 'User removed from team.' });
        return true;
      } catch (err: unknown) {
        setFeedback({
          type: 'error',
          message: extractErrorMessage(err, 'Failed to remove user from team.'),
        });
        return false;
      } finally {
        setIsSubmittingAction(false);
      }
    },
    [user, loadTeamsData]
  );

  return {
    isSubmittingAction,
    isSubmittingEmail,
    feedback,
    setFeedback,
    clearFeedback,
    updateProfile,
    initiateEmailChange,
    resendEmailChange,
    cancelEmailChange,
    updateStatus,
    assignRole,
    revokeRole,
    addUserToTeam,
    removeUserFromTeam,
  };
}


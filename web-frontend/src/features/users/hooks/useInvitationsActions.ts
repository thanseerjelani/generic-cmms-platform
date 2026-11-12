import { useCallback, useState } from 'react';

import { usersApi } from '@/lib/api/users.api';
import type { UserInviteFormData } from '@/lib/validation';
import type { InvitationOut } from '@/types/api';

export interface UseInvitationsActionsParams {
  loadData: () => Promise<void>;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
}

export interface UseInvitationsActionsReturn {
  inviteModalOpen: boolean;
  setInviteModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isSubmitting: boolean;
  createdInvitation: InvitationOut | null;
  setCreatedInvitation: React.Dispatch<React.SetStateAction<InvitationOut | null>>;
  copied: boolean;
  openInviteModal: () => void;
  closeInviteModal: () => void;
  handleInviteSubmit: (data: UserInviteFormData) => Promise<boolean>;
  handleResend: (id: string) => Promise<boolean>;
  handleRevoke: (id: string) => Promise<boolean>;
  copyActivationLink: (token: string) => void;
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

export function useInvitationsActions({
  loadData,
  setError,
}: UseInvitationsActionsParams): UseInvitationsActionsReturn {
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdInvitation, setCreatedInvitation] = useState<InvitationOut | null>(null);
  const [copied, setCopied] = useState(false);

  const openInviteModal = useCallback(() => {
    setInviteModalOpen(true);
  }, []);

  const closeInviteModal = useCallback(() => {
    setInviteModalOpen(false);
  }, []);

  const handleInviteSubmit = useCallback(
    async (data: UserInviteFormData): Promise<boolean> => {
      setIsSubmitting(true);
      setError(null);

      try {
        const result = await usersApi.createInvitation({
          full_name: data.full_name.trim(),
          email: data.email.trim(),
          role_codes: [data.role_code],
          department_id: data.department_id || null,
          mobile_number: data.mobile_number || null,
          employee_id: data.employee_id || null,
        });

        setInviteModalOpen(false);
        setCreatedInvitation(result);
        await loadData();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to dispatch invitation.'));
        return false;
      } finally {
        setIsSubmitting(false);
      }
    },
    [loadData, setError]
  );

  const handleResend = useCallback(
    async (id: string): Promise<boolean> => {
      setError(null);
      try {
        const res = await usersApi.resendInvitation(id);
        setCreatedInvitation(res);
        await loadData();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to resend invitation.'));
        return false;
      }
    },
    [loadData, setError]
  );

  const handleRevoke = useCallback(
    async (id: string): Promise<boolean> => {
      if (!window.confirm('Revoke this invitation? The token will become invalid.')) return false;
      setError(null);
      try {
        await usersApi.revokeInvitation(id);
        await loadData();
        return true;
      } catch (err: unknown) {
        setError(extractErrorMessage(err, 'Failed to revoke invitation.'));
        return false;
      }
    },
    [loadData, setError]
  );

  const copyActivationLink = useCallback((token: string) => {
    const link = `${window.location.origin}/invitations/accept?token=${encodeURIComponent(token)}`;
    void navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, []);

  return {
    inviteModalOpen,
    setInviteModalOpen,
    isSubmitting,
    createdInvitation,
    setCreatedInvitation,
    copied,
    openInviteModal,
    closeInviteModal,
    handleInviteSubmit,
    handleResend,
    handleRevoke,
    copyActivationLink,
  };
}


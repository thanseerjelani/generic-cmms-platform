import { useCallback, useEffect, useRef, useState } from 'react';

import { departmentsApi } from '@/lib/api/departments.api';
import { usersApi } from '@/lib/api/users.api';
import type { Department, InvitationOut, Role } from '@/types/api';

export interface UseInvitationsDataReturn {
  invitations: InvitationOut[];
  departments: Department[];
  roles: Role[];
  assignableRoles: Role[];
  statusFilter: string;
  setStatusFilter: React.Dispatch<React.SetStateAction<string>>;
  isLoading: boolean;
  error: string | null;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
  isRolesLoading: boolean;
  rolesError: string | null;
  loadRoles: () => Promise<void>;
  loadData: () => Promise<void>;
}

export function useInvitationsData(): UseInvitationsDataReturn {
  const [invitations, setInvitations] = useState<InvitationOut[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Role loading & error states
  const [isRolesLoading, setIsRolesLoading] = useState(false);
  const [rolesError, setRolesError] = useState<string | null>(null);

  // Sequence counters to prevent race conditions & out-of-order responses
  const reqSeqRef = useRef(0);
  const rolesSeqRef = useRef(0);

  const loadRoles = useCallback(async () => {
    const seq = ++rolesSeqRef.current;
    setIsRolesLoading(true);
    setRolesError(null);
    try {
      const rolesData = await usersApi.listRoles({ assignable_only: true });
      if (seq === rolesSeqRef.current) {
        setRoles(rolesData);
      }
    } catch (err: unknown) {
      if (seq === rolesSeqRef.current) {
        const errorObj = err as { response?: { data?: { message?: string } } };
        setRolesError(
          errorObj.response?.data?.message || 'Failed to load assignable roles. Please retry.'
        );
      }
    } finally {
      if (seq === rolesSeqRef.current) {
        setIsRolesLoading(false);
      }
    }
  }, []);

  const loadData = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setIsLoading(true);
    try {
      const [invsData, deptsData] = await Promise.all([
        usersApi.listInvitations(statusFilter || undefined),
        departmentsApi.listDepartments().catch(() => []),
      ]);
      if (seq === reqSeqRef.current) {
        setInvitations(invsData);
        setDepartments(deptsData);
      }
    } catch {
      if (seq === reqSeqRef.current) {
        setError('Unable to load employee invitations.');
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setIsLoading(false);
      }
    }
    await loadRoles();
  }, [statusFilter, loadRoles]);

  useEffect(() => {
    void loadData();
    return () => {
      reqSeqRef.current += 1;
    };
  }, [loadData]);

  // Only assignable roles returned by PolicyEngine
  const assignableRoles = roles.filter((r) => r.is_assignable !== false);

  return {
    invitations,
    departments,
    roles,
    assignableRoles,
    statusFilter,
    setStatusFilter,
    isLoading,
    error,
    setError,
    isRolesLoading,
    rolesError,
    loadRoles,
    loadData,
  };
}


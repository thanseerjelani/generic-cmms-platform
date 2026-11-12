import { useCallback, useEffect, useRef, useState } from 'react';

import { usersApi } from '@/lib/api/users.api';
import type { Role, UserListItem } from '@/types/api';

export interface UseUsersDataReturn {
  users: UserListItem[];
  total: number;
  roles: Role[];
  search: string;
  setSearch: React.Dispatch<React.SetStateAction<string>>;
  statusFilter: string;
  setStatusFilter: React.Dispatch<React.SetStateAction<string>>;
  roleFilter: string;
  setRoleFilter: React.Dispatch<React.SetStateAction<string>>;
  isLoading: boolean;
  isLoadingRoles: boolean;
  error: string | null;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
  rolesError: string | null;
  loadUsers: () => Promise<void>;
  loadRoles: () => Promise<void>;
}

export function useUsersData(): UseUsersDataReturn {
  const [users, setUsers] = useState<UserListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [roles, setRoles] = useState<Role[]>([]);
  const [isLoadingRoles, setIsLoadingRoles] = useState(false);
  const [rolesError, setRolesError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');

  // Request sequence generation counters to prevent stale responses
  const reqSeqRef = useRef(0);
  const rolesReqSeqRef = useRef(0);

  const loadUsers = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setIsLoading(true);
    try {
      const res = await usersApi.listUsers({
        search: search.trim() || undefined,
        status: statusFilter || undefined,
        role_code: roleFilter || undefined,
      });
      if (seq === reqSeqRef.current) {
        setUsers(res.items);
        setTotal(res.total);
      }
    } catch {
      if (seq === reqSeqRef.current) {
        setError('Unable to load user directory.');
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [search, statusFilter, roleFilter]);

  useEffect(() => {
    void loadUsers();
    return () => {
      reqSeqRef.current += 1;
    };
  }, [loadUsers]);

  const loadRoles = useCallback(async () => {
    const seq = ++rolesReqSeqRef.current;
    setIsLoadingRoles(true);
    setRolesError(null);
    try {
      const data = await usersApi.listRoles();
      if (seq === rolesReqSeqRef.current) {
        setRoles(data);
      }
    } catch {
      if (seq === rolesReqSeqRef.current) {
        setRoles([]);
        setRolesError('Failed to load system roles catalogue.');
      }
    } finally {
      if (seq === rolesReqSeqRef.current) {
        setIsLoadingRoles(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadRoles();
    return () => {
      rolesReqSeqRef.current += 1;
    };
  }, [loadRoles]);

  return {
    users,
    total,
    roles,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    roleFilter,
    setRoleFilter,
    isLoading,
    isLoadingRoles,
    error,
    setError,
    rolesError,
    loadUsers,
    loadRoles,
  };
}


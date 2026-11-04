import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { departmentsApi } from '@/lib/api/departments.api';
import { teamsApi } from '@/lib/api/teams.api';
import { usersApi } from '@/lib/api/users.api';
import { useUIStore } from '@/store/ui.store';
import type {
  Department,
  EmailChangeVerification,
  Role,
  Team,
  UserDetail,
  UserEffectivePermissions,
} from '@/types/api';

export interface UseUserDetailsDataParams {
  userIdentifier?: string;
  canReadTeams?: boolean;
  canManageMembers?: boolean;
  canAssignRoles?: boolean;
}

export interface UseUserDetailsDataReturn {
  user: UserDetail | null;
  setUser: React.Dispatch<React.SetStateAction<UserDetail | null>>;
  pendingEmailChange: EmailChangeVerification | null;
  setPendingEmailChange: React.Dispatch<React.SetStateAction<EmailChangeVerification | null>>;
  effectivePerms: UserEffectivePermissions | null;
  userTeams: Team[];
  allOrgTeams: Team[];
  allRoles: Role[];
  departments: Department[];
  assignableRoles: Role[];
  assignableTeams: Team[];
  isLoading: boolean;
  isLoadingPerms: boolean;
  isLoadingTeams: boolean;
  error: string | null;
  loadUserData: () => Promise<void>;
  loadPermissionsData: () => Promise<void>;
  loadTeamsData: () => Promise<void>;
  loadRoles: () => Promise<void>;
  loadDepartments: () => Promise<void>;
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

export function useUserDetailsData({
  userIdentifier,
  canReadTeams = false,
  canManageMembers = false,
  canAssignRoles = false,
}: UseUserDetailsDataParams): UseUserDetailsDataReturn {
  const { setBreadcrumbLabel } = useUIStore();

  const [user, setUser] = useState<UserDetail | null>(null);
  // Stable ref to detect route changes without making `user` an unstable dependency of loadUserData
  const userRef = useRef<UserDetail | null>(null);
  userRef.current = user;

  // Stable ref tracking the currently active userIdentifier across async boundaries
  const activeIdentifierRef = useRef(userIdentifier);
  activeIdentifierRef.current = userIdentifier;

  // Sequence identifiers to guarantee stale out-of-order network responses are discarded
  const userReqSeqRef = useRef(0);
  const permsReqSeqRef = useRef(0);
  const teamsReqSeqRef = useRef(0);

  const [effectivePerms, setEffectivePerms] = useState<UserEffectivePermissions | null>(null);
  const [userTeams, setUserTeams] = useState<Team[]>([]);
  const [allOrgTeams, setAllOrgTeams] = useState<Team[]>([]);
  const [allRoles, setAllRoles] = useState<Role[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [pendingEmailChange, setPendingEmailChange] = useState<EmailChangeVerification | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingPerms, setIsLoadingPerms] = useState(false);
  const [isLoadingTeams, setIsLoadingTeams] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadUserData = useCallback(async () => {
    if (!userIdentifier) return;
    const reqSeq = ++userReqSeqRef.current;
    const targetIdentifier = userIdentifier;

    if (
      !userRef.current ||
      (userRef.current.user_code !== targetIdentifier && userRef.current.id !== targetIdentifier)
    ) {
      setIsLoading(true);
    }
    setError(null);
    try {
      const [detail, pending] = await Promise.all([
        usersApi.getUser(targetIdentifier),
        usersApi.getPendingEmailChange(targetIdentifier).catch(() => null),
      ]);
      // Discard stale response if a newer request began or route navigated away
      if (reqSeq !== userReqSeqRef.current || activeIdentifierRef.current !== targetIdentifier) {
        return;
      }
      setUser(detail);
      setPendingEmailChange(pending);
      setBreadcrumbLabel(targetIdentifier, detail.full_name);
    } catch (err: unknown) {
      if (reqSeq !== userReqSeqRef.current || activeIdentifierRef.current !== targetIdentifier) {
        return;
      }
      setError(extractErrorMessage(err, 'Failed to load user profile.'));
    } finally {
      if (reqSeq === userReqSeqRef.current && activeIdentifierRef.current === targetIdentifier) {
        setIsLoading(false);
      }
    }
  }, [userIdentifier, setBreadcrumbLabel]);

  const loadPermissionsData = useCallback(async () => {
    if (!userIdentifier) return;
    const reqSeq = ++permsReqSeqRef.current;
    const targetIdentifier = userIdentifier;
    setIsLoadingPerms(true);
    try {
      const perms = await usersApi.getUserEffectivePermissions(targetIdentifier);
      if (reqSeq !== permsReqSeqRef.current || activeIdentifierRef.current !== targetIdentifier) {
        return;
      }
      setEffectivePerms(perms);
    } catch {
      if (reqSeq !== permsReqSeqRef.current || activeIdentifierRef.current !== targetIdentifier) {
        return;
      }
      // Non-fatal, fallback to null
      setEffectivePerms(null);
    } finally {
      if (reqSeq === permsReqSeqRef.current && activeIdentifierRef.current === targetIdentifier) {
        setIsLoadingPerms(false);
      }
    }
  }, [userIdentifier]);

  const loadTeamsData = useCallback(async () => {
    if (!userIdentifier || !canReadTeams) return;
    const reqSeq = ++teamsReqSeqRef.current;
    const targetIdentifier = userIdentifier;
    setIsLoadingTeams(true);
    try {
      const [uTeams, oTeams] = await Promise.all([
        usersApi.getUserTeams(targetIdentifier).catch(() => []),
        canManageMembers ? teamsApi.listTeams().catch(() => []) : Promise.resolve([]),
      ]);
      if (reqSeq !== teamsReqSeqRef.current || activeIdentifierRef.current !== targetIdentifier) {
        return;
      }
      setUserTeams(uTeams);
      setAllOrgTeams(oTeams);
    } catch {
      if (reqSeq !== teamsReqSeqRef.current || activeIdentifierRef.current !== targetIdentifier) {
        return;
      }
      setUserTeams([]);
    } finally {
      if (reqSeq === teamsReqSeqRef.current && activeIdentifierRef.current === targetIdentifier) {
        setIsLoadingTeams(false);
      }
    }
  }, [userIdentifier, canReadTeams, canManageMembers]);

  const loadRoles = useCallback(async () => {
    if (!canAssignRoles) return;
    try {
      const rolesList = await usersApi.listRoles({ assignable_only: true });
      setAllRoles(rolesList);
    } catch {
      setAllRoles([]);
    }
  }, [canAssignRoles]);

  const loadDepartments = useCallback(async () => {
    try {
      const depts = await departmentsApi.listDepartments({ status: 'ACTIVE' });
      setDepartments(depts);
    } catch {
      setDepartments([]);
    }
  }, []);

  useEffect(() => {
    void loadUserData();
    void loadPermissionsData();
    void loadTeamsData();
    void loadRoles();
    void loadDepartments();

    return () => {
      // Invalidate outstanding request generations when effect cleans up or unmounts
      userReqSeqRef.current += 1;
      permsReqSeqRef.current += 1;
      teamsReqSeqRef.current += 1;
    };
  }, [loadUserData, loadPermissionsData, loadTeamsData, loadRoles, loadDepartments]);

  // Roles available to assign (not already held, and marked assignable)
  const assignableRoles = useMemo(() => {
    if (!user) return [];
    const heldCodes = new Set(user.roles.map((r) => r.code));
    return allRoles.filter((r) => !heldCodes.has(r.code) && r.is_assignable !== false);
  }, [allRoles, user]);

  // Teams available to add
  const assignableTeams = useMemo(() => {
    const heldIds = new Set(userTeams.map((t) => t.id));
    return allOrgTeams.filter((t) => t.status === 'ACTIVE' && !heldIds.has(t.id));
  }, [allOrgTeams, userTeams]);

  return {
    user,
    setUser,
    pendingEmailChange,
    setPendingEmailChange,
    effectivePerms,
    userTeams,
    allOrgTeams,
    allRoles,
    departments,
    assignableRoles,
    assignableTeams,
    isLoading,
    isLoadingPerms,
    isLoadingTeams,
    error,
    loadUserData,
    loadPermissionsData,
    loadTeamsData,
    loadRoles,
    loadDepartments,
  };
}


/**
 * Auth Store — manages in-memory authentication state:
 * - Current user identity and roles
 * - Effective permissions
 * - In-memory JWT access token (never stored in localStorage)
 * - Temporary setup token during bootstrap
 */
import { create } from 'zustand';

import { queryClient } from '@/app/query-client';
import type { CurrentUser } from '@/types/api';

interface AuthState {
  user: CurrentUser | null;
  accessToken: string | null;
  setupToken: string | null;
  effectivePermissions: string[];
  isInitialized: boolean;
  isAuthenticated: boolean;

  setSession: (user: CurrentUser, accessToken: string, permissions?: string[]) => void;
  setAccessToken: (token: string | null) => void;
  setSetupToken: (token: string | null) => void;
  setUser: (user: CurrentUser | null) => void;
  setPermissions: (permissions: string[]) => void;
  clearSession: () => void;
  setInitialized: (initialized: boolean) => void;

  hasPermission: (permissionCode: string) => boolean;
  hasAnyRole: (roleCodes: string[]) => boolean;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  accessToken: null,
  setupToken: null,
  effectivePermissions: [],
  isInitialized: false,
  isAuthenticated: false,

  setSession: (user, accessToken, permissions = []) => {
    const prevUserId = get().user?.id;
    if (prevUserId && prevUserId !== user.id) {
      queryClient.clear();
    }
    set({
      user,
      accessToken,
      effectivePermissions: permissions.length > 0 ? permissions : user.effective_permissions || [],
      isAuthenticated: true,
      isInitialized: true,
    });
  },

  setAccessToken: (accessToken) => {
    set({
      accessToken,
      isAuthenticated: !!accessToken,
    });
  },

  setSetupToken: (setupToken) => {
    set({ setupToken });
  },

  setUser: (user) => {
    set({
      user,
      isAuthenticated: !!user,
    });
  },

  setPermissions: (effectivePermissions) => {
    set({ effectivePermissions });
  },

  clearSession: () => {
    queryClient.clear();
    set({
      user: null,
      accessToken: null,
      setupToken: null,
      effectivePermissions: [],
      isAuthenticated: false,
      isInitialized: true,
    });
  },

  setInitialized: (isInitialized) => {
    set({ isInitialized });
  },

  hasPermission: (permissionCode: string) => {
    const { effectivePermissions } = get();
    return effectivePermissions.includes(permissionCode);
  },

  hasAnyRole: (roleCodes: string[]) => {
    const { user } = get();
    if (!user || !user.roles) return false;
    return roleCodes.some((r) => user.roles.includes(r.toUpperCase()));
  },
}));

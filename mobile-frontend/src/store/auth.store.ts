import { create } from 'zustand';
import { clearAuthTokens } from '../lib/storage/secure-store';

export interface UserProfile {
  id: string;
  user_code: string;
  email: string;
  first_name: string;
  last_name: string;
  status: string;
  organization_id?: string;
}

export interface UserRole {
  code: string;
  name: string;
}

interface AuthState {
  token: string | null;
  user: UserProfile | null;
  roles: UserRole[];
  permissions: string[];
  isAuthenticated: boolean;
  isLoading: boolean;
  setSession: (
    token: string,
    user: UserProfile,
    roles?: UserRole[],
    permissions?: string[]
  ) => void;
  clearSession: () => Promise<void>;
  setLoading: (isLoading: boolean) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  token: null,
  user: null,
  roles: [],
  permissions: [],
  isAuthenticated: false,
  isLoading: true,
  setSession: (token, user, roles = [], permissions = []) =>
    set({
      token,
      user,
      roles,
      permissions,
      isAuthenticated: true,
      isLoading: false,
    }),
  clearSession: async () => {
    await clearAuthTokens();
    set({
      token: null,
      user: null,
      roles: [],
      permissions: [],
      isAuthenticated: false,
      isLoading: false,
    });
  },
  setLoading: (isLoading) => set({ isLoading }),
}));

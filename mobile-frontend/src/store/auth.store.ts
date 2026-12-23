import { create } from 'zustand';
import { clearAuthTokens } from '../lib/storage/secure-store';

export interface UserProfile {
  id: string;
  user_code: string;
  email: string;
  full_name?: string;
  preferred_display_name?: string | null;
  first_name?: string;
  last_name?: string;
  mobile_number?: string | null;
  employee_id?: string | null;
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
  overdueDismissedForUserId: string | null;
  setSession: (
    token: string,
    user: UserProfile,
    roles?: UserRole[],
    permissions?: string[]
  ) => void;
  dismissOverdueModal: (userId: string) => void;
  clearSession: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  token: null,
  user: null,
  roles: [],
  permissions: [],
  isAuthenticated: false,
  isLoading: true,
  overdueDismissedForUserId: null,
  setSession: (token, user, roles = [], permissions = []) =>
    set({
      token,
      user,
      roles,
      permissions,
      isAuthenticated: true,
      isLoading: false,
      overdueDismissedForUserId: null,
    }),
  dismissOverdueModal: (userId) => set({ overdueDismissedForUserId: userId }),
  clearSession: async () => {
    await clearAuthTokens();
    set({
      token: null,
      user: null,
      roles: [],
      permissions: [],
      isAuthenticated: false,
      isLoading: false,
      overdueDismissedForUserId: null,
    });
  },
}));

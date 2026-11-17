import { create } from 'zustand';

export interface UserProfile {
  id: string;
  user_code: string;
  email: string;
  first_name: string;
  last_name: string;
  status: string;
  role: string;
}

interface AuthState {
  token: string | null;
  user: UserProfile | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  setSession: (token: string, user: UserProfile) => void;
  clearSession: () => void;
  setLoading: (isLoading: boolean) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  token: null,
  user: null,
  isAuthenticated: false,
  isLoading: true,
  setSession: (token, user) =>
    set({ token, user, isAuthenticated: true, isLoading: false }),
  clearSession: () =>
    set({ token: null, user: null, isAuthenticated: false, isLoading: false }),
  setLoading: (isLoading) => set({ isLoading }),
}));

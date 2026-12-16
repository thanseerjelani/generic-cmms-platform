import { apiClient } from '../../../lib/api/client';
import { type LoginFormData } from '../schemas/auth.schema';
import { type UserProfile, type UserRole } from '../../../store/auth.store';

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token?: string;
}

export interface MeResponse {
  user: UserProfile;
  roles: UserRole[];
  effective_permissions: string[];
}

/**
 * Authenticate with the backend via email/password.
 */
export async function loginApi(credentials: LoginFormData): Promise<TokenResponse> {
  const response = await apiClient.post<TokenResponse>('/auth/login', credentials);
  return response.data;
}

/**
 * Fetch authenticated caller's profile, assigned roles, and effective permissions.
 */
export async function getMeApi(token?: string): Promise<MeResponse> {
  const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
  const response = await apiClient.get<MeResponse>('/auth/me', { headers });
  return response.data;
}

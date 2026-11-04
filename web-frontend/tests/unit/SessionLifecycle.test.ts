import axios from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@/lib/axios/client';
import { useAuthStore } from '@/store/auth.store';
import type { CurrentUser } from '@/types/api';

vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('axios')>();
  const mockPost = vi.fn();
  return {
    ...actual,
    default: {
      ...actual.default,
      create: actual.default.create,
      post: mockPost,
    },
  };
});

describe('Session Lifecycle & In-Memory Token Security', () => {
  const mockUser: CurrentUser = {
    id: 'usr-sess-1',
    user_code: 'USR-0001',
    organization_id: 'org-1',
    email: 'operator@plant.com',
    full_name: 'Lead Operator',
    status: 'ACTIVE',
    roles: ['TECHNICIAN'],
    effective_permissions: ['teams.read'],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearSession();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('stores access token and setup token strictly in memory, never in localStorage or sessionStorage', () => {
    useAuthStore.getState().setSession(mockUser, 'secret-memory-access-token');
    useAuthStore.getState().setSetupToken('secret-setup-token');

    // In-memory store holds the values
    expect(useAuthStore.getState().accessToken).toBe('secret-memory-access-token');
    expect(useAuthStore.getState().setupToken).toBe('secret-setup-token');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);

    // Verify localStorage has zero token entries
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('access_token')).toBeNull();
    expect(localStorage.getItem('setupToken')).toBeNull();
    expect(localStorage.getItem('setup_token')).toBeNull();
    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('auth')).toBeNull();

    // Verify sessionStorage has zero token entries
    expect(sessionStorage.getItem('accessToken')).toBeNull();
    expect(sessionStorage.getItem('access_token')).toBeNull();
    expect(sessionStorage.getItem('setupToken')).toBeNull();
    expect(sessionStorage.getItem('setup_token')).toBeNull();
  });

  it('clears all session credentials from store upon logout', () => {
    useAuthStore.getState().setSession(mockUser, 'access-token-to-clear');
    expect(useAuthStore.getState().isAuthenticated).toBe(true);

    useAuthStore.getState().clearSession();

    const state = useAuthStore.getState();
    expect(state.user).toBeNull();
    expect(state.accessToken).toBeNull();
    expect(state.setupToken).toBeNull();
    expect(state.effectivePermissions).toEqual([]);
    expect(state.isAuthenticated).toBe(false);
    expect(state.isInitialized).toBe(true);
  });

  it('injects Authorization Bearer header for authenticated requests', async () => {
    useAuthStore.getState().setAccessToken('dynamic-bearer-token');

    // Intercept using apiClient request handler
    const requestInterceptor = apiClient.interceptors.request as unknown as {
      handlers: Array<{ fulfilled: (config: Record<string, unknown>) => Record<string, unknown> }>;
    };

    const handler = requestInterceptor.handlers[0].fulfilled;
    const config = { headers: {}, url: '/departments' };
    const modifiedConfig = handler(config);

    expect((modifiedConfig.headers as Record<string, string>).Authorization).toBe(
      'Bearer dynamic-bearer-token',
    );
  });

  it('injects setup token for setup finalization endpoints', async () => {
    useAuthStore.getState().setSetupToken('setup-scoped-token-123');

    const requestInterceptor = apiClient.interceptors.request as unknown as {
      handlers: Array<{ fulfilled: (config: Record<string, unknown>) => Record<string, unknown> }>;
    };

    const handler = requestInterceptor.handlers[0].fulfilled;
    const config = { headers: {}, url: '/setup/organization' };
    const modifiedConfig = handler(config);

    expect((modifiedConfig.headers as Record<string, string>).Authorization).toBe(
      'Bearer setup-scoped-token-123',
    );
  });

  it('clears session when refresh response fails on 401 interceptor', async () => {
    useAuthStore.getState().setSession(mockUser, 'expired-token');

    vi.mocked(axios.post).mockRejectedValueOnce(new Error('Refresh cookie expired'));

    const responseInterceptor = apiClient.interceptors.response as unknown as {
      handlers: Array<{
        rejected: (error: Record<string, unknown>) => Promise<unknown>;
      }>;
    };

    const rejectHandler = responseInterceptor.handlers[0].rejected;

    const mockAxiosError = {
      config: { url: '/users', headers: {} },
      response: { status: 401 },
    };

    await expect(rejectHandler(mockAxiosError)).rejects.toThrow();

    // Verify session was revoked/cleared
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
  });
});

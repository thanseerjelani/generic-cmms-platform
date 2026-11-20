import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiClient } from '@/lib/axios/client';
import { useAuthStore } from '@/store/auth.store';

vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  return {
    ...actual,
    default: {
      ...actual.default,
      post: vi.fn(),
    },
  };
});

describe('Web Frontend API Gateway Axios Architecture & Interceptors', () => {
  beforeEach(() => {
    useAuthStore.getState().clearSession();
    vi.clearAllMocks();
  });

  describe('1. Gateway Base URL & Header Configuration', () => {
    it('uses /api/v1 relative base URL for Vite Proxy and Nginx Gateway integration', () => {
      expect(apiClient.defaults.baseURL).toBe('/api/v1');
    });

    it('enables withCredentials=true for HTTP-only cookie forwarding through Gateway', () => {
      expect(apiClient.defaults.withCredentials).toBe(true);
    });

    it('sets default JSON Content-Type header', () => {
      expect(apiClient.defaults.headers['Content-Type']).toBe('application/json');
    });
  });

  describe('2. Request Interceptor — Authorization & SetupToken Injection', () => {
    it('injects Bearer accessToken into Authorization header when authenticated', async () => {
      useAuthStore.getState().setAccessToken('jwt-access-token-xyz');

      const config = {
        headers: {},
        url: '/users/me',
      } as InternalAxiosRequestConfig;

      // @ts-expect-error accessing internal interceptor handler for direct unit testing
      const handler = apiClient.interceptors.request.handlers[0].fulfilled;
      const result = await handler(config);

      expect(result.headers.Authorization).toBe('Bearer jwt-access-token-xyz');
    });

    it('does not inject Authorization header when user is unauthenticated', async () => {
      useAuthStore.getState().clearSession();

      const config = {
        headers: {},
        url: '/locations',
      } as InternalAxiosRequestConfig;

      // @ts-expect-error accessing internal interceptor handler for direct unit testing
      const handler = apiClient.interceptors.request.handlers[0].fulfilled;
      const result = await handler(config);

      expect(result.headers.Authorization).toBeUndefined();
    });

    it('injects setupToken for /setup/organization finalize bootstrap endpoint', async () => {
      useAuthStore.getState().setSetupToken('setup-bootstrap-token-123');

      const config = {
        headers: {},
        url: '/setup/organization',
      } as InternalAxiosRequestConfig;

      // @ts-expect-error accessing internal interceptor handler for direct unit testing
      const handler = apiClient.interceptors.request.handlers[0].fulfilled;
      const result = await handler(config);

      expect(result.headers.Authorization).toBe('Bearer setup-bootstrap-token-123');
    });
  });

  describe('3. Response Interceptor — Silent Refresh & Concurrency Queue', () => {
    it('does not trigger refresh for auth endpoints to prevent infinite loops', async () => {
      // @ts-expect-error accessing internal interceptor handler
      const errorHandler = apiClient.interceptors.response.handlers[0]?.rejected;
      expect(errorHandler).toBeDefined();

      const authEndpoints = ['/auth/login', '/auth/refresh', '/auth/logout', '/setup/bootstrap'];

      for (const endpoint of authEndpoints) {
        const mockError = {
          config: { url: endpoint, headers: {} },
          response: { status: 401 },
        } as AxiosError;

        await expect(errorHandler!(mockError)).rejects.toEqual(mockError);
      }

      expect(axios.post).not.toHaveBeenCalled();
    });

    it('clears auth session and rejects queue when silent refresh fails', async () => {
      useAuthStore.getState().setAccessToken('expired-token');

      // @ts-expect-error accessing internal interceptor handler
      const errorHandler = apiClient.interceptors.response.handlers[0]?.rejected;
      expect(errorHandler).toBeDefined();

      vi.mocked(axios.post).mockRejectedValueOnce(new Error('Refresh cookie expired'));

      const mockError = {
        config: { url: '/users', headers: {} },
        response: { status: 401 },
      } as AxiosError;

      await expect(errorHandler!(mockError)).rejects.toThrow('Refresh cookie expired');

      // Session must be cleared in AuthStore
      expect(useAuthStore.getState().accessToken).toBeNull();
      expect(useAuthStore.getState().user).toBeNull();
    });
  });
});

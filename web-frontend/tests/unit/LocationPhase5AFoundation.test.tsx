import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { locationKeys } from '@/features/locations/api/locations.keys';
import { useLocationsQuery } from '@/features/locations/hooks/useLocationsQuery';
import { useLocationTreeQuery } from '@/features/locations/hooks/useLocationTreeQuery';
import { useLocationTypesQuery } from '@/features/locations/hooks/useLocationTypesQuery';
import { LocationListPage } from '@/features/locations/pages/LocationListPage';
import { locationsApi } from '@/lib/api/locations.api';
import { apiClient } from '@/lib/axios/client';
import { getVisibleNavigation } from '@/config/navigation';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { useAuthStore } from '@/store/auth.store';
import type {
  LocationListResponse,
  LocationTreeNode,
  LocationType,
} from '@/features/locations/types/location.types';

vi.mock('@/lib/axios/client', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('@/lib/api/auth.api', () => ({
  authApi: {
    refresh: vi.fn(),
    getCurrentUser: vi.fn(),
  },
}));

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe('M9 Phase 5A — Location Foundation & API Layer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearSession();
  });

  describe('Location API Service', () => {
    it('listLocations sends GET /locations with params and signal', async () => {
      const mockResponse: LocationListResponse = {
        items: [],
        total: 0,
        page: 1,
        page_size: 50,
        total_pages: 0,
      };
      vi.mocked(apiClient.get).mockResolvedValueOnce({ data: mockResponse });

      const controller = new AbortController();
      const params = { page: 2, page_size: 25, search: 'Plant' };
      const res = await locationsApi.listLocations(params, controller.signal);

      expect(apiClient.get).toHaveBeenCalledWith('/locations', {
        params,
        signal: controller.signal,
      });
      expect(res).toEqual(mockResponse);
    });

    it('getLocationTree sends GET /locations/tree with params and signal', async () => {
      const mockTree: LocationTreeNode[] = [
        {
          id: 'loc-1',
          location_code: 'SITE-01',
          name: 'Main Site',
          location_type_id: 'type-1',
          type_code: 'SITE',
          type_name: 'Site',
          status: 'ACTIVE',
          sort_order: 1,
          has_children: true,
          children: [],
        },
      ];
      vi.mocked(apiClient.get).mockResolvedValueOnce({ data: mockTree });

      const controller = new AbortController();
      const params = { max_depth: 3 };
      const res = await locationsApi.getLocationTree(params, controller.signal);

      expect(apiClient.get).toHaveBeenCalledWith('/locations/tree', {
        params,
        signal: controller.signal,
      });
      expect(res).toEqual(mockTree);
    });

    it('listLocationTypes sends GET /location-types with signal', async () => {
      const mockTypes: LocationType[] = [
        {
          id: 'type-1',
          code: 'SITE',
          name: 'Site',
          is_root_type: true,
          is_site_level: true,
          is_active: true,
          sort_order: 1,
          allowed_child_type_ids: [],
        },
      ];
      vi.mocked(apiClient.get).mockResolvedValueOnce({ data: mockTypes });

      const controller = new AbortController();
      const res = await locationsApi.listLocationTypes({ include_inactive: false }, controller.signal);

      expect(apiClient.get).toHaveBeenCalledWith('/location-types', {
        params: { include_inactive: false },
        signal: controller.signal,
      });
      expect(res).toEqual(mockTypes);
    });

    it('propagates API errors correctly', async () => {
      vi.mocked(apiClient.get).mockRejectedValueOnce(new Error('Network error'));
      await expect(locationsApi.listLocations()).rejects.toThrow('Network error');
    });
  });

  describe('TanStack Query Key Factory', () => {
    it('generates consistent hierarchical keys', () => {
      expect(locationKeys.all).toEqual(['locations']);
      expect(locationKeys.lists()).toEqual(['locations', 'list']);
      expect(locationKeys.list({ page: 1 })).toEqual(['locations', 'list', { page: 1 }]);
      expect(locationKeys.list()).toEqual(['locations', 'list', {}]);

      expect(locationKeys.trees()).toEqual(['locations', 'tree']);
      expect(locationKeys.tree({ max_depth: 2 })).toEqual(['locations', 'tree', { max_depth: 2 }]);

      expect(locationKeys.details()).toEqual(['locations', 'detail']);
      expect(locationKeys.detail('uuid-1')).toEqual(['locations', 'detail', 'uuid-1']);

      expect(locationKeys.types).toEqual(['location-types']);
      expect(locationKeys.typeList()).toEqual(['location-types', {}]);
    });
  });

  describe('Query Hooks', () => {
    it('useLocationsQuery fetches paginated data', async () => {
      const mockResponse: LocationListResponse = {
        items: [
          {
            id: 'l-1',
            location_code: 'LOC-000001',
            name: 'Facility Alpha',
            location_type_id: 't-1',
            type_code: 'PLANT',
            type_name: 'Plant',
            status: 'ACTIVE',
            sort_order: 1,
            version: 1,
            has_children: false,
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z',
          },
        ],
        total: 1,
        page: 1,
        page_size: 50,
        total_pages: 1,
      };
      vi.mocked(apiClient.get).mockResolvedValueOnce({ data: mockResponse });

      const { result } = renderHook(() => useLocationsQuery(), {
        wrapper: createWrapper(),
      });

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data?.items).toHaveLength(1);
      expect(result.current.data?.items[0].location_code).toBe('LOC-000001');
    });

    it('useLocationsQuery respects enabled: false', async () => {
      const { result } = renderHook(
        () => useLocationsQuery({ enabled: false }),
        { wrapper: createWrapper() },
      );

      expect(result.current.fetchStatus).toBe('idle');
      expect(apiClient.get).not.toHaveBeenCalled();
    });

    it('useLocationTreeQuery fetches hierarchy tree', async () => {
      const mockTree: LocationTreeNode[] = [
        {
          id: 'tree-1',
          location_code: 'SITE-01',
          name: 'Site One',
          location_type_id: 't-site',
          type_code: 'SITE',
          type_name: 'Site',
          status: 'ACTIVE',
          sort_order: 1,
          has_children: false,
          children: [],
        },
      ];
      vi.mocked(apiClient.get).mockResolvedValueOnce({ data: mockTree });

      const { result } = renderHook(() => useLocationTreeQuery(), {
        wrapper: createWrapper(),
      });

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data).toHaveLength(1);
      expect(result.current.data?.[0].type_code).toBe('SITE');
    });

    it('useLocationTypesQuery fetches location types catalogue', async () => {
      const mockTypes: LocationType[] = [
        {
          id: 't-1',
          code: 'AREA',
          name: 'Area',
          is_root_type: false,
          is_site_level: false,
          is_active: true,
          sort_order: 3,
          allowed_child_type_ids: [],
        },
      ];
      vi.mocked(apiClient.get).mockResolvedValueOnce({ data: mockTypes });

      const { result } = renderHook(() => useLocationTypesQuery(), {
        wrapper: createWrapper(),
      });

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data).toHaveLength(1);
      expect(result.current.data?.[0].code).toBe('AREA');
    });
  });

  describe('Navigation Activation & Placement', () => {
    it('activates Location under CONFIGURATION for MANAGER with locations.read', () => {
      const perms = ['locations.read', 'teams.read'];
      const groups = getVisibleNavigation(['MANAGER'], (p) => perms.includes(p));

      const configGroup = groups.find((g) => g.group === 'CONFIGURATION');
      expect(configGroup).toBeDefined();

      const configParent = configGroup?.items.find((i) => i.title === 'Configuration');
      const locItem = configParent?.children?.find((i) => i.title === 'Location');
      expect(locItem).toBeDefined();
      expect(locItem?.status).toBe('active');
      expect(locItem?.path).toBe('/locations');
      expect(locItem?.requiredPermissions).toEqual(['locations.read']);
    });

    it('activates Location under CONFIGURATION for ADMIN with locations.read', () => {
      const perms = ['locations.read', 'users.read'];
      const groups = getVisibleNavigation(['ADMIN'], (p) => perms.includes(p));

      const configGroup = groups.find((g) => g.group === 'CONFIGURATION');
      expect(configGroup).toBeDefined();

      const configParent = configGroup?.items.find((i) => i.title === 'Configuration');
      const locItem = configParent?.children?.find((i) => i.title === 'Location');
      expect(locItem).toBeDefined();
      expect(locItem?.status).toBe('active');
    });

    it('hides Location when user lacks locations.read', () => {
      const perms = ['teams.read'];
      const groups = getVisibleNavigation(['MANAGER'], (p) => perms.includes(p));

      const configGroup = groups.find((g) => g.group === 'CONFIGURATION');
      const configParent = configGroup?.items.find((i) => i.title === 'Configuration');
      const locItem = configParent?.children?.find((i) => i.title === 'Location');
      expect(locItem).toBeUndefined();
    });

    it('does not leave planned placeholder in COMING SOON', () => {
      const groups = getVisibleNavigation(['ADMIN', 'MANAGER'], () => true);
      const comingSoon = groups.find((g) => g.group === 'COMING SOON');
      const locItem = comingSoon?.items.find((i) => i.title === 'Locations & Sites');
      expect(locItem).toBeUndefined();
    });
  });

  describe('Route Protection & LocationListPage', () => {
    it('renders LocationListPage when user has locations.read', async () => {
      useAuthStore.getState().setSession(
        {
          id: 'u-1',
          user_code: 'USR-01',
          organization_id: 'org-1',
          full_name: 'Plant Manager',
          email: 'manager@plant.com',
          status: 'ACTIVE',
          roles: ['MANAGER'],
          effective_permissions: ['locations.read'],
        },
        'mock-token',
        ['locations.read'],
      );

      vi.mocked(apiClient.get).mockImplementation(async (url: string) => {
        if (url === '/locations') {
          return {
            data: {
              items: [
                {
                  id: 'loc-1',
                  location_code: 'SITE-001',
                  name: 'HQ Campus',
                  location_type_id: 't-1',
                  type_code: 'SITE',
                  type_name: 'Site',
                  status: 'ACTIVE',
                  sort_order: 1,
                  version: 1,
                  has_children: true,
                  created_at: '2026-01-01T00:00:00Z',
                  updated_at: '2026-01-01T00:00:00Z',
                },
              ],
              total: 1,
              page: 1,
              page_size: 50,
              total_pages: 1,
            },
          };
        }
        if (url === '/locations/tree') {
          return { data: [] };
        }
        return { data: [] };
      });

      render(
        <MemoryRouter initialEntries={['/locations']}>
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <Routes>
              <Route element={<ProtectedRoute requiredPermission="locations.read" />}>
                <Route path="/locations" element={<LocationListPage />} />
              </Route>
            </Routes>
          </QueryClientProvider>
        </MemoryRouter>,
      );

      expect(await screen.findByRole('heading', { level: 1, name: 'Locations' })).toBeInTheDocument();
      expect(await screen.findByText('SITE-001')).toBeInTheDocument();
      expect(screen.getByText('HQ Campus')).toBeInTheDocument();
      expect(screen.getByText('(1 total)')).toBeInTheDocument();
    });

    it('denies access when user lacks locations.read', async () => {
      useAuthStore.getState().setSession(
        {
          id: 'u-2',
          user_code: 'USR-02',
          organization_id: 'org-1',
          full_name: 'Line Operator',
          email: 'op@plant.com',
          status: 'ACTIVE',
          roles: ['TECHNICIAN'],
          effective_permissions: ['teams.read'], // Missing locations.read
        },
        'mock-token',
        ['teams.read'],
      );

      render(
        <MemoryRouter initialEntries={['/locations']}>
          <Routes>
            <Route element={<ProtectedRoute requiredPermission="locations.read" />}>
              <Route path="/locations" element={<LocationListPage />} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText('Access Restricted')).toBeInTheDocument();
        expect(screen.queryByText('Locations & Hierarchy')).not.toBeInTheDocument();
      });
    });
  });
});

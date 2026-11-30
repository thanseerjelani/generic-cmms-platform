/**
 * Focused Frontend Permission Verification Tests for ADMIN Asset Management Parity.
 *
 * Verifies that an ADMIN user receiving the mirrored Manager Asset Management permission set
 * (assets.read, assets.create, assets.update, assets.documents.read, assets.documents.manage)
 * can access all Asset Management UI features purely through existing permission-code checks
 * (with zero hardcoded ADMIN UI bypasses).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { getVisibleNavigation } from '@/config/navigation';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { AssetListPage } from '@/features/assets/pages/AssetListPage';
import { AssetDetailPage } from '@/features/assets/pages/AssetDetailPage';
import { assetsApi } from '@/lib/api/assets.api';
import { locationsApi } from '@/lib/api/locations.api';
import { departmentsApi } from '@/lib/api/departments.api';
import { useAuthStore } from '@/store/auth.store';
import type {
  AssetCategory,
  AssetDetail,
  AssetListItem,
  AssetSummary,
  PaginatedAssetListResponse,
} from '@/features/assets/types/asset.types';

vi.mock('@/lib/api/assets.api', () => ({
  assetsApi: {
    listAssets: vi.fn(),
    getSummary: vi.fn(),
    listCategories: vi.fn(),
    getAsset: vi.fn(),
    getAssetHierarchy: vi.fn(),
    getStatusHistory: vi.fn(),
    getAssetDocuments: vi.fn(),
    getAvailableDocuments: vi.fn(),
    exportAssets: vi.fn(),
    archiveAsset: vi.fn(),
  },
}));

vi.mock('@/lib/api/locations.api', () => ({
  locationsApi: {
    getLocationTree: vi.fn(),
  },
}));

vi.mock('@/lib/api/departments.api', () => ({
  departmentsApi: {
    listDepartments: vi.fn(),
  },
}));

const COMPLETE_ASSET_PERMISSIONS = [
  'assets.read',
  'assets.create',
  'assets.update',
  'assets.documents.read',
  'assets.documents.manage',
];

const ADMIN_BASE_PERMISSIONS = [
  'organization.profile.read',
  'organization.settings.manage',
  'rbac.permissions.read',
  'rbac.roles.manage',
  'users.read',
  'departments.read',
  'shifts.read',
  'locations.read',
];

const mockCategories: AssetCategory[] = [
  {
    id: 'cat-1',
    organization_id: 'org-1',
    name: 'Compressors & Pneumatics',
    description: 'Air systems',
    is_active: true,
    is_system_defined: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    archived_at: null,
  },
];

const mockAssetItem: AssetListItem = {
  id: 'asset-1',
  organization_id: 'org-1',
  asset_code: 'AST-00001',
  name: 'Main Rotary Compressor',
  category: {
    id: 'cat-1',
    name: 'Compressors & Pneumatics',
    is_system_defined: true,
  },
  asset_level: 'EQUIPMENT',
  status: 'ACTIVE',
  criticality_rating: 'HIGH',
  location: {
    id: 'loc-1',
    location_code: 'PLT-A',
    name: 'Plant A',
  },
  department: {
    id: 'dept-1',
    name: 'Maintenance',
  },
  parent: null,
  manufacturer: 'Atlas Copco',
  model: 'GA-75',
  serial_number: 'SN-1001',
  is_archived: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const mockAssetDetail: AssetDetail = {
  id: 'asset-1',
  organization_id: 'org-1',
  asset_code: 'AST-00001',
  name: 'Main Rotary Compressor',
  description: 'Primary plant air compressor',
  category: {
    id: 'cat-1',
    name: 'Compressors & Pneumatics',
    is_system_defined: true,
  },
  asset_level: 'EQUIPMENT',
  status: 'ACTIVE',
  technical_specifications: '75 kW screw compressor',
  manufacturer: 'Atlas Copco',
  model: 'GA-75',
  serial_number: 'SN-1001',
  year_of_manufacture: 2024,
  criticality_rating: 'HIGH',
  installation_date: '2024-03-01',
  commissioning_date: '2024-03-10',
  last_maintenance_date: null,
  next_maintenance_date: null,
  maintenance_type: 'PREVENTIVE',
  planned_production_time_hours: null,
  ideal_cycle_time_minutes: null,
  design_capacity: null,
  capacity_unit: null,
  parent: null,
  location: {
    id: 'loc-1',
    location_code: 'PLT-A',
    name: 'Plant A',
  },
  department: {
    id: 'dept-1',
    name: 'Maintenance',
  },
  children: [],
  is_archived: false,
  archived_at: null,
  created_by_user_id: null,
  updated_by_user_id: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const mockListResponse: PaginatedAssetListResponse = {
  items: [mockAssetItem],
  total: 1,
  page: 1,
  page_size: 25,
  total_pages: 1,
};

const mockSummary: AssetSummary = {
  total_assets: 1,
  active_assets: 1,
  inactive_assets: 0,
  under_maintenance_assets: 0,
  decommissioned_assets: 0,
  archived_assets: 0,
  unassigned_category_assets: 0,
  criticality_distribution: {
    LOW: 0,
    MEDIUM: 0,
    HIGH: 1,
    CRITICAL: 0,
    UNASSIGNED: 0,
  },
};

function setAdminSession(permissions: string[]) {
  useAuthStore.getState().setSession(
    {
      id: 'admin-1',
      user_code: 'USR-0001',
      organization_id: 'org-1',
      email: 'admin@maintops.test',
      full_name: 'Plant Admin',
      status: 'ACTIVE',
      roles: ['ADMIN'],
    },
    'test-access-token',
    permissions,
  );
  useAuthStore.setState({ isInitialized: true });
}

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

describe('ADMIN Asset Management Frontend Permission Parity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(assetsApi.listAssets).mockResolvedValue(mockListResponse);
    vi.mocked(assetsApi.getSummary).mockResolvedValue(mockSummary);
    vi.mocked(assetsApi.listCategories).mockResolvedValue(mockCategories);
    vi.mocked(assetsApi.getAsset).mockResolvedValue(mockAssetDetail);
    vi.mocked(assetsApi.getAssetHierarchy).mockResolvedValue({
      ancestry: [],
      descendants: [],
    });
    vi.mocked(assetsApi.getStatusHistory).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 20,
    });
    vi.mocked(assetsApi.getAssetDocuments).mockResolvedValue([]);
    vi.mocked(assetsApi.getAvailableDocuments).mockResolvedValue([]);
    vi.mocked(locationsApi.getLocationTree).mockResolvedValue([]);
    vi.mocked(departmentsApi.listDepartments).mockResolvedValue([]);
  });

  it('shows Assets / Asset Master in sidebar navigation for ADMIN with assets.read and hides it without assets.read', () => {
    const fullAdminPerms = [...ADMIN_BASE_PERMISSIONS, ...COMPLETE_ASSET_PERMISSIONS];
    const groups = getVisibleNavigation(['ADMIN'], (p) => fullAdminPerms.includes(p));
    const resGroup = groups.find((g) => g.group === 'RESOURCES');
    const assetNav = resGroup?.items.find((i) => i.title === 'Assets / Asset Master');

    expect(assetNav).toBeDefined();
    expect(assetNav?.status).toBe('active');
    expect(assetNav?.path).toBe('/assets');

    // Without assets.read, ADMIN must NOT bypass permission checks
    const restrictedGroups = getVisibleNavigation(['ADMIN'], (p) =>
      ADMIN_BASE_PERMISSIONS.includes(p),
    );
    const restrictedRes = restrictedGroups.find((g) => g.group === 'RESOURCES');
    expect(
      restrictedRes?.items.find((i) => i.title === 'Assets / Asset Master'),
    ).toBeUndefined();
  });

  it('grants ADMIN access to all Asset routes when granted complete Asset permissions and denies without them', () => {
    setAdminSession([...ADMIN_BASE_PERMISSIONS, ...COMPLETE_ASSET_PERMISSIONS]);

    const routesToCheck: Array<{ path: string; perm: string; label: string }> = [
      { path: '/assets', perm: 'assets.read', label: 'Asset Master Route' },
      { path: '/assets/new', perm: 'assets.create', label: 'Asset Create Route' },
      { path: '/assets/import', perm: 'assets.create', label: 'Asset Import Route' },
      { path: '/assets/asset-1/edit', perm: 'assets.update', label: 'Asset Edit Route' },
      { path: '/assets/asset-1', perm: 'assets.read', label: 'Asset Detail Route' },
    ];

    for (const route of routesToCheck) {
      const { unmount } = render(
        <MemoryRouter initialEntries={[route.path]}>
          <Routes>
            <Route element={<ProtectedRoute requiredPermission={route.perm} />}>
              <Route path={route.path} element={<div>{route.label}</div>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );
      expect(screen.getByText(route.label)).toBeInTheDocument();
      unmount();
    }

    // Without assets.create, ADMIN must be denied with Access Restricted (no hardcoded role bypass)
    setAdminSession([...ADMIN_BASE_PERMISSIONS, 'assets.read']);
    render(
      <MemoryRouter initialEntries={['/assets/import']}>
        <Routes>
          <Route element={<ProtectedRoute requiredPermission="assets.create" />}>
            <Route path="/assets/import" element={<div>Asset Import Route</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Access Restricted')).toBeInTheDocument();
    expect(screen.queryByText('Asset Import Route')).not.toBeInTheDocument();
  });

  it('exposes Add Asset, Bulk Upload, and PDF/CSV/XLSX Export controls to ADMIN on Asset Master', async () => {
    setAdminSession([...ADMIN_BASE_PERMISSIONS, ...COMPLETE_ASSET_PERMISSIONS]);
    const queryClient = createQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/assets']}>
          <Routes>
            <Route path="/assets" element={<AssetListPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Main Rotary Compressor')).toBeInTheDocument();
    });

    // Toolbar actions available to ADMIN
    expect(screen.getByTestId('add-asset-btn')).toBeInTheDocument();
    expect(screen.getByTestId('bulk-upload-assets-btn')).toBeInTheDocument();
    expect(screen.getByTestId('export-assets-btn')).toBeInTheDocument();

    // Export modal offers CSV, XLSX, and PDF formats
    fireEvent.click(screen.getByTestId('export-assets-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('asset-export-modal')).toBeInTheDocument();
    });
    expect(screen.getByTestId('export-format-option-csv')).toBeInTheDocument();
    expect(screen.getByTestId('export-format-option-xlsx')).toBeInTheDocument();
    expect(screen.getByTestId('export-format-option-pdf')).toBeInTheDocument();
  });

  it('exposes Edit Asset and Document management actions to ADMIN on Asset Details', async () => {
    setAdminSession([...ADMIN_BASE_PERMISSIONS, ...COMPLETE_ASSET_PERMISSIONS]);
    const queryClient = createQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/assets/asset-1']}>
          <Routes>
            <Route path="/assets/:assetId" element={<AssetDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('detail-edit-asset-btn')).toBeInTheDocument();
    });

    // AssetDocumentsSection inside Overview tab exposes Upload & Attach Existing actions to ADMIN
    expect(screen.getByTestId('upload-doc-btn')).toBeInTheDocument();
    expect(screen.getByTestId('choose-existing-btn')).toBeInTheDocument();
  });
});

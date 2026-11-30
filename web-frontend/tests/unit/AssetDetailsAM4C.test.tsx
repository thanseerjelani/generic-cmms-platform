/**
 * Comprehensive Unit & Integration Tests for MaintOps AM-4C:
 * Asset Details, Operational Status History, Hierarchy, and Archive UX.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { AssetDetailPage } from '@/features/assets/pages/AssetDetailPage';
import { AssetListPage } from '@/features/assets/pages/AssetListPage';
import { ToastHost } from '@/components/feedback/ToastHost';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { assetsApi } from '@/lib/api/assets.api';
import { locationsApi } from '@/lib/api/locations.api';
import { departmentsApi } from '@/lib/api/departments.api';
import { useAuthStore } from '@/store/auth.store';
import { useToastStore } from '@/store/toast.store';
import type {
  AssetCategory,
  AssetDetail,
  AssetHierarchyResponse,
  AssetListItem,
  AssetStatusHistoryResponse,
  AssetSummary,
  PaginatedAssetListResponse,
} from '@/features/assets/types/asset.types';
import type { LocationTreeNode } from '@/features/locations/types/location.types';

vi.mock('@/lib/api/assets.api', () => ({
  assetsApi: {
    listAssets: vi.fn(),
    getSummary: vi.fn(),
    getAsset: vi.fn(),
    createAsset: vi.fn(),
    updateAsset: vi.fn(),
    changeAssetStatus: vi.fn(),
    archiveAsset: vi.fn(),
    getStatusHistory: vi.fn(),
    getAssetHierarchy: vi.fn(),
    listCategories: vi.fn(),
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

const mockCategories: AssetCategory[] = [
  {
    id: 'cat-1',
    organization_id: 'org-1',
    name: 'Compressors & Pneumatics',
    description: 'Air compressors and pneumatic lines',
    is_active: true,
    is_system_defined: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    archived_at: null,
  },
];

const mockLocationTree: LocationTreeNode[] = [
  {
    id: 'loc-1',
    name: 'Main Plant',
    location_code: 'PLANT-1',
    status: 'ACTIVE',
    location_type_id: 'lt-1',
    type_code: 'PLANT',
    type_name: 'Plant',
    sort_order: 1,
    has_children: false,
    children: [],
  },
];

const mockParentAsset: AssetDetail = {
  id: 'asset-parent-1',
  organization_id: 'org-1',
  asset_code: 'AST-PARENT-001',
  name: 'Primary Air System',
  description: 'Main facility compressor header',
  technical_specifications: '300 PSI Max, 480V 3-Phase',
  asset_level: 'AREA',
  status: 'ACTIVE',
  criticality_rating: 'HIGH',
  is_archived: false,
  archived_at: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  created_by_user_id: 'user-1',
  updated_by_user_id: 'user-1',
  maintenance_type: 'CONDITION_BASED',
  manufacturer: 'Atlas Copco',
  model: 'GA-90-VSD',
  serial_number: 'SN-998877',
  year_of_manufacture: 2022,
  installation_date: '2022-03-15',
  commissioning_date: '2022-04-01',
  last_maintenance_date: null,
  next_maintenance_date: null,
  planned_production_time_hours: null,
  ideal_cycle_time_minutes: null,
  design_capacity: '1200 CFM',
  capacity_unit: null,
  category: {
    id: 'cat-1',
    name: 'Compressors & Pneumatics',
    is_system_defined: true,
  },
  location: {
    id: 'loc-1',
    location_code: 'PLANT-1',
    name: 'Main Plant',
  },
  department: {
    id: 'dept-1',
    name: 'Facilities Maintenance',
  },
  parent: null,
  children: [
    {
      id: 'asset-child-1',
      asset_code: 'AST-CHILD-002',
      name: 'Compressor Unit 1',
      asset_level: 'EQUIPMENT',
      status: 'ACTIVE',
    },
  ],
};

const mockChildAsset: AssetDetail = {
  ...mockParentAsset,
  id: 'asset-child-1',
  asset_code: 'AST-CHILD-002',
  name: 'Compressor Unit 1',
  asset_level: 'EQUIPMENT',
  status: 'ACTIVE',
  parent: {
    id: 'asset-parent-1',
    asset_code: 'AST-PARENT-001',
    name: 'Primary Air System',
    asset_level: 'AREA',
  },
  children: [],
};

const mockStatusHistory: AssetStatusHistoryResponse = {
  items: [
    {
      id: 'sh-2',
      asset_id: 'asset-parent-1',
      organization_id: 'org-1',
      previous_status: 'INACTIVE',
      new_status: 'ACTIVE',
      changed_by_user_id: 'user-1',
      changed_by_name: 'John Maintenance',
      reason: 'Vibration dampener replaced and tested',
      changed_at: '2026-02-15T14:30:00Z',
    },
    {
      id: 'sh-1',
      asset_id: 'asset-parent-1',
      organization_id: 'org-1',
      previous_status: 'ACTIVE',
      new_status: 'INACTIVE',
      changed_by_user_id: 'user-1',
      changed_by_name: 'John Maintenance',
      reason: 'Excessive vibration alarm triggered',
      changed_at: '2026-02-14T09:00:00Z',
    },
  ],
  total: 2,
  page: 1,
  page_size: 50,
};

const mockHierarchy: AssetHierarchyResponse = {
  ancestry: [],
  descendants: [
    {
      id: 'asset-child-1',
      organization_id: 'org-1',
      asset_code: 'AST-CHILD-002',
      name: 'Compressor Unit 1',
      asset_level: 'EQUIPMENT',
      status: 'ACTIVE',
      parent_asset_id: 'asset-parent-1',
      location_id: 'loc-1',
      depth: 1,
    },
  ],
};

function setUserWithPermissions(permissions: string[], roles: string[] = ['ADMIN']) {
  useAuthStore.getState().setSession(
    {
      id: 'user-1',
      user_code: 'USR-0001',
      email: 'engineer@maintops.com',
      full_name: 'Lead Reliability Engineer',
      roles,
      status: 'ACTIVE',
      organization_id: 'org-1',
    },
    'mock-token',
    permissions
  );
  useAuthStore.setState({ isInitialized: true });
}

function renderAssetDetailPage(assetId: string = 'asset-parent-1') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/assets/${assetId}`]}>
        <Routes>
          <Route element={<ProtectedRoute requiredPermission="assets.read" />}>
            <Route path="/assets/:assetId" element={<AssetDetailPage />} />
          </Route>
          <Route path="/assets" element={<div data-testid="asset-list-mock">Asset Master Listing</div>} />
          <Route path="/assets/:assetId/edit" element={<div data-testid="asset-edit-mock">Asset Edit Form</div>} />
          <Route path="/login" element={<div data-testid="login-mock">Login Screen</div>} />
          <Route path="/" element={<div data-testid="dashboard-mock">Dashboard</div>} />
        </Routes>
        <ToastHost />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function renderAssetListPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/assets']}>
        <Routes>
          <Route element={<ProtectedRoute requiredPermission="assets.read" />}>
            <Route path="/assets" element={<AssetListPage />} />
          </Route>
          <Route path="/assets/:assetId" element={<div data-testid="asset-detail-mock">Asset Detail Screen</div>} />
          <Route path="/assets/new" element={<div data-testid="asset-create-mock">Create Asset Screen</div>} />
          <Route path="/login" element={<div data-testid="login-mock">Login Screen</div>} />
          <Route path="/" element={<div data-testid="dashboard-mock">Dashboard</div>} />
        </Routes>
        <ToastHost />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Asset Details, Status History, Hierarchy & Archive UX (AM-4C)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useToastStore.getState().clear();

    setUserWithPermissions([
      'assets.read',
      'assets.create',
      'assets.update',
      'locations.read',
      'departments.read',
    ]);

    vi.mocked(assetsApi.getAsset).mockResolvedValue(mockParentAsset);
    vi.mocked(assetsApi.getStatusHistory).mockResolvedValue(mockStatusHistory);
    vi.mocked(assetsApi.getAssetHierarchy).mockResolvedValue(mockHierarchy);
    vi.mocked(assetsApi.listCategories).mockResolvedValue(mockCategories);
    vi.mocked(locationsApi.getLocationTree).mockResolvedValue(mockLocationTree);
    vi.mocked(departmentsApi.listDepartments).mockResolvedValue([
      {
        id: 'dept-1',
        name: 'Facilities Maintenance',
        department_code: 'DEPT-01',
        organization_id: 'org-1',
        status: 'ACTIVE',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        default_location_id: null,
        address: null,
        description: null,
      },
    ]);
  });

  it('renders complete Asset Details with header, metadata badges, and all 6 specification overview cards', async () => {
    renderAssetDetailPage();

    await waitFor(() => {
      expect(screen.getByTestId('asset-detail-page')).toBeInTheDocument();
      expect(screen.getByTestId('asset-detail-header')).toBeInTheDocument();
    });

    // Header identity & metadata badges
    expect(screen.getByTestId('asset-detail-title')).toHaveTextContent('Primary Air System');
    expect(screen.getByTestId('asset-detail-code')).toHaveTextContent('AST-PARENT-001');
    expect(screen.getAllByText('Active').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Area').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Compressors & Pneumatics').length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('detail-category-system-badge').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Main Plant').length).toBeGreaterThan(0);
    expect(screen.getByText('(PLANT-1)')).toBeInTheDocument();

    // Overview cards verification
    expect(screen.getByTestId('card-basic-info')).toBeInTheDocument();
    expect(screen.getByTestId('card-location-org')).toBeInTheDocument();
    expect(screen.getAllByText('Main facility compressor header').length).toBeGreaterThan(0);
    expect(screen.getByText('300 PSI Max, 480V 3-Phase')).toBeInTheDocument();

    expect(screen.getByTestId('card-equipment-details')).toBeInTheDocument();
    expect(screen.getByText('Atlas Copco')).toBeInTheDocument();
    expect(screen.getByText('GA-90-VSD')).toBeInTheDocument();
    expect(screen.getByText('SN-998877')).toBeInTheDocument();

    expect(screen.getByTestId('card-dates-timeline')).toBeInTheDocument();
    expect(screen.getByText('2022-03-15')).toBeInTheDocument();
    expect(screen.getByText('2022-04-01')).toBeInTheDocument();

    expect(screen.getByTestId('card-maintenance-info')).toBeInTheDocument();
    expect(screen.getByText('CONDITION_BASED')).toBeInTheDocument();
    expect(screen.getAllByText('High').length).toBeGreaterThan(0);

    expect(screen.getByTestId('card-performance-metrics')).toBeInTheDocument();
    expect(screen.getByText('1200 CFM')).toBeInTheDocument();

    expect(screen.getByTestId('card-asset-documents')).toBeInTheDocument();
  });

  it('displays persistent archived banner when asset is archived without changing operational status badge', async () => {
    vi.mocked(assetsApi.getAsset).mockResolvedValue({
      ...mockParentAsset,
      is_archived: true,
      archived_at: '2026-02-20T10:00:00Z',
      status: 'ACTIVE',
    });

    renderAssetDetailPage();

    await waitFor(() => {
      expect(screen.getByTestId('asset-archived-banner')).toBeInTheDocument();
    });

    expect(screen.getByTestId('asset-archived-banner')).toHaveTextContent(
      'This asset is archived. Operational history and hierarchy references are preserved.'
    );
    expect(screen.getAllByText('Active').length).toBeGreaterThan(0);
  });

  it('renders operational status history timeline with transitions, actors, and reasons', async () => {
    renderAssetDetailPage();

    await waitFor(() => {
      expect(screen.getByTestId('tab-detail-history')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('tab-detail-history'));

    await waitFor(() => {
      expect(screen.getByTestId('card-status-history')).toBeInTheDocument();
    });

    const historyCard = screen.getByTestId('card-status-history');
    expect(within(historyCard).getByText('Status History')).toBeInTheDocument();
    expect(within(historyCard).getByText(/Vibration dampener replaced and tested/)).toBeInTheDocument();
    expect(within(historyCard).getByText(/Excessive vibration alarm triggered/)).toBeInTheDocument();
    expect(within(historyCard).getAllByText('John Maintenance').length).toBeGreaterThan(0);
  });

  it('opens ChangeStatusModal and executes status transition with reason', async () => {
    vi.mocked(assetsApi.changeAssetStatus).mockResolvedValue({
      ...mockParentAsset,
      status: 'UNDER_MAINTENANCE',
    });

    renderAssetDetailPage();

    await waitFor(() => {
      expect(screen.getByTestId('detail-change-status-btn')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('detail-change-status-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('change-status-modal')).toBeInTheDocument();
    });

    // Select UNDER_MAINTENANCE status
    const statusSelect = screen.getByTestId('status-change-select');
    fireEvent.change(statusSelect, { target: { value: 'UNDER_MAINTENANCE' } });

    // Enter reason
    const reasonInput = screen.getByTestId('status-change-reason');
    fireEvent.change(reasonInput, { target: { value: 'Motor overhaul and lubrication' } });

    // Submit
    fireEvent.click(screen.getByTestId('change-status-submit-btn'));

    await waitFor(() => {
      expect(assetsApi.changeAssetStatus).toHaveBeenCalledWith('asset-parent-1', {
        new_status: 'UNDER_MAINTENANCE',
        reason: 'Motor overhaul and lubrication',
      });
    });
  });

  it('renders parent hierarchy ancestry chain, direct children, and navigation links', async () => {
    vi.mocked(assetsApi.getAsset).mockResolvedValue(mockChildAsset);
    vi.mocked(assetsApi.getAssetHierarchy).mockResolvedValue({
      ancestry: [
        {
          id: 'asset-parent-1',
          organization_id: 'org-1',
          asset_code: 'AST-PARENT-001',
          name: 'Primary Air System',
          asset_level: 'AREA',
          status: 'ACTIVE',
          parent_asset_id: null,
          location_id: 'loc-1',
          depth: 1,
        },
      ],
      descendants: [],
    });

    renderAssetDetailPage('asset-child-1');

    await waitFor(() => {
      expect(screen.getByTestId('tab-detail-hierarchy')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('tab-detail-hierarchy'));

    await waitFor(() => {
      expect(screen.getByTestId('card-asset-hierarchy')).toBeInTheDocument();
    });

    const hierarchyCard = screen.getByTestId('card-asset-hierarchy');
    expect(within(hierarchyCard).getByText('Primary Air System')).toBeInTheDocument();
    expect(within(hierarchyCard).getByText(/\bAST-PARENT-001\b/)).toBeInTheDocument();
    expect(within(hierarchyCard).getByText(/No child assets are attached under this asset/)).toBeInTheDocument();
  });

  it('handles active children dependency error when attempting to archive individual asset', async () => {
    vi.mocked(assetsApi.archiveAsset).mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 409,
        data: {
          detail:
            "Cannot archive asset 'Primary Air System' because it has 1 active child asset(s). Reassign or archive children first.",
        },
      },
    });

    renderAssetDetailPage('asset-parent-1');

    await waitFor(() => {
      expect(screen.getByTestId('detail-archive-asset-btn')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('detail-archive-asset-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('archive-asset-confirm-dialog')).toBeInTheDocument();
    });

    // Confirm archive in dialog
    const confirmBtn = screen.getByTestId('confirm-dialog-confirm');
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(assetsApi.archiveAsset).toHaveBeenCalledWith('asset-parent-1');
      expect(screen.getByTestId('archive-error-alert')).toBeInTheDocument();
      expect(screen.getByTestId('archive-error-alert')).toHaveTextContent(
        'Cannot archive asset \'Primary Air System\' because it has 1 active child asset(s)'
      );
    });
  });

  it('archives individual asset cleanly when it has no active children', async () => {
    vi.mocked(assetsApi.archiveAsset).mockResolvedValue({
      ...mockParentAsset,
      is_archived: true,
      archived_at: '2026-02-28T10:00:00Z',
    });

    renderAssetDetailPage('asset-parent-1');

    await waitFor(() => {
      expect(screen.getByTestId('detail-archive-asset-btn')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('detail-archive-asset-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('archive-asset-confirm-dialog')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'));

    await waitFor(() => {
      expect(assetsApi.archiveAsset).toHaveBeenCalledWith('asset-parent-1');
    });
  });

  it('navigates directly to /assets/:assetId when clicking an asset row in AssetListPage', async () => {
    const listResponse: PaginatedAssetListResponse = {
      items: [
        {
          id: 'asset-parent-1',
          organization_id: 'org-1',
          asset_code: 'AST-PARENT-001',
          name: 'Primary Air System',
          asset_level: 'AREA',
          status: 'ACTIVE',
          criticality_rating: 'HIGH',
          is_archived: false,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          location: { id: 'loc-1', name: 'Main Plant', location_code: 'PLANT-1' },
          category: { id: 'cat-1', name: 'Compressors & Pneumatics' },
          parent: null,
          department: null,
          manufacturer: null,
          model: null,
          serial_number: null,
        },
      ],
      total: 1,
      total_pages: 1,
      page: 1,
      page_size: 50,
    };

    const summaryResponse: AssetSummary = {
      total_assets: 1,
      active_assets: 1,
      inactive_assets: 0,
      under_maintenance_assets: 0,
      decommissioned_assets: 0,
      archived_assets: 0,
      unassigned_category_assets: 0,
      criticality_distribution: { LOW: 0, MEDIUM: 0, HIGH: 1, CRITICAL: 0, UNASSIGNED: 0 },
    };

    vi.mocked(assetsApi.listAssets).mockResolvedValue(listResponse);
    vi.mocked(assetsApi.getSummary).mockResolvedValue(summaryResponse);

    renderAssetListPage();

    await waitFor(() => {
      expect(screen.getByTestId('asset-row-asset-parent-1')).toBeInTheDocument();
    });

    // Click the asset row name link
    fireEvent.click(screen.getByText('Primary Air System'));

    await waitFor(() => {
      expect(screen.getByTestId('asset-detail-mock')).toBeInTheDocument();
    });
  });

  it('supports Archive Selected in AssetListPage with partial-failure reporting', async () => {
    const asset1: AssetListItem = {
      id: 'ast-1',
      organization_id: 'org-1',
      asset_code: 'AST-001',
      name: 'Independent Motor',
      asset_level: 'EQUIPMENT',
      status: 'ACTIVE',
      criticality_rating: 'LOW',
      is_archived: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      location: null,
      category: null,
      parent: null,
      department: null,
      manufacturer: null,
      model: null,
      serial_number: null,
    };

    const asset2: AssetListItem = {
      id: 'ast-2',
      organization_id: 'org-1',
      asset_code: 'AST-002',
      name: 'Parent Pump',
      asset_level: 'AREA',
      status: 'ACTIVE',
      criticality_rating: 'HIGH',
      is_archived: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      location: null,
      category: null,
      parent: null,
      department: null,
      manufacturer: null,
      model: null,
      serial_number: null,
    };

    const listResponse: PaginatedAssetListResponse = {
      items: [asset1, asset2],
      total: 2,
      total_pages: 1,
      page: 1,
      page_size: 50,
    };

    vi.mocked(assetsApi.listAssets).mockResolvedValue(listResponse);
    vi.mocked(assetsApi.getSummary).mockResolvedValue({
      total_assets: 2,
      active_assets: 2,
      inactive_assets: 0,
      under_maintenance_assets: 0,
      decommissioned_assets: 0,
      archived_assets: 0,
      unassigned_category_assets: 2,
      criticality_distribution: { LOW: 1, MEDIUM: 0, HIGH: 1, CRITICAL: 0, UNASSIGNED: 0 },
    });

    // Mock archiveAsset: ast-1 succeeds, ast-2 fails with 409
    vi.mocked(assetsApi.archiveAsset).mockImplementation(async (id: string) => {
      if (id === 'ast-1') {
        return {
          ...mockParentAsset,
          id: 'ast-1',
          is_archived: true,
        };
      }
      interface AxiosLikeError extends Error {
        isAxiosError: boolean;
        response: { status: number; data: { detail: string } };
      }
      const err = new Error('Cannot archive asset with active children') as AxiosLikeError;
      err.isAxiosError = true;
      err.response = {
        status: 409,
        data: { detail: "Cannot archive asset 'Parent Pump' because it has 2 active child asset(s)." },
      };
      throw err;
    });

    renderAssetListPage();

    await waitFor(() => {
      expect(screen.getByTestId('asset-row-ast-1')).toBeInTheDocument();
      expect(screen.getByTestId('asset-row-ast-2')).toBeInTheDocument();
    });

    // Select all on page
    const selectAllCheckbox = screen.getByTestId('select-all-page-checkbox');
    fireEvent.click(selectAllCheckbox);

    await waitFor(() => {
      expect(screen.getByTestId('selected-count-badge')).toHaveTextContent('2 selected');
      expect(screen.getByTestId('archive-selected-btn')).toBeInTheDocument();
    });

    // Click Archive Selected
    fireEvent.click(screen.getByTestId('archive-selected-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('archive-selected-confirm-dialog')).toBeInTheDocument();
    });

    // Confirm dialog
    const confirmBtn = screen.getByTestId('confirm-dialog-confirm');
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(assetsApi.archiveAsset).toHaveBeenCalledWith('ast-1');
      expect(assetsApi.archiveAsset).toHaveBeenCalledWith('ast-2');
      expect(screen.getByTestId('archive-selected-failure-alert')).toBeInTheDocument();
    });

    // Verification of partial failure alert
    const failureAlert = screen.getByTestId('archive-selected-failure-alert');
    expect(failureAlert).toHaveTextContent('Archived 1 asset(s)');
    expect(failureAlert).toHaveTextContent('AST-002');
    expect(failureAlert).toHaveTextContent('Cannot archive asset \'Parent Pump\' because it has 2 active child asset(s)');

    // Successful asset AST-001 is removed from selection; failed asset AST-002 remains selected
    expect(screen.getByTestId('selected-count-badge')).toHaveTextContent('1 selected');
  });

  it('hides edit, status change, and archive actions when user lacks assets.update permission', async () => {
    setUserWithPermissions(['assets.read', 'locations.read']);

    renderAssetDetailPage('asset-parent-1');

    await waitFor(() => {
      expect(screen.getByTestId('asset-detail-page')).toBeInTheDocument();
    });

    expect(screen.queryByTestId('detail-edit-asset-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('detail-change-status-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('detail-archive-asset-btn')).not.toBeInTheDocument();
  });
});

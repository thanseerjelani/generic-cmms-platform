/**
 * Comprehensive Unit & Integration Tests for MaintOps AM-4A: Asset Master Dashboard & Listing.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { AssetListPage } from '@/features/assets/pages/AssetListPage';
import { AssetImportPage } from '@/features/assets/pages/AssetImportPage';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { assetsApi } from '@/lib/api/assets.api';
import { locationsApi } from '@/lib/api/locations.api';
import { departmentsApi } from '@/lib/api/departments.api';
import { useAuthStore } from '@/store/auth.store';
import type {
  AssetCategory,
  AssetListItem,
  AssetSummary,
  PaginatedAssetListResponse,
} from '@/features/assets/types/asset.types';
import type { LocationTreeNode } from '@/features/locations/types/location.types';
import type { Department } from '@/types/api';

vi.mock('@/lib/api/assets.api', () => ({
  assetsApi: {
    listAssets: vi.fn(),
    getSummary: vi.fn(),
    listCategories: vi.fn(),
    exportAssets: vi.fn(),
    downloadImportTemplate: vi.fn(),
    validateAssetImport: vi.fn(),
    commitAssetImport: vi.fn(),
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

// ── Test Fixtures ────────────────────────────────────────────────────────────

const mockCategories: AssetCategory[] = [
  {
    id: 'cat-1',
    organization_id: 'org-1',
    name: 'Compressors & Pneumatics',
    description: 'Air compressors and pneumatic systems',
    is_active: true,
    is_system_defined: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    archived_at: null,
  },
  {
    id: 'cat-2',
    organization_id: 'org-1',
    name: 'Production Machinery',
    description: 'CNC and assembly machinery',
    is_active: true,
    is_system_defined: false,
    created_at: '2026-01-02T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
    archived_at: null,
  },
];

const mockLocationTree: LocationTreeNode[] = [
  {
    id: 'loc-plant-a',
    location_code: 'PLT-A',
    name: 'Plant A',
    location_type_id: 'lt-plant',
    type_code: 'PLANT',
    type_name: 'Plant',
    status: 'ACTIVE',
    sort_order: 1,
    has_children: true,
    children: [
      {
        id: 'loc-bay-1',
        location_code: 'BAY-1',
        name: 'Machining Bay 1',
        location_type_id: 'lt-bay',
        type_code: 'ZONE',
        type_name: 'Zone',
        status: 'ACTIVE',
        sort_order: 1,
        has_children: false,
        children: [],
      },
    ],
  },
];

const mockDepartments: Department[] = [
  {
    id: 'dept-1',
    organization_id: 'org-1',
    department_code: 'MNT',
    name: 'Mechanical Maintenance',
    description: null,
    default_location_id: null,
    address: null,
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

const mockAssets: AssetListItem[] = [
  {
    id: 'asset-1',
    organization_id: 'org-1',
    asset_code: 'ASSET-000001',
    name: 'CNC Milling Center 01',
    category: { id: 'cat-2', name: 'Production Machinery' },
    asset_level: 'EQUIPMENT',
    status: 'ACTIVE',
    criticality_rating: 'HIGH',
    location: { id: 'loc-bay-1', location_code: 'BAY-1', name: 'Machining Bay 1' },
    department: { id: 'dept-1', name: 'Mechanical Maintenance' },
    parent: null,
    manufacturer: 'Haas',
    model: 'VF-2',
    serial_number: 'SN-1001',
    is_archived: false,
    created_at: '2026-03-01T10:00:00Z',
    updated_at: '2026-03-01T10:00:00Z',
  },
  {
    id: 'asset-2',
    organization_id: 'org-1',
    asset_code: 'ASSET-000002',
    name: 'Rotary Screw Compressor',
    category: null,
    asset_level: 'PLANT',
    status: 'UNDER_MAINTENANCE',
    criticality_rating: null,
    location: null,
    department: null,
    parent: null,
    manufacturer: 'Atlas Copco',
    model: 'GA-55',
    serial_number: 'SN-2002',
    is_archived: false,
    created_at: '2026-03-02T10:00:00Z',
    updated_at: '2026-03-02T10:00:00Z',
  },
];

const mockListResponse: PaginatedAssetListResponse = {
  items: mockAssets,
  total: 2,
  page: 1,
  page_size: 50,
  total_pages: 1,
};

const mockSummaryResponse: AssetSummary = {
  total_assets: 12,
  active_assets: 8,
  inactive_assets: 1,
  under_maintenance_assets: 2,
  decommissioned_assets: 1,
  archived_assets: 3,
  unassigned_category_assets: 4,
  criticality_distribution: {
    LOW: 2,
    MEDIUM: 3,
    HIGH: 4,
    CRITICAL: 1,
    UNASSIGNED: 2,
  },
};

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
}

function setUserWithPermissions(permissions: string[], roles: string[] = ['MANAGER']) {
  useAuthStore.getState().setSession(
    {
      id: 'user-1',
      user_code: 'USR-0001',
      organization_id: 'org-1',
      full_name: 'Alex Planner',
      email: 'alex@plant.com',
      status: 'ACTIVE',
      roles,
    },
    'access-token-123',
    permissions
  );
}

function renderAssetMasterPage(initialRoute = '/assets') {
  const client = createTestQueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <Routes>
          <Route path="/assets" element={<ProtectedRoute requiredPermission="assets.read" />}>
            <Route index element={<AssetListPage />} />
          </Route>
          <Route path="/assets/import" element={<ProtectedRoute requiredPermission="assets.create" />}>
            <Route index element={<AssetImportPage />} />
          </Route>
          <Route path="/login" element={<div>Login Screen</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('MaintOps AM-4A: Asset Master Dashboard & Listing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearSession();
    vi.mocked(assetsApi.listAssets).mockResolvedValue(mockListResponse);
    vi.mocked(assetsApi.getSummary).mockResolvedValue(mockSummaryResponse);
    vi.mocked(assetsApi.listCategories).mockResolvedValue(mockCategories);
    vi.mocked(locationsApi.getLocationTree).mockResolvedValue(mockLocationTree);
    vi.mocked(departmentsApi.listDepartments).mockResolvedValue(mockDepartments);
  });

  // ── 1. Page Access & Permissions ──────────────────────────────────────────

  it('allows user with assets.read to open /assets and hides Add Asset without assets.create', async () => {
    setUserWithPermissions(['assets.read', 'locations.read']);
    renderAssetMasterPage();

    expect(await screen.findByTestId('asset-master-page')).toBeInTheDocument();
    expect(screen.getByText('Asset Master')).toBeInTheDocument();
    expect(screen.queryByTestId('add-asset-btn')).not.toBeInTheDocument();
  });

  it('blocks user without assets.read from accessing /assets directly', async () => {
    setUserWithPermissions(['locations.read']);
    renderAssetMasterPage();

    expect(screen.queryByTestId('asset-master-page')).not.toBeInTheDocument();
    expect(await screen.findByText(/Access Denied|Restricted/i)).toBeInTheDocument();
  });

  it('shows Add Asset button for user with assets.create and navigates to /assets/new', async () => {
    setUserWithPermissions(['assets.read', 'assets.create']);
    const client = createTestQueryClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/assets']}>
          <Routes>
            <Route path="/assets" element={<ProtectedRoute requiredPermission="assets.read" />}>
              <Route index element={<AssetListPage />} />
            </Route>
            <Route
              path="/assets/new"
              element={<div data-testid="create-asset-route">Create Page</div>}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const addBtn = await screen.findByTestId('add-asset-btn');
    fireEvent.click(addBtn);

    expect(await screen.findByTestId('create-asset-route')).toBeInTheDocument();
  });

  // ── 2. Summary Cards & API Mapping ────────────────────────────────────────

  it('renders backend summary card counts, omits deferred cards, and handles card clicks', async () => {
    setUserWithPermissions(['assets.read', 'locations.read']);
    renderAssetMasterPage();

    await waitFor(() => {
      expect(screen.getByTestId('summary-count-total')).toHaveTextContent('12');
    });
    expect(screen.getByTestId('summary-count-active')).toHaveTextContent('8');
    expect(screen.getByTestId('summary-count-inactive')).toHaveTextContent('1');
    expect(screen.getByTestId('summary-count-under_maintenance')).toHaveTextContent('2');
    expect(screen.getByTestId('summary-count-decommissioned')).toHaveTextContent('1');
    expect(screen.getByTestId('summary-count-archived')).toHaveTextContent('3');
    expect(screen.getByTestId('summary-count-unassigned_category')).toHaveTextContent('4');

    // Criticality NULL/UNASSIGNED is tracked separately and never folded into MEDIUM
    expect(screen.getByTestId('criticality-chip-MEDIUM')).toHaveTextContent('3');
    expect(screen.getByTestId('criticality-chip-UNASSIGNED')).toHaveTextContent('None:2');

    // Deferred cards must not exist
    expect(screen.queryByText('Critical Path')).not.toBeInTheDocument();
    expect(screen.queryByText('Bottlenecks')).not.toBeInTheDocument();
    expect(screen.queryByText('IoT Enabled')).not.toBeInTheDocument();
    expect(screen.queryByText('10+ Years Old')).not.toBeInTheDocument();

    // Clicking Under Maintenance card triggers backend status=UNDER_MAINTENANCE filter
    fireEvent.click(screen.getByTestId('summary-card-under_maintenance'));
    await waitFor(() => {
      expect(vi.mocked(assetsApi.listAssets)).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'UNDER_MAINTENANCE', is_archived: false }),
        expect.any(AbortSignal)
      );
    });

    // Clicking Archived card switches to archived records query
    fireEvent.click(screen.getByTestId('summary-card-archived'));
    await waitFor(() => {
      expect(vi.mocked(assetsApi.listAssets)).toHaveBeenLastCalledWith(
        expect.objectContaining({ is_archived: true }),
        expect.any(AbortSignal)
      );
    });

    // Clicking Unassigned Category card sends is_category_unassigned=true
    fireEvent.click(screen.getByTestId('summary-card-unassigned_category'));
    await waitFor(() => {
      expect(vi.mocked(assetsApi.listAssets)).toHaveBeenLastCalledWith(
        expect.objectContaining({ is_category_unassigned: true, is_archived: false }),
        expect.any(AbortSignal)
      );
    });

    // Clicking Total Assets clears status/unassigned-category shortcuts
    fireEvent.click(screen.getByTestId('summary-card-total'));
    await waitFor(() => {
      const lastParams = vi.mocked(assetsApi.listAssets).mock.calls.at(-1)?.[0];
      expect(lastParams?.status).toBeUndefined();
      expect(lastParams?.is_category_unassigned).toBeUndefined();
      expect(lastParams?.is_archived).toBe(false);
    });
  });

  it('toggles summary card visibility via Summary Cards selector', async () => {
    setUserWithPermissions(['assets.read']);
    renderAssetMasterPage();

    await screen.findByTestId('summary-card-total');
    fireEvent.click(screen.getByTestId('summary-cards-selector-btn'));

    expect(screen.getByTestId('summary-cards-selector-popover')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('toggle-summary-card-archived'));

    expect(screen.queryByTestId('summary-card-archived')).not.toBeInTheDocument();
    expect(screen.getByTestId('summary-cards-selector-btn')).toHaveTextContent(
      'Summary Cards (7 visible)'
    );
  });

  it('shows summary loading skeleton and error retry without fabricated counts', async () => {
    let rejectFirst = true;
    vi.mocked(assetsApi.getSummary).mockImplementation(() => {
      if (rejectFirst) {
        return Promise.reject(
          Object.assign(new Error('Summary backend offline'), {
            response: { status: 403, data: { detail: 'Summary backend offline' } },
          })
        );
      }
      return Promise.resolve(mockSummaryResponse);
    });

    setUserWithPermissions(['assets.read']);
    renderAssetMasterPage();

    const errorAlert = await screen.findByTestId('summary-error-alert');
    expect(within(errorAlert).getByText(/Summary backend offline/i)).toBeInTheDocument();
    expect(screen.queryByTestId('summary-count-total')).not.toBeInTheDocument();

    rejectFirst = false;
    fireEvent.click(screen.getByTestId('summary-retry-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('summary-count-total')).toHaveTextContent('12');
    });
  });

  // ── 3. Search, Combined Filters & Global Location Parity ──────────────────

  it('debounces search, applies filters to both list and summary, and preserves Global Location on Clear All', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setUserWithPermissions(['assets.read', 'locations.read', 'departments.read']);
    renderAssetMasterPage();

    await screen.findByTestId('asset-list-view');

    // Select Global Location first (Plant A -> sends location_id + include_descendant_locations=true)
    fireEvent.click(screen.getByTestId('global-location-trigger'));
    const popover = await screen.findByTestId('location-filter-popover');
    fireEvent.click(within(popover).getByText('Plant A'));

    await waitFor(() => {
      expect(vi.mocked(assetsApi.listAssets)).toHaveBeenLastCalledWith(
        expect.objectContaining({
          location_id: 'loc-plant-a',
          include_descendant_locations: true,
        }),
        expect.any(AbortSignal)
      );
      expect(vi.mocked(assetsApi.getSummary)).toHaveBeenLastCalledWith(
        expect.objectContaining({
          location_id: 'loc-plant-a',
          include_descendant_locations: true,
        }),
        expect.any(AbortSignal)
      );
    });

    // Debounced search
    fireEvent.change(screen.getByTestId('asset-search-input'), {
      target: { value: 'Compressor' },
    });
    await act(async () => {
      vi.advanceTimersByTime(400);
    });

    await waitFor(() => {
      expect(vi.mocked(assetsApi.listAssets)).toHaveBeenLastCalledWith(
        expect.objectContaining({
          search: 'Compressor',
          location_id: 'loc-plant-a',
          page: 1,
        }),
        expect.any(AbortSignal)
      );
      expect(vi.mocked(assetsApi.getSummary)).toHaveBeenLastCalledWith(
        expect.objectContaining({
          search: 'Compressor',
          location_id: 'loc-plant-a',
        }),
        expect.any(AbortSignal)
      );
    });

    // Open Filter panel & apply Unassigned Category + Level + Department
    fireEvent.click(screen.getByTestId('toggle-filters-btn'));
    fireEvent.change(screen.getByTestId('filter-category-select'), {
      target: { value: 'UNASSIGNED' },
    });
    fireEvent.change(screen.getByTestId('filter-level-select'), {
      target: { value: 'PLANT' },
    });
    fireEvent.change(screen.getByTestId('filter-department-select'), {
      target: { value: 'dept-1' },
    });

    await waitFor(() => {
      expect(vi.mocked(assetsApi.listAssets)).toHaveBeenLastCalledWith(
        expect.objectContaining({
          is_category_unassigned: true,
          asset_level: 'PLANT',
          department_id: 'dept-1',
          location_id: 'loc-plant-a',
        }),
        expect.any(AbortSignal)
      );
      expect(vi.mocked(assetsApi.getSummary)).toHaveBeenLastCalledWith(
        expect.objectContaining({
          is_category_unassigned: true,
          asset_level: 'PLANT',
          department_id: 'dept-1',
          location_id: 'loc-plant-a',
        }),
        expect.any(AbortSignal)
      );
    });

    // Clear All ordinary filters -> resets search/category/level/department while keeping Global Location
    fireEvent.click(screen.getByTestId('clear-all-filters-btn'));
    await waitFor(() => {
      const lastParams = vi.mocked(assetsApi.listAssets).mock.calls.at(-1)?.[0];
      expect(lastParams?.search).toBeUndefined();
      expect(lastParams?.is_category_unassigned).toBeUndefined();
      expect(lastParams?.asset_level).toBeUndefined();
      expect(lastParams?.location_id).toBe('loc-plant-a');
    });

    vi.useRealTimers();
  });

  it('handles No Location filter independently without sending location_id and renders restricted empty state safely', async () => {
    setUserWithPermissions(['assets.read', 'locations.read']);
    renderAssetMasterPage();

    await screen.findByTestId('asset-list-view');

    // Return empty results for No Location (simulating location-restricted user behavior)
    vi.mocked(assetsApi.listAssets).mockResolvedValueOnce({
      items: [],
      total: 0,
      page: 1,
      page_size: 50,
      total_pages: 0,
    });
    vi.mocked(assetsApi.getSummary).mockResolvedValueOnce({
      ...mockSummaryResponse,
      total_assets: 0,
      active_assets: 0,
    });

    fireEvent.click(screen.getByTestId('global-location-trigger'));
    fireEvent.click(await screen.findByTestId('location-option-unassigned'));

    await waitFor(() => {
      const lastListParams = vi.mocked(assetsApi.listAssets).mock.calls.at(-1)?.[0];
      expect(lastListParams?.is_location_unassigned).toBe(true);
      expect(lastListParams?.location_id).toBeUndefined();
    });

    const emptyState = await screen.findByTestId('asset-empty-state');
    expect(
      within(emptyState).getByText(/No unassigned-location assets found/i)
    ).toBeInTheDocument();
  });

  // ── 4. Five Display Modes & Filter Preservation ───────────────────────────

  it('switches cleanly across all 5 display modes (List, Grid, Category, Level, Location) preserving filters', async () => {
    setUserWithPermissions(['assets.read', 'locations.read']);
    renderAssetMasterPage();

    // 1. List View (default)
    const listView = await screen.findByTestId('asset-list-view');
    expect(within(listView).getByText('CNC Milling Center 01')).toBeInTheDocument();
    expect(within(listView).getByText('ASSET-000001')).toBeInTheDocument();
    expect(within(listView).getByText('Unassigned')).toBeInTheDocument();

    // Apply a filter before switching modes
    fireEvent.click(screen.getByTestId('toggle-filters-btn'));
    fireEvent.change(screen.getByTestId('filter-level-select'), {
      target: { value: 'EQUIPMENT' },
    });

    // 2. Grid View
    fireEvent.click(screen.getByTestId('view-mode-grid'));
    const gridView = await screen.findByTestId('asset-grid-view');
    expect(within(gridView).getByText('CNC Milling Center 01')).toBeInTheDocument();
    expect(screen.getByTestId('filter-level-select')).toHaveValue('EQUIPMENT');

    // 3. Category View (includes Unassigned group + customer category)
    fireEvent.click(screen.getByTestId('view-mode-category'));
    const categoryView = await screen.findByTestId('asset-category-view');
    expect(within(categoryView).getByTestId('category-group-__UNASSIGNED__')).toBeInTheDocument();
    expect(within(categoryView).getByTestId('category-group-cat-2')).toBeInTheDocument();

    // 4. Asset Level View (renders all 7 approved levels)
    fireEvent.click(screen.getByTestId('view-mode-level'));
    const levelView = await screen.findByTestId('asset-level-view');
    for (const lvl of [
      'UNASSIGNED',
      'COMPONENT',
      'EQUIPMENT',
      'STATION',
      'LINE',
      'AREA',
      'PLANT',
    ]) {
      expect(within(levelView).getByTestId(`level-group-${lvl}`)).toBeInTheDocument();
    }

    // 5. Location View (includes located group + Assets Without Location)
    fireEvent.click(screen.getByTestId('view-mode-location'));
    const locationView = await screen.findByTestId('asset-location-view');
    expect(within(locationView).getByTestId('location-group-loc-bay-1')).toBeInTheDocument();
    expect(within(locationView).getByText('Plant A / Machining Bay 1')).toBeInTheDocument();
    expect(within(locationView).getByTestId('location-group-unassigned')).toBeInTheDocument();
  });

  // ── 5. Selection, Toolbar Placeholders, Refresh & API Failure Retry ───────

  it('supports individual/page selection, clears selection on filter change, and handles Refresh + Export/Bulk placeholders', async () => {
    setUserWithPermissions(['assets.read', 'assets.create']);
    renderAssetMasterPage();

    await screen.findByTestId('asset-list-view');

    // Select single asset
    fireEvent.click(screen.getByTestId('select-asset-asset-1'));
    expect(screen.getByTestId('selected-count-badge')).toHaveTextContent('1 selected');

    // Select all on page
    fireEvent.click(screen.getByTestId('select-all-page-checkbox'));
    expect(screen.getByTestId('selected-count-badge')).toHaveTextContent('2 selected');
    expect(screen.getByTestId('toolbar-selected-btn')).toHaveTextContent('Selected (2)');

    // Clear selection explicitly
    fireEvent.click(screen.getByTestId('clear-selection-btn'));
    expect(screen.queryByTestId('selected-count-badge')).not.toBeInTheDocument();

    // Re-select then change archive tab -> selection reconciles/clears automatically
    fireEvent.click(screen.getByTestId('select-asset-asset-1'));
    expect(screen.getByTestId('selected-count-badge')).toHaveTextContent('1 selected');
    fireEvent.click(screen.getByTestId('tab-archived-assets'));
    await waitFor(() => {
      expect(screen.queryByTestId('selected-count-badge')).not.toBeInTheDocument();
      expect(screen.getByTestId('refresh-assets-btn')).not.toBeDisabled();
    });

    // Refresh triggers refetch on list and summary
    const listCallsBefore = vi.mocked(assetsApi.listAssets).mock.calls.length;
    const summaryCallsBefore = vi.mocked(assetsApi.getSummary).mock.calls.length;
    fireEvent.click(screen.getByTestId('refresh-assets-btn'));
    await waitFor(() => {
      expect(vi.mocked(assetsApi.listAssets).mock.calls.length).toBeGreaterThan(listCallsBefore);
      expect(vi.mocked(assetsApi.getSummary).mock.calls.length).toBeGreaterThan(summaryCallsBefore);
    });

    // Export opens live modal and Bulk Upload navigates to dedicated /assets/import page
    fireEvent.click(screen.getByTestId('export-assets-btn'));
    expect(await screen.findByTestId('asset-export-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('export-cancel-btn'));

    fireEvent.click(screen.getByTestId('bulk-upload-assets-btn'));
    expect(await screen.findByTestId('asset-import-page')).toBeInTheDocument();
  });

  it('displays API error alert with Retry button when asset listing fails', async () => {
    let failOnce = true;
    vi.mocked(assetsApi.listAssets).mockImplementation(() => {
      if (failOnce) {
        return Promise.reject(
          Object.assign(new Error('Database connection timeout'), {
            response: { status: 422, data: { detail: 'Database connection timeout' } },
          })
        );
      }
      return Promise.resolve(mockListResponse);
    });

    setUserWithPermissions(['assets.read']);
    renderAssetMasterPage();

    const errAlert = await screen.findByTestId('assets-error-alert');
    expect(within(errAlert).getByText(/Database connection timeout/i)).toBeInTheDocument();

    failOnce = false;
    fireEvent.click(screen.getByTestId('assets-retry-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('asset-list-view')).toBeInTheDocument();
    });
  });
});

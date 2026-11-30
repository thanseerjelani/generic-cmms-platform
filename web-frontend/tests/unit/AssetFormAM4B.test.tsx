/**
 * Comprehensive Unit & Integration Tests for MaintOps AM-4B:
 * Single-Page Create / Edit Asset Form & Category Manager Modal.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { AssetCreatePage } from '@/features/assets/pages/AssetCreatePage';
import { AssetEditPage } from '@/features/assets/pages/AssetEditPage';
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
  AssetSummary,
  PaginatedAssetListResponse,
} from '@/features/assets/types/asset.types';
import type { LocationTreeNode } from '@/features/locations/types/location.types';
import type { Department } from '@/types/api';

vi.mock('@/lib/api/assets.api', () => ({
  assetsApi: {
    listAssets: vi.fn(),
    getSummary: vi.fn(),
    getAsset: vi.fn(),
    createAsset: vi.fn(),
    updateAsset: vi.fn(),
    changeAssetStatus: vi.fn(),
    assignAssetParent: vi.fn(),
    removeAssetParent: vi.fn(),
    relocateAsset: vi.fn(),
    getAssetHierarchy: vi.fn(),
    listCategories: vi.fn(),
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    archiveCategory: vi.fn(),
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
  {
    id: 'cat-2',
    organization_id: 'org-1',
    name: 'Production Machinery',
    description: 'CNC and milling systems',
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

const mockListItems: AssetListItem[] = [
  {
    id: 'asset-self',
    organization_id: 'org-1',
    asset_code: 'ASSET-000010',
    name: 'Primary Hydraulic Press',
    category: { id: 'cat-2', name: 'Production Machinery' },
    asset_level: 'EQUIPMENT',
    status: 'ACTIVE',
    criticality_rating: 'HIGH',
    location: { id: 'loc-bay-1', location_code: 'BAY-1', name: 'Machining Bay 1' },
    department: { id: 'dept-1', name: 'Mechanical Maintenance' },
    parent: null,
    manufacturer: 'Schuler',
    model: 'HP-500',
    serial_number: 'SN-10',
    is_archived: false,
    created_at: '2026-03-01T10:00:00Z',
    updated_at: '2026-03-01T10:00:00Z',
  },
  {
    id: 'asset-child-1',
    organization_id: 'org-1',
    asset_code: 'ASSET-000011',
    name: 'Hydraulic Pump Subunit',
    category: null,
    asset_level: 'COMPONENT',
    status: 'ACTIVE',
    criticality_rating: null,
    location: { id: 'loc-bay-1', location_code: 'BAY-1', name: 'Machining Bay 1' },
    department: null,
    parent: {
      id: 'asset-self',
      asset_code: 'ASSET-000010',
      name: 'Primary Hydraulic Press',
      asset_level: 'EQUIPMENT',
    },
    manufacturer: null,
    model: null,
    serial_number: null,
    is_archived: false,
    created_at: '2026-03-02T10:00:00Z',
    updated_at: '2026-03-02T10:00:00Z',
  },
  {
    id: 'asset-other-plant',
    organization_id: 'org-1',
    asset_code: 'ASSET-000099',
    name: 'Main Packaging Line',
    category: { id: 'cat-1', name: 'Compressors & Pneumatics' },
    asset_level: 'COMPONENT',
    status: 'ACTIVE',
    criticality_rating: null,
    location: { id: 'loc-plant-a', location_code: 'PLT-A', name: 'Plant A' },
    department: null,
    parent: null,
    manufacturer: 'Bosch',
    model: 'PK-9',
    serial_number: 'SN-99',
    is_archived: false,
    created_at: '2026-03-03T10:00:00Z',
    updated_at: '2026-03-03T10:00:00Z',
  },
];

const mockListResponse: PaginatedAssetListResponse = {
  items: mockListItems,
  total: mockListItems.length,
  page: 1,
  page_size: 25,
  total_pages: 1,
};

const mockSummaryResponse: AssetSummary = {
  total_assets: 3,
  active_assets: 3,
  inactive_assets: 0,
  under_maintenance_assets: 0,
  decommissioned_assets: 0,
  archived_assets: 0,
  unassigned_category_assets: 1,
  criticality_distribution: { LOW: 0, MEDIUM: 0, HIGH: 1, CRITICAL: 0, UNASSIGNED: 2 },
};

const mockAssetDetail: AssetDetail = {
  id: 'asset-self',
  organization_id: 'org-1',
  asset_code: 'ASSET-000010',
  name: 'Primary Hydraulic Press',
  description: 'Main stamping press in Bay 1',
  category: { id: 'cat-archived-99', name: 'Legacy Stamping Equipment' },
  asset_level: 'EQUIPMENT',
  status: 'ACTIVE',
  technical_specifications: '500 Ton capacity; 480V 3-phase',
  manufacturer: 'Schuler',
  model: 'HP-500',
  serial_number: 'SN-10',
  year_of_manufacture: 2021,
  criticality_rating: 'HIGH',
  installation_date: '2021-05-10',
  commissioning_date: '2021-06-01',
  last_maintenance_date: '2026-02-15',
  next_maintenance_date: null,
  maintenance_type: null,
  planned_production_time_hours: '16.50',
  ideal_cycle_time_minutes: '1.25',
  design_capacity: '1200.00',
  capacity_unit: 'strokes/hr',
  parent: null,
  location: { id: 'loc-bay-1', location_code: 'BAY-1', name: 'Machining Bay 1' },
  department: { id: 'dept-1', name: 'Mechanical Maintenance' },
  children: [
    {
      id: 'asset-child-1',
      asset_code: 'ASSET-000011',
      name: 'Hydraulic Pump Subunit',
      asset_level: 'COMPONENT',
      status: 'ACTIVE',
    },
  ],
  is_archived: false,
  archived_at: null,
  created_by_user_id: 'user-1',
  updated_by_user_id: 'user-1',
  created_at: '2026-03-01T10:00:00Z',
  updated_at: '2026-03-01T10:00:00Z',
};

const mockHierarchyResponse: AssetHierarchyResponse = {
  ancestry: [],
  descendants: [
    {
      id: 'asset-child-1',
      organization_id: 'org-1',
      asset_code: 'ASSET-000011',
      name: 'Hydraulic Pump Subunit',
      asset_level: 'COMPONENT',
      status: 'ACTIVE',
      parent_asset_id: 'asset-self',
      location_id: 'loc-bay-1',
      depth: 1,
    },
  ],
};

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

function renderRoutes(initialRoute: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <ToastHost />
        <Routes>
          <Route path="/assets" element={<ProtectedRoute requiredPermission="assets.read" />}>
            <Route index element={<AssetListPage />} />
          </Route>
          <Route path="/assets/new" element={<ProtectedRoute requiredPermission="assets.create" />}>
            <Route index element={<AssetCreatePage />} />
          </Route>
          <Route
            path="/assets/:assetId/edit"
            element={<ProtectedRoute requiredPermission="assets.update" />}
          >
            <Route index element={<AssetEditPage />} />
          </Route>
          <Route path="/login" element={<div>Login Screen</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('MaintOps AM-4B: Create / Edit Asset Form & Category Manager Modal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearSession();
    useToastStore.getState().clear();
    vi.mocked(assetsApi.listAssets).mockResolvedValue(mockListResponse);
    vi.mocked(assetsApi.getSummary).mockResolvedValue(mockSummaryResponse);
    vi.mocked(assetsApi.listCategories).mockResolvedValue([...mockCategories]);
    vi.mocked(assetsApi.getAsset).mockResolvedValue(mockAssetDetail);
    vi.mocked(assetsApi.getAssetHierarchy).mockResolvedValue(mockHierarchyResponse);
    vi.mocked(locationsApi.getLocationTree).mockResolvedValue(mockLocationTree);
    vi.mocked(departmentsApi.listDepartments).mockResolvedValue(mockDepartments);
  });

  // ── 1. Create Asset Access & Form Validation ───────────────────────────────

  it('allows authorized user on /assets/new and blocks user without assets.create', async () => {
    setUserWithPermissions(['assets.read']);
    renderRoutes('/assets/new');
    expect(screen.queryByTestId('asset-create-page')).not.toBeInTheDocument();
    expect(await screen.findByText(/Access Denied|Restricted/i)).toBeInTheDocument();
  });

  it('validates required Asset Name, enforces Capacity Unit pairing, and checks exact V1 defaults & enums', async () => {
    setUserWithPermissions(['assets.read', 'assets.create', 'locations.read', 'departments.read']);
    renderRoutes('/assets/new');

    expect(await screen.findByTestId('asset-create-page')).toBeInTheDocument();

    // Verify default values and exact option sets
    expect(screen.getByTestId('asset-category-select')).toHaveValue('');
    expect(screen.getByTestId('asset-level-select')).toHaveValue('UNASSIGNED');
    expect(screen.getByTestId('asset-status-select')).toHaveValue('ACTIVE');
    expect(screen.getByTestId('asset-criticality-select')).toHaveValue('');

    const levelOptions = within(screen.getByTestId('asset-level-select'))
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value);
    expect(levelOptions).toEqual([
      'UNASSIGNED',
      'COMPONENT',
      'EQUIPMENT',
      'STATION',
      'LINE',
      'AREA',
      'PLANT',
    ]);

    const statusOptions = within(screen.getByTestId('asset-status-select'))
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value);
    expect(statusOptions).toEqual(['ACTIVE', 'INACTIVE', 'UNDER_MAINTENANCE', 'DECOMMISSIONED']);

    const criticalityOptions = within(screen.getByTestId('asset-criticality-select'))
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value);
    expect(criticalityOptions).toEqual(['', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

    // Verify Maintenance Information is honestly unavailable (no invented dropdown)
    expect(screen.getByTestId('card-maintenance-information')).toHaveTextContent(
      /not yet configured/i
    );

    // Verify Asset Documents card mentions 20 MB limit (never 50 MB) and activation upon saving
    const docsCard = screen.getByTestId('card-asset-documents');
    expect(docsCard).toHaveTextContent(/20 MB/i);
    expect(docsCard).toHaveTextContent(/Document attachments/i);
    expect(docsCard).not.toHaveTextContent(/50MB|50 MB/i);

    // Submit empty / whitespace name + design_capacity without capacity_unit
    fireEvent.change(screen.getByTestId('asset-name-input'), { target: { value: '   ' } });
    fireEvent.change(screen.getByTestId('asset-design-capacity'), { target: { value: '250.5' } });
    fireEvent.click(screen.getByTestId('asset-form-submit-btn'));

    expect(await screen.findByTestId('asset-name-error')).toHaveTextContent(
      /Asset Name is required/i
    );
    expect(await screen.findByTestId('asset-capacity-unit-error')).toHaveTextContent(
      /Capacity Unit is required/i
    );
    expect(vi.mocked(assetsApi.createAsset)).not.toHaveBeenCalled();
  });

  it('creates an asset with trimmed name, nullable defaults, Parent Asset of any level, Location, and displays backend-generated Asset Code', async () => {
    setUserWithPermissions(['assets.read', 'assets.create', 'assets.update', 'locations.read']);
    vi.mocked(assetsApi.createAsset).mockResolvedValue({
      ...mockAssetDetail,
      id: 'asset-created-1',
      asset_code: 'ASSET-000042',
      name: 'Rotary Compressor Unit',
      category: null,
      asset_level: 'PLANT',
      status: 'ACTIVE',
    });

    renderRoutes('/assets/new');
    await screen.findByTestId('asset-create-page');

    // Without departments.read, Department shows unavailable state without breaking the form
    expect(screen.getByTestId('asset-department-unavailable')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('asset-name-input'), {
      target: { value: '  Rotary Compressor Unit  ' },
    });
    // Plant level asset can still have a Component parent asset (level-independent hierarchy)
    fireEvent.change(screen.getByTestId('asset-level-select'), { target: { value: 'PLANT' } });

    // Select Location via reused LocationPicker modal
    fireEvent.click(screen.getByTestId('select-location-btn'));
    const bayNode = await screen.findByText('Machining Bay 1');
    fireEvent.click(bayNode);
    fireEvent.click(screen.getByRole('button', { name: /Select Location/i }));

    // Select Parent Asset via searchable ParentAssetPickerModal (COMPONENT level candidate)
    fireEvent.click(screen.getByTestId('select-parent-asset-btn'));
    const parentCandidate = await screen.findByTestId('parent-candidate-asset-other-plant');
    fireEvent.click(parentCandidate);

    // Decimal metrics
    fireEvent.change(screen.getByTestId('asset-planned-prod-time'), {
      target: { value: '8.75' },
    });
    fireEvent.change(screen.getByTestId('asset-design-capacity'), { target: { value: '120.5' } });
    fireEvent.change(screen.getByTestId('asset-capacity-unit'), { target: { value: 'CFM' } });

    fireEvent.click(screen.getByTestId('asset-form-submit-btn'));

    await waitFor(() => {
      expect(vi.mocked(assetsApi.createAsset)).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Rotary Compressor Unit',
          category_id: null,
          asset_level: 'PLANT',
          status: 'ACTIVE',
          criticality_rating: null,
          location_id: 'loc-bay-1',
          parent_asset_id: 'asset-other-plant',
          department_id: null,
          planned_production_time_hours: '8.75',
          design_capacity: '120.5',
          capacity_unit: 'CFM',
        })
      );
    });

    expect(await screen.findByTestId('asset-created-banner')).toBeInTheDocument();
    expect(screen.getByTestId('created-asset-code')).toHaveTextContent('ASSET-000042');
  });

  it('displays backend error cleanly on create failure without showing success banner', async () => {
    setUserWithPermissions(['assets.read', 'assets.create', 'locations.read']);
    vi.mocked(assetsApi.createAsset).mockRejectedValueOnce(
      Object.assign(new Error('Leaf location required'), {
        response: {
          status: 422,
          data: {
            detail: 'Organization policy requires assets to be assigned to leaf locations only.',
          },
        },
      })
    );

    renderRoutes('/assets/new');
    await screen.findByTestId('asset-create-page');

    fireEvent.change(screen.getByTestId('asset-name-input'), {
      target: { value: 'Conveyor Belt A' },
    });
    fireEvent.click(screen.getByTestId('asset-form-submit-btn'));

    const errAlert = await screen.findByTestId('asset-form-submit-error');
    expect(errAlert).toHaveTextContent(/leaf locations only/i);
    expect(screen.queryByTestId('asset-created-banner')).not.toBeInTheDocument();
  });

  // ── 2. Edit Asset Mode, Multi-Endpoint Coordination & Security ─────────────

  it('blocks user without assets.update from /assets/:assetId/edit', async () => {
    setUserWithPermissions(['assets.read', 'assets.create']);
    renderRoutes('/assets/asset-self/edit');

    expect(screen.queryByTestId('asset-edit-page')).not.toBeInTheDocument();
    expect(await screen.findByText(/Access Denied|Restricted/i)).toBeInTheDocument();
  });

  it('loads edit data, preserves archived category, prevents self/descendant parent selection, and coordinates dedicated PATCH/status/parent/relocate calls', async () => {
    setUserWithPermissions(['assets.read', 'assets.update', 'locations.read', 'departments.read']);

    vi.mocked(assetsApi.updateAsset).mockResolvedValue({
      ...mockAssetDetail,
      name: 'Primary Hydraulic Press Rev2',
      updated_at: '2026-03-04T10:00:00Z',
    });
    vi.mocked(assetsApi.changeAssetStatus).mockResolvedValue({
      ...mockAssetDetail,
      name: 'Primary Hydraulic Press Rev2',
      status: 'UNDER_MAINTENANCE',
      updated_at: '2026-03-04T10:01:00Z',
    });
    vi.mocked(assetsApi.assignAssetParent).mockResolvedValue({
      ...mockAssetDetail,
      name: 'Primary Hydraulic Press Rev2',
      status: 'UNDER_MAINTENANCE',
      parent: {
        id: 'asset-other-plant',
        asset_code: 'ASSET-000099',
        name: 'Main Packaging Line',
        asset_level: 'COMPONENT',
      },
      updated_at: '2026-03-04T10:02:00Z',
    });
    vi.mocked(assetsApi.relocateAsset).mockResolvedValue({
      ...mockAssetDetail,
      name: 'Primary Hydraulic Press Rev2',
      status: 'UNDER_MAINTENANCE',
      location: { id: 'loc-plant-a', location_code: 'PLT-A', name: 'Plant A' },
      updated_at: '2026-03-04T10:03:00Z',
    });

    renderRoutes('/assets/asset-self/edit');

    expect(await screen.findByTestId('asset-edit-page')).toBeInTheDocument();
    expect(await screen.findByTestId('asset-code-readonly')).toHaveTextContent('ASSET-000010');
    expect(screen.getByTestId('asset-name-input')).toHaveValue('Primary Hydraulic Press');
    expect(screen.getByTestId('asset-category-select')).toHaveValue('cat-archived-99');
    expect(screen.getByTestId('asset-next-maintenance-date')).toHaveValue('');

    // Parent Asset Picker disables self and descendant asset-child-1
    fireEvent.click(screen.getByTestId('select-parent-asset-btn'));
    expect(await screen.findByTestId('parent-candidate-asset-self')).toBeDisabled();
    expect(screen.getByTestId('parent-candidate-asset-child-1')).toBeDisabled();
    expect(screen.getByTestId('parent-candidate-asset-other-plant')).not.toBeDisabled();
    fireEvent.click(screen.getByTestId('parent-candidate-asset-other-plant'));

    // Change name (without changing archived category), status + reason, and location
    fireEvent.change(screen.getByTestId('asset-name-input'), {
      target: { value: 'Primary Hydraulic Press Rev2' },
    });
    fireEvent.change(screen.getByTestId('asset-status-select'), {
      target: { value: 'UNDER_MAINTENANCE' },
    });
    expect(await screen.findByTestId('status-change-reason-wrapper')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('status-change-reason-input'), {
      target: { value: 'Scheduled seal inspection' },
    });

    fireEvent.click(screen.getByTestId('select-location-btn'));
    fireEvent.click(await screen.findByText('Plant A'));
    fireEvent.click(screen.getByRole('button', { name: /Select Location/i }));

    fireEvent.click(screen.getByTestId('asset-form-submit-btn'));

    await waitFor(() => {
      // PATCH does NOT include unchanged archived category_id
      expect(vi.mocked(assetsApi.updateAsset)).toHaveBeenCalledWith('asset-self', {
        name: 'Primary Hydraulic Press Rev2',
      });
      expect(vi.mocked(assetsApi.changeAssetStatus)).toHaveBeenCalledWith('asset-self', {
        new_status: 'UNDER_MAINTENANCE',
        reason: 'Scheduled seal inspection',
      });
      expect(vi.mocked(assetsApi.assignAssetParent)).toHaveBeenCalledWith('asset-self', {
        parent_asset_id: 'asset-other-plant',
      });
      expect(vi.mocked(assetsApi.relocateAsset)).toHaveBeenCalledWith('asset-self', {
        location_id: 'loc-plant-a',
      });
      // Refetches asset after coordinated save
      expect(vi.mocked(assetsApi.getAsset).mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it('reports partial edit failure honestly without false success toast', async () => {
    setUserWithPermissions(['assets.read', 'assets.update', 'locations.read']);
    vi.mocked(assetsApi.updateAsset).mockResolvedValue({
      ...mockAssetDetail,
      name: 'Renamed Press',
    });
    vi.mocked(assetsApi.relocateAsset).mockRejectedValueOnce(
      Object.assign(new Error('Leaf required'), {
        response: {
          status: 422,
          data: {
            detail: 'Organization policy requires assets to be assigned to leaf locations only.',
          },
        },
      })
    );

    renderRoutes('/assets/asset-self/edit');
    await screen.findByTestId('asset-name-input');

    fireEvent.change(screen.getByTestId('asset-name-input'), {
      target: { value: 'Renamed Press' },
    });
    fireEvent.click(screen.getByTestId('select-location-btn'));
    fireEvent.click(await screen.findByText('Plant A'));
    fireEvent.click(screen.getByRole('button', { name: /Select Location/i }));

    fireEvent.click(screen.getByTestId('asset-form-submit-btn'));

    const errAlert = await screen.findByTestId('asset-form-submit-error');
    expect(errAlert).toHaveTextContent(/Saved asset details, but physical location failed/i);
    expect(errAlert).toHaveTextContent(/leaf locations only/i);
    expect(useToastStore.getState().toasts.some((t) => t.type === 'success')).toBe(false);
  });

  // ── 3. Category Manager Modal Behavior & Permissions ───────────────────────

  it('manages categories (add, conflict error, edit, archive with confirmation) while preserving unsaved asset form fields', async () => {
    setUserWithPermissions(['assets.read', 'assets.create', 'assets.update']);

    let categoryListState = [...mockCategories];
    vi.mocked(assetsApi.listCategories).mockImplementation(async () => [...categoryListState]);

    vi.mocked(assetsApi.createCategory)
      .mockRejectedValueOnce(
        Object.assign(new Error('Duplicate'), {
          response: {
            status: 409,
            data: { detail: "Category with name 'Production Machinery' already exists." },
          },
        })
      )
      .mockImplementationOnce(async (payload) => {
        const created: AssetCategory = {
          id: 'cat-3',
          organization_id: 'org-1',
          name: payload.name,
          description: payload.description ?? null,
          is_active: true,
          is_system_defined: false,
          created_at: '2026-03-04T00:00:00Z',
          updated_at: '2026-03-04T00:00:00Z',
          archived_at: null,
        };
        categoryListState = [...categoryListState, created];
        return created;
      });

    vi.mocked(assetsApi.updateCategory).mockImplementationOnce(async (categoryId, payload) => {
      categoryListState = categoryListState.map((c) =>
        c.id === categoryId
          ? { ...c, name: payload.name ?? c.name, description: payload.description ?? null }
          : c
      );
      return categoryListState.find((c) => c.id === categoryId)!;
    });

    vi.mocked(assetsApi.archiveCategory).mockImplementationOnce(async (categoryId) => {
      const target = categoryListState.find((c) => c.id === categoryId)!;
      categoryListState = categoryListState.filter((c) => c.id !== categoryId);
      return { ...target, is_active: false, archived_at: '2026-03-05T00:00:00Z' };
    });

    renderRoutes('/assets/new');
    await screen.findByTestId('asset-create-page');

    // Fill unsaved Asset form fields BEFORE opening Category Manager
    fireEvent.change(screen.getByTestId('asset-name-input'), {
      target: { value: 'CNC Plasma Cutter 07' },
    });
    fireEvent.change(screen.getByTestId('asset-description-input'), {
      target: { value: 'Unsaved description text' },
    });

    // Open Category Manager modal
    fireEvent.click(screen.getByTestId('manage-categories-btn'));
    const modal = await screen.findByTestId('category-manager-modal');

    // Validate required Category Name
    fireEvent.click(within(modal).getByTestId('category-submit-btn'));
    expect(await within(modal).findByTestId('category-name-error')).toHaveTextContent(
      /Category Name is required/i
    );

    // 409 conflict on duplicate name
    fireEvent.change(within(modal).getByTestId('category-name-input'), {
      target: { value: '  Production Machinery  ' },
    });
    fireEvent.click(within(modal).getByTestId('category-submit-btn'));
    expect(await within(modal).findByTestId('category-api-error')).toHaveTextContent(
      /already exists/i
    );

    // Add valid category with trimmed whitespace
    fireEvent.change(within(modal).getByTestId('category-name-input'), {
      target: { value: '  Laser Cutters  ' },
    });
    fireEvent.change(within(modal).getByTestId('category-description-input'), {
      target: { value: '  Fiber laser systems  ' },
    });
    fireEvent.click(within(modal).getByTestId('category-submit-btn'));

    await waitFor(() => {
      expect(vi.mocked(assetsApi.createCategory)).toHaveBeenLastCalledWith({
        name: 'Laser Cutters',
        description: 'Fiber laser systems',
      });
    });
    expect(await within(modal).findByTestId('category-row-cat-3')).toBeInTheDocument();

    // Edit cat-3
    fireEvent.click(within(modal).getByTestId('edit-category-btn-cat-3'));
    expect(within(modal).getByTestId('category-submit-btn')).toHaveTextContent(/Update Category/i);
    fireEvent.change(within(modal).getByTestId('category-name-input'), {
      target: { value: 'Thermal Cutters' },
    });
    fireEvent.click(within(modal).getByTestId('category-submit-btn'));

    await waitFor(() => {
      expect(vi.mocked(assetsApi.updateCategory)).toHaveBeenCalledWith('cat-3', {
        name: 'Thermal Cutters',
        description: 'Fiber laser systems',
      });
    });

    // Archive cat-3 via ConfirmDialog
    fireEvent.click(within(modal).getByTestId('archive-category-btn-cat-3'));
    const confirmDialog = await screen.findByTestId('archive-category-confirm-dialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /Archive Category/i }));

    await waitFor(() => {
      expect(vi.mocked(assetsApi.archiveCategory)).toHaveBeenCalledWith('cat-3');
    });

    // Close modal -> unsaved Asset Form fields remain intact!
    fireEvent.click(within(modal).getByTestId('category-modal-close-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('category-manager-modal')).not.toBeInTheDocument();
    });

    expect(screen.getByTestId('asset-name-input')).toHaveValue('CNC Plasma Cutter 07');
    expect(screen.getByTestId('asset-description-input')).toHaveValue('Unsaved description text');
  });

  it('enforces category manager permissions for create-only user (cannot edit/archive)', async () => {
    setUserWithPermissions(['assets.read', 'assets.create']);
    renderRoutes('/assets/new');
    await screen.findByTestId('asset-create-page');

    fireEvent.click(screen.getByTestId('manage-categories-btn'));
    const modal = await screen.findByTestId('category-manager-modal');
    await within(modal).findByTestId('category-row-cat-1');

    expect(within(modal).getByTestId('category-submit-btn')).toHaveTextContent(/Add Category/i);
    expect(within(modal).queryByTestId('edit-category-btn-cat-1')).not.toBeInTheDocument();
    expect(within(modal).queryByTestId('archive-category-btn-cat-1')).not.toBeInTheDocument();
  });

  it('renders subtle System badge for system-defined categories and allows editing by authorized users', async () => {
    setUserWithPermissions(['assets.read', 'assets.create', 'assets.update']);
    renderRoutes('/assets/new');
    await screen.findByTestId('asset-create-page');

    fireEvent.click(screen.getByTestId('manage-categories-btn'));
    const modal = await screen.findByTestId('category-manager-modal');
    await within(modal).findByTestId('category-row-cat-1');

    // System-defined category (cat-1) displays System badge
    expect(within(modal).getByTestId('system-category-badge-cat-1')).toBeInTheDocument();
    expect(within(modal).getByTestId('system-category-badge-cat-1')).toHaveTextContent('System');

    // Customer-defined category (cat-2) does NOT display System badge
    expect(within(modal).queryByTestId('system-category-badge-cat-2')).not.toBeInTheDocument();

    // System category is editable
    const editBtn = within(modal).getByTestId('edit-category-btn-cat-1');
    fireEvent.click(editBtn);

    expect(within(modal).getByTestId('category-submit-btn')).toHaveTextContent(/Update Category/i);
    expect(within(modal).getByTestId('category-name-input')).toHaveValue('Compressors & Pneumatics');
  });

  // ── 4. Asset Master Navigation Integration ─────────────────────────────────

  it('navigates from Asset Master Edit row action to /assets/:assetId/edit when permitted', async () => {
    setUserWithPermissions(['assets.read', 'assets.update', 'locations.read']);
    renderRoutes('/assets');

    const editBtn = await screen.findByTestId('edit-asset-asset-self');
    fireEvent.click(editBtn);

    expect(await screen.findByTestId('asset-edit-page')).toBeInTheDocument();
  });
});

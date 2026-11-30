/**
 * Focused Unit & Integration Tests for MaintOps AM-4D.2:
 * Asset Export Modal, Bulk Asset Upload Wizard, API helpers, and Asset Master integration.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { AssetListPage } from '@/features/assets/pages/AssetListPage';
import { AssetImportPage } from '@/features/assets/pages/AssetImportPage';
import { AssetExportModal } from '@/features/assets/components/dialogs/AssetExportModal';
import { AssetImportWizard } from '@/features/assets/components/import/AssetImportWizard';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import {
  buildAssetExportPayload,
  extractContentDispositionFilename,
  parseExportImportError,
} from '@/features/assets/utils/asset-export-import.utils';
import { assetsApi } from '@/lib/api/assets.api';
import { locationsApi } from '@/lib/api/locations.api';
import { departmentsApi } from '@/lib/api/departments.api';
import { useAuthStore } from '@/store/auth.store';
import type {
  AssetCategory,
  AssetImportCommitResponse,
  AssetImportValidationResponse,
  AssetListItem,
  AssetListParams,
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

// ── Fixtures ─────────────────────────────────────────────────────────────────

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
    has_children: false,
    children: [],
  },
];

const mockDepartments: Department[] = [
  {
    id: 'dept-1',
    organization_id: 'org-1',
    department_code: 'MNT',
    name: 'Maintenance',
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
    name: 'Primary Air Compressor #1',
    category: { id: 'cat-1', name: 'Compressors & Pneumatics' },
    asset_level: 'EQUIPMENT',
    status: 'ACTIVE',
    criticality_rating: 'HIGH',
    location: { id: 'loc-plant-a', location_code: 'PLT-A', name: 'Plant A' },
    department: { id: 'dept-1', name: 'Maintenance' },
    parent: null,
    manufacturer: 'Ingersoll Rand',
    model: 'Nirvana 75kW',
    serial_number: 'IR-1001',
    is_archived: false,
    created_at: '2026-03-01T10:00:00Z',
    updated_at: '2026-03-01T10:00:00Z',
  },
  {
    id: 'asset-2',
    organization_id: 'org-1',
    asset_code: 'ASSET-000002',
    name: 'Secondary Air Compressor #2',
    category: null,
    asset_level: 'EQUIPMENT',
    status: 'UNDER_MAINTENANCE',
    criticality_rating: 'MEDIUM',
    location: null,
    department: null,
    parent: null,
    manufacturer: 'Atlas Copco',
    model: 'GA-55',
    serial_number: 'AC-2002',
    is_archived: false,
    created_at: '2026-03-02T10:00:00Z',
    updated_at: '2026-03-02T10:00:00Z',
  },
];

const mockListResponse: PaginatedAssetListResponse = {
  items: mockAssets,
  total: 120,
  page: 1,
  page_size: 50,
  total_pages: 3,
};

const mockSummaryResponse: AssetSummary = {
  total_assets: 120,
  active_assets: 100,
  inactive_assets: 5,
  under_maintenance_assets: 10,
  decommissioned_assets: 5,
  archived_assets: 4,
  unassigned_category_assets: 8,
  criticality_distribution: {
    LOW: 20,
    MEDIUM: 50,
    HIGH: 35,
    CRITICAL: 10,
    UNASSIGNED: 5,
  },
};

const VALID_TOKEN_SECRET = 'signed-payload-abc.hmac-sig-xyz';

const mockCleanValidationResponse: AssetImportValidationResponse = {
  filename: 'assets.csv',
  file_checksum: 'sha256-clean-123',
  source_format: 'csv',
  total_rows: 2,
  valid_rows: 2,
  warning_rows: 0,
  error_rows: 0,
  can_commit: true,
  validation_token: VALID_TOKEN_SECRET,
  expires_at: '2026-11-30T12:30:00Z',
  rows: [
    {
      row_number: 2,
      status: 'VALID',
      asset_name: 'New Hydraulic Press #1',
      data: {
        name: 'New Hydraulic Press #1',
        status: 'Active',
        asset_level: 'Equipment',
        category_name: 'Production Machinery',
        location_code: 'PLT-A',
      },
      errors: [],
      warnings: [],
    },
    {
      row_number: 3,
      status: 'VALID',
      asset_name: 'New Hydraulic Press #2',
      data: {
        name: 'New Hydraulic Press #2',
        status: 'Active',
        asset_level: 'Equipment',
        category_name: 'Production Machinery',
        location_code: 'PLT-A',
      },
      errors: [],
      warnings: [],
    },
  ],
};

const mockWarningValidationResponse: AssetImportValidationResponse = {
  filename: 'assets_warn.csv',
  file_checksum: 'sha256-warn-456',
  source_format: 'csv',
  total_rows: 1,
  valid_rows: 1,
  warning_rows: 1,
  error_rows: 0,
  can_commit: true,
  validation_token: 'warn-token-123.sig-456',
  expires_at: '2026-11-30T12:30:00Z',
  rows: [
    {
      row_number: 2,
      status: 'WARNING',
      asset_name: 'Duplicate Serial Pump',
      data: { name: 'Duplicate Serial Pump', serial_number: 'SN-DUP-1' },
      errors: [],
      warnings: [
        {
          field: 'Serial Number',
          message: "Serial number 'SN-DUP-1' already exists on another asset.",
          code: 'DUPLICATE_SERIAL_IN_DB',
        },
      ],
    },
  ],
};

const mockErrorValidationResponse: AssetImportValidationResponse = {
  filename: 'assets_err.csv',
  file_checksum: 'sha256-err-789',
  source_format: 'csv',
  total_rows: 2,
  valid_rows: 1,
  warning_rows: 0,
  error_rows: 1,
  can_commit: false,
  validation_token: null,
  expires_at: null,
  rows: [
    {
      row_number: 2,
      status: 'VALID',
      asset_name: 'Valid Conveyor',
      data: { name: 'Valid Conveyor', status: 'Active' },
      errors: [],
      warnings: [],
    },
    {
      row_number: 3,
      status: 'ERROR',
      asset_name: 'Broken Asset',
      data: { name: 'Broken Asset', location_code: 'BAD-LOC' },
      errors: [
        {
          field: 'Location Code',
          message: "Location code 'BAD-LOC' was not found.",
          code: 'LOCATION_NOT_FOUND',
        },
      ],
      warnings: [],
    },
  ],
};

const mockCommitResponse: AssetImportCommitResponse = {
  imported_count: 2,
  asset_codes: ['ASSET-000121', 'ASSET-000122'],
  audit_correlation_id: 'batch-corr-001',
  already_committed: false,
  message: 'Successfully imported 2 assets.',
};

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function setUserPermissions(permissions: string[]) {
  useAuthStore.getState().setSession(
    {
      id: 'user-1',
      user_code: 'USR-0001',
      organization_id: 'org-1',
      full_name: 'Taylor Engineer',
      email: 'taylor@plant.com',
      status: 'ACTIVE',
      roles: ['MANAGER'],
    },
    'access-token-123',
    permissions
  );
}

function renderAssetListPage(initialRoute = '/assets') {
  const client = createTestQueryClient();
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[initialRoute]}>
          <Routes>
            <Route path="/assets" element={<AssetListPage />} />
            <Route
              path="/assets/import"
              element={<ProtectedRoute requiredPermission="assets.create" />}
            >
              <Route index element={<AssetImportPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    ),
  };
}

function renderImportWizard() {
  const client = createTestQueryClient();
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/assets/import']}>
          <Routes>
            <Route path="/assets/import" element={<AssetImportWizard />} />
            <Route path="/assets" element={<div data-testid="assets-directory-target">Assets</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    ),
  };
}

function createFile(name: string, content: string, type = 'text/csv'): File {
  return new File([content], name, { type });
}

describe('MaintOps AM-4D.2: Asset Export & Bulk Upload UI', () => {
  let createObjectURLSpy: ReturnType<typeof vi.fn>;
  let revokeObjectURLSpy: ReturnType<typeof vi.fn>;
  let anchorClickSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearSession();
    window.localStorage.clear();
    window.sessionStorage.clear();

    createObjectURLSpy = vi.fn().mockReturnValue('blob:mock-url');
    revokeObjectURLSpy = vi.fn();
    Object.defineProperty(window.URL, 'createObjectURL', {
      value: createObjectURLSpy,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(window.URL, 'revokeObjectURL', {
      value: revokeObjectURLSpy,
      writable: true,
      configurable: true,
    });
    anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    vi.mocked(assetsApi.listAssets).mockResolvedValue(mockListResponse);
    vi.mocked(assetsApi.getSummary).mockResolvedValue(mockSummaryResponse);
    vi.mocked(assetsApi.listCategories).mockResolvedValue(mockCategories);
    vi.mocked(locationsApi.getLocationTree).mockResolvedValue(mockLocationTree);
    vi.mocked(departmentsApi.listDepartments).mockResolvedValue(mockDepartments);
  });

  afterEach(() => {
    anchorClickSpy.mockRestore();
  });

  // ── 1. Utility & Contract Helpers ─────────────────────────────────────────

  describe('Export/Import Utilities & Contract Mapping', () => {
    it('extracts filename from Content-Disposition (standard and RFC 5987) with safe fallback', () => {
      expect(
        extractContentDispositionFilename(
          'attachment; filename="maintops_assets_export_20261130.csv"',
          'fallback.csv'
        )
      ).toBe('maintops_assets_export_20261130.csv');

      expect(
        extractContentDispositionFilename(
          "attachment; filename*=UTF-8''plant%20export.xlsx",
          'fallback.xlsx'
        )
      ).toBe('plant export.xlsx');

      expect(extractContentDispositionFilename('', 'fallback.csv')).toBe('fallback.csv');
    });

    it('parses JSON errors embedded inside Blob responses (e.g. oversized export)', async () => {
      const jsonText = JSON.stringify({
        error: 'VALIDATION_ERROR',
        message: 'Export exceeds the limit of 5,000 assets (matched 6420). Please narrow your filters.',
        detail: 'EXPORT_LIMIT_EXCEEDED',
      });
      const blob = new Blob([jsonText], { type: 'application/json' });
      // Ensure blob.text exists in jsdom
      if (typeof blob.text !== 'function') {
        Object.defineProperty(blob, 'text', { value: () => Promise.resolve(jsonText) });
      }

      const parsed = await parseExportImportError({
        isAxiosError: true,
        response: { status: 422, data: blob },
      });

      expect(parsed.code).toBe('EXPORT_LIMIT_EXCEEDED');
      expect(parsed.message).toContain('Export exceeds the limit of 5,000 assets');
    });

    it('builds exact filter-preserving payloads for selected, all_matching, and current_page scopes', () => {
      const listParams: AssetListParams = {
        search: 'Compressor',
        status: 'ACTIVE',
        is_category_unassigned: true,
        location_id: 'loc-plant-a',
        include_descendant_locations: false,
        is_location_unassigned: false,
        is_archived: true,
        include_archived: false,
        sort_by: 'name',
        sort_desc: false,
        page: 2,
        page_size: 25,
      };

      const selectedPayload = buildAssetExportPayload({
        format: 'xlsx',
        scope: 'selected',
        selectedIds: new Set(['asset-1', 'asset-2']),
        listParams,
      });
      expect(selectedPayload).toEqual({
        format: 'xlsx',
        scope: 'selected',
        asset_ids: ['asset-1', 'asset-2'],
      });

      const allMatchingPayload = buildAssetExportPayload({
        format: 'csv',
        scope: 'all_matching',
        selectedIds: new Set(),
        listParams,
      });
      expect(allMatchingPayload).toMatchObject({
        format: 'csv',
        scope: 'all_matching',
        search: 'Compressor',
        status: 'ACTIVE',
        is_category_unassigned: true,
        location_id: 'loc-plant-a',
        include_descendant_locations: false,
        is_location_unassigned: false,
        is_archived: true,
        include_archived: false,
        sort_by: 'name',
        sort_desc: false,
      });
      expect(allMatchingPayload.page).toBeUndefined();

      const currentPagePayload = buildAssetExportPayload({
        format: 'xlsx',
        scope: 'current_page',
        selectedIds: new Set(),
        listParams,
      });
      expect(currentPagePayload).toMatchObject({
        format: 'xlsx',
        scope: 'current_page',
        search: 'Compressor',
        is_archived: true,
        sort_by: 'name',
        sort_desc: false,
        page: 2,
        page_size: 25,
      });
    });
  });

  // ── 2. Permissions & Visibility on Asset Master ───────────────────────────

  describe('Permission-based Visibility', () => {
    it('shows Export but hides Bulk Upload when user has assets.read without assets.create', async () => {
      setUserPermissions(['assets.read', 'locations.read']);
      renderAssetListPage();

      await screen.findByTestId('asset-list-view');
      expect(screen.getByTestId('export-assets-btn')).toBeInTheDocument();
      expect(screen.queryByTestId('bulk-upload-assets-btn')).not.toBeInTheDocument();
    });

    it('shows both Export and Bulk Upload when user has assets.read and assets.create', async () => {
      setUserPermissions(['assets.read', 'assets.create']);
      renderAssetListPage();

      await screen.findByTestId('asset-list-view');
      expect(screen.getByTestId('export-assets-btn')).toBeInTheDocument();
      expect(screen.getByTestId('bulk-upload-assets-btn')).toBeInTheDocument();
    });

    it('hides Export when user lacks assets.read permission', async () => {
      setUserPermissions(['assets.create']);
      renderAssetListPage();

      await screen.findByTestId('asset-master-page');
      expect(screen.queryByTestId('export-assets-btn')).not.toBeInTheDocument();
      expect(screen.getByTestId('bulk-upload-assets-btn')).toBeInTheDocument();
    });
  });

  // ── 3. Asset Export Modal Workflows ───────────────────────────────────────

  describe('Asset Export Modal', () => {
    it('defaults to Export Selected when assets are selected and downloads CSV with server filename', async () => {
      const onClose = vi.fn();
      vi.mocked(assetsApi.exportAssets).mockResolvedValue({
        blob: new Blob(['Asset Code,Asset Name\r\nASSET-000001,Pump'], { type: 'text/csv' }),
        filename: 'maintops_assets_export_selected.csv',
      });

      const client = createTestQueryClient();
      render(
        <QueryClientProvider client={client}>
          <AssetExportModal
            isOpen
            onClose={onClose}
            selectedIds={new Set(['asset-1', 'asset-2'])}
            listParams={{ is_archived: false, include_archived: false, page: 1, page_size: 50 }}
            currentPageCount={2}
            totalMatchingCount={120}
            activeFilterCount={1}
          />
        </QueryClientProvider>
      );

      expect(screen.getByText(/Export Selected Assets \(2\)/)).toBeInTheDocument();
      expect(screen.getByText(/Export All Matching Assets \(120\)/)).toBeInTheDocument();
      expect(screen.queryByTestId('export-scope-option-current_page')).not.toBeInTheDocument();
      expect(
        screen.getByText(/Checkbox selection applies to the current page only/i)
      ).toBeInTheDocument();
      expect(screen.getByTestId('export-scope-radio-selected')).toBeChecked();
      expect(screen.getByTestId('export-format-radio-csv')).toBeChecked();

      fireEvent.click(screen.getByTestId('export-submit-btn'));

      await waitFor(() => {
        expect(assetsApi.exportAssets).toHaveBeenCalledWith({
          format: 'csv',
          scope: 'selected',
          asset_ids: ['asset-1', 'asset-2'],
        });
      });
      expect(createObjectURLSpy).toHaveBeenCalledTimes(1);
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('defaults to All Matching when no selection, supports Current Page and XLSX format', async () => {
      const onClose = vi.fn();
      vi.mocked(assetsApi.exportAssets).mockResolvedValue({
        blob: new Blob(['xlsx-bytes']),
        filename: 'maintops_assets_export.xlsx',
      });

      const listParams: AssetListParams = {
        search: 'Air',
        is_location_unassigned: true,
        is_archived: false,
        include_archived: false,
        sort_by: 'asset_code',
        sort_desc: false,
        page: 3,
        page_size: 20,
      };

      const client = createTestQueryClient();
      render(
        <QueryClientProvider client={client}>
          <AssetExportModal
            isOpen
            onClose={onClose}
            selectedIds={new Set()}
            listParams={listParams}
            currentPageCount={20}
            totalMatchingCount={85}
            activeFilterCount={2}
          />
        </QueryClientProvider>
      );

      expect(screen.getByTestId('export-scope-radio-all_matching')).toBeChecked();
      expect(screen.getByText(/Export Current Page Only \(20\)/)).toBeInTheDocument();

      // Switch to Current Page and XLSX
      fireEvent.click(screen.getByTestId('export-scope-radio-current_page'));
      fireEvent.click(screen.getByTestId('export-format-radio-xlsx'));
      fireEvent.click(screen.getByTestId('export-submit-btn'));

      await waitFor(() => {
        expect(assetsApi.exportAssets).toHaveBeenCalledWith(
          expect.objectContaining({
            format: 'xlsx',
            scope: 'current_page',
            search: 'Air',
            is_location_unassigned: true,
            is_archived: false,
            include_archived: false,
            sort_by: 'asset_code',
            sort_desc: false,
            page: 3,
            page_size: 20,
          })
        );
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('propagates live Asset Master search, archive tab, and filters into All Matching export', async () => {
      setUserPermissions(['assets.read', 'locations.read']);
      vi.mocked(assetsApi.exportAssets).mockResolvedValue({
        blob: new Blob(['csv']),
        filename: 'archived_export.csv',
      });

      renderAssetListPage();
      await screen.findByTestId('asset-list-view');

      // Switch to Archived tab and apply search
      fireEvent.click(screen.getByTestId('tab-archived-assets'));
      const searchInput = screen.getByTestId('asset-search-input');
      fireEvent.change(searchInput, { target: { value: 'Compressor' } });
      fireEvent.submit(searchInput.closest('form')!);

      await waitFor(() => {
        expect(assetsApi.listAssets).toHaveBeenCalledWith(
          expect.objectContaining({ search: 'Compressor', is_archived: true }),
          expect.anything()
        );
      });

      fireEvent.click(screen.getByTestId('export-assets-btn'));
      await screen.findByTestId('asset-export-modal');
      fireEvent.click(screen.getByTestId('export-submit-btn'));

      await waitFor(() => {
        expect(assetsApi.exportAssets).toHaveBeenCalledWith(
          expect.objectContaining({
            format: 'csv',
            scope: 'all_matching',
            search: 'Compressor',
            is_archived: true,
            include_archived: false,
          })
        );
      });
    });

    it('shows loading state, prevents duplicate clicks, and displays oversized export error without closing', async () => {
      const onClose = vi.fn();
      let rejectExport!: (err: unknown) => void;
      vi.mocked(assetsApi.exportAssets).mockImplementation(
        () =>
          new Promise((_, reject) => {
            rejectExport = reject;
          })
      );

      const client = createTestQueryClient();
      render(
        <QueryClientProvider client={client}>
          <AssetExportModal
            isOpen
            onClose={onClose}
            selectedIds={new Set()}
            listParams={{ is_archived: false, include_archived: false, page: 1, page_size: 50 }}
            currentPageCount={50}
            totalMatchingCount={6200}
            activeFilterCount={0}
          />
        </QueryClientProvider>
      );

      expect(screen.getByTestId('export-limit-hint-alert')).toBeInTheDocument();

      const submitBtn = screen.getByTestId('export-submit-btn');
      fireEvent.click(submitBtn);
      fireEvent.click(submitBtn); // duplicate click while loading

      await waitFor(() => {
        expect(submitBtn).toBeDisabled();
      });
      expect(assetsApi.exportAssets).toHaveBeenCalledTimes(1);

      const errJson = JSON.stringify({
        error: 'VALIDATION_ERROR',
        message: 'Export exceeds the limit of 5,000 assets (matched 6200). Please narrow your search or filters.',
        detail: 'EXPORT_LIMIT_EXCEEDED',
      });
      const errBlob = new Blob([errJson], { type: 'application/json' });
      Object.defineProperty(errBlob, 'text', { value: () => Promise.resolve(errJson) });

      rejectExport({
        isAxiosError: true,
        response: { status: 422, data: errBlob },
      });

      const alert = await screen.findByTestId('export-error-alert');
      expect(within(alert).getByText(/Export exceeds the limit of 5,000 assets/i)).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('supports PDF export option with print-ready register note and .pdf download', async () => {
      const onClose = vi.fn();
      vi.mocked(assetsApi.exportAssets).mockResolvedValue({
        blob: new Blob(['%PDF-1.4 mock'], { type: 'application/pdf' }),
        filename: 'maintops_assets_export_20261130_120000.pdf',
      });

      const client = createTestQueryClient();
      render(
        <QueryClientProvider client={client}>
          <AssetExportModal
            isOpen
            onClose={onClose}
            selectedIds={new Set()}
            listParams={{
              search: 'Turbine',
              is_archived: false,
              include_archived: false,
              sort_by: 'asset_code',
              sort_desc: false,
              page: 1,
              page_size: 50,
            }}
            currentPageCount={10}
            totalMatchingCount={10}
            activeFilterCount={1}
          />
        </QueryClientProvider>
      );

      expect(screen.getByTestId('export-format-radio-csv')).toBeInTheDocument();
      expect(screen.getByTestId('export-format-radio-xlsx')).toBeInTheDocument();
      expect(screen.getByTestId('export-format-radio-pdf')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('export-format-radio-pdf'));
      expect(screen.getByTestId('export-pdf-format-note')).toHaveTextContent(
        /print-ready landscape MaintOps Asset Register/i
      );

      fireEvent.click(screen.getByTestId('export-submit-btn'));

      await waitFor(() => {
        expect(assetsApi.exportAssets).toHaveBeenCalledWith(
          expect.objectContaining({
            format: 'pdf',
            scope: 'all_matching',
            search: 'Turbine',
            is_archived: false,
            include_archived: false,
            sort_by: 'asset_code',
            sort_desc: false,
          })
        );
      });
      expect(createObjectURLSpy).toHaveBeenCalledTimes(1);
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  // ── 4. Bulk Asset Upload Page & Wizard Workflows ──────────────────────────

  describe('Bulk Asset Upload Page & Wizard', () => {
    it('renders Location-aligned sub-page layout with column specs toggle and blocks unauthorized access', async () => {
      // 1. User without assets.create is blocked from /assets/import
      setUserPermissions(['assets.read']);
      const { unmount } = renderAssetListPage('/assets/import');
      expect(screen.queryByTestId('asset-import-page')).not.toBeInTheDocument();
      expect(await screen.findByText(/Access Denied|Restricted/i)).toBeInTheDocument();
      unmount();

      // 2. Authorized user sees SubPageContainer header, Back to Assets, stepper, and column guide
      setUserPermissions(['assets.read', 'assets.create']);
      renderAssetListPage('/assets/import');

      expect(await screen.findByTestId('asset-import-page')).toBeInTheDocument();
      expect(screen.getByText('Bulk Asset Upload')).toBeInTheDocument();
      expect(screen.getByText('Back to Assets')).toBeInTheDocument();
      expect(screen.getByTestId('asset-import-wizard')).toBeInTheDocument();
      expect(screen.getByText('1. Select & Upload')).toBeInTheDocument();
      expect(screen.getByText('2. Dry-Run Validation')).toBeInTheDocument();
      expect(screen.getByText('3. Atomic Commit')).toBeInTheDocument();

      // Toggleable canonical column specification guide
      fireEvent.click(screen.getByTestId('toggle-column-specs-btn'));
      expect(screen.getByText('Asset Name')).toBeInTheDocument();
      expect(screen.getByText('Parent Asset Code')).toBeInTheDocument();
    });

    it('downloads all four template variants (Blank/Sample CSV & XLSX)', async () => {
      vi.mocked(assetsApi.downloadImportTemplate).mockImplementation(async (format, sample) => ({
        blob: new Blob(['template']),
        filename: `template_${sample ? 'sample' : 'blank'}.${format}`,
      }));

      renderImportWizard();

      fireEvent.click(screen.getByTestId('download-blank-csv-btn'));
      await waitFor(() => {
        expect(assetsApi.downloadImportTemplate).toHaveBeenCalledWith('csv', false);
      });

      fireEvent.click(screen.getByTestId('download-blank-xlsx-btn'));
      await waitFor(() => {
        expect(assetsApi.downloadImportTemplate).toHaveBeenCalledWith('xlsx', false);
      });

      fireEvent.click(screen.getByTestId('download-sample-csv-btn'));
      await waitFor(() => {
        expect(assetsApi.downloadImportTemplate).toHaveBeenCalledWith('csv', true);
      });

      fireEvent.click(screen.getByTestId('download-sample-xlsx-btn'));
      await waitFor(() => {
        expect(assetsApi.downloadImportTemplate).toHaveBeenCalledWith('xlsx', true);
      });

      expect(anchorClickSpy).toHaveBeenCalledTimes(4);
    });

    it('enforces client-side extension and 5 MB file size guards before allowing validation', async () => {
      renderImportWizard();

      const input = screen.getByTestId('asset-import-file-input');

      // 1. Unsupported extension
      const badExtFile = createFile('notes.txt', 'hello', 'text/plain');
      fireEvent.change(input, { target: { files: [badExtFile] } });
      expect(screen.getByTestId('client-file-error-alert')).toHaveTextContent(
        /Unsupported file format/i
      );
      expect(screen.getByTestId('validate-import-btn')).toBeDisabled();

      // 2. Oversized file (> 5 MB)
      const largeFile = createFile('huge.csv', 'a');
      Object.defineProperty(largeFile, 'size', { value: 5 * 1024 * 1024 + 1024 });
      fireEvent.change(input, { target: { files: [largeFile] } });
      expect(screen.getByTestId('client-file-error-alert')).toHaveTextContent(
        /exceeds the maximum allowed limit of 5 MB/i
      );
      expect(screen.getByTestId('validate-import-btn')).toBeDisabled();

      // 3. Valid CSV enables Validate File without auto-uploading
      const validFile = createFile('valid.csv', 'Asset Name\r\nPump 1\r\n');
      fireEvent.change(input, { target: { files: [validFile] } });
      expect(screen.queryByTestId('client-file-error-alert')).not.toBeInTheDocument();
      expect(screen.getByTestId('selected-import-file-name')).toHaveTextContent('valid.csv');
      expect(screen.getByTestId('validate-import-btn')).not.toBeDisabled();
      expect(assetsApi.validateAssetImport).not.toHaveBeenCalled();
    });

    it('disables commit when blocking validation errors exist and shows row/field diagnostics', async () => {
      vi.mocked(assetsApi.validateAssetImport).mockResolvedValue(mockErrorValidationResponse);

      renderImportWizard();

      const validFile = createFile('errors.csv', 'Asset Name\r\nBroken Asset\r\n');
      fireEvent.change(screen.getByTestId('asset-import-file-input'), {
        target: { files: [validFile] },
      });
      fireEvent.click(screen.getByTestId('validate-import-btn'));

      await screen.findByTestId('validation-blocked-alert');
      expect(screen.getByTestId('summary-total-rows')).toHaveTextContent('2');
      expect(screen.getByTestId('summary-error-rows')).toHaveTextContent('1');
      expect(screen.getByText(/Location code 'BAD-LOC' was not found/i)).toBeInTheDocument();
      expect(screen.getByTestId('proceed-to-commit-btn')).toBeDisabled();
    });

    it('prevents commit when backend returns no validation token even if can_commit is true', async () => {
      vi.mocked(assetsApi.validateAssetImport).mockResolvedValue({
        ...mockCleanValidationResponse,
        validation_token: null,
      });

      renderImportWizard();

      const file = createFile('notoken.csv', 'Asset Name\r\nPump\r\n');
      fireEvent.change(screen.getByTestId('asset-import-file-input'), {
        target: { files: [file] },
      });
      fireEvent.click(screen.getByTestId('validate-import-btn'));

      await screen.findByTestId('validation-missing-token-alert');
      expect(screen.getByTestId('proceed-to-commit-btn')).toBeDisabled();
    });

    it('allows proceeding and committing when warnings exist without blocking errors', async () => {
      vi.mocked(assetsApi.validateAssetImport).mockResolvedValue(mockWarningValidationResponse);
      vi.mocked(assetsApi.commitAssetImport).mockResolvedValue({
        imported_count: 1,
        asset_codes: ['ASSET-000130'],
        audit_correlation_id: 'batch-warn-1',
        already_committed: false,
        message: 'Successfully imported 1 asset.',
      });

      renderImportWizard();

      const file = createFile('warn.csv', 'Asset Name,Serial Number\r\nPump,SN-DUP-1\r\n');
      fireEvent.change(screen.getByTestId('asset-import-file-input'), {
        target: { files: [file] },
      });
      fireEvent.click(screen.getByTestId('validate-import-btn'));

      await screen.findByTestId('validation-warnings-alert');
      expect(screen.getByText(/SN-DUP-1.*already exists/i)).toBeInTheDocument();
      expect(screen.getByTestId('proceed-to-commit-btn')).not.toBeDisabled();

      fireEvent.click(screen.getByTestId('proceed-to-commit-btn'));
      expect(screen.getByTestId('commit-summary-warnings')).toHaveTextContent('1');
      expect(screen.getByTestId('commit-asset-import-btn')).toBeDisabled();

      fireEvent.click(screen.getByTestId('asset-import-confirm-checkbox'));
      fireEvent.click(screen.getByTestId('commit-asset-import-btn'));

      await screen.findByTestId('asset-import-success-screen');
      expect(assetsApi.commitAssetImport).toHaveBeenCalledWith({
        validation_token: 'warn-token-123.sig-456',
      });
      expect(screen.getByText('ASSET-000130')).toBeInTheDocument();
    });

    it('executes full clean import from Asset Master via /assets/import, never exposes raw token, and refreshes queries on return', async () => {
      setUserPermissions(['assets.read', 'assets.create']);
      vi.mocked(assetsApi.validateAssetImport).mockResolvedValue(mockCleanValidationResponse);
      vi.mocked(assetsApi.commitAssetImport).mockResolvedValue(mockCommitResponse);

      renderAssetListPage();
      await screen.findByTestId('asset-list-view');

      const listCallsBefore = vi.mocked(assetsApi.listAssets).mock.calls.length;
      const summaryCallsBefore = vi.mocked(assetsApi.getSummary).mock.calls.length;

      // Navigate to dedicated /assets/import page
      fireEvent.click(screen.getByTestId('bulk-upload-assets-btn'));
      await screen.findByTestId('asset-import-page');

      const file = createFile('assets.csv', 'Asset Name\r\nPress 1\r\nPress 2\r\n');
      fireEvent.change(screen.getByTestId('asset-import-file-input'), {
        target: { files: [file] },
      });
      fireEvent.click(screen.getByTestId('validate-import-btn'));

      await screen.findByTestId('validation-passed-alert');
      // Security invariant: raw token is NEVER rendered in DOM or persisted in browser storage
      expect(document.body.textContent).not.toContain(VALID_TOKEN_SECRET);
      expect(window.localStorage.length).toBe(0);
      expect(window.sessionStorage.length).toBe(0);

      fireEvent.click(screen.getByTestId('proceed-to-commit-btn'));
      fireEvent.click(screen.getByTestId('asset-import-confirm-checkbox'));
      fireEvent.click(screen.getByTestId('commit-asset-import-btn'));

      await screen.findByTestId('asset-import-success-screen');
      expect(screen.getByTestId('imported-assets-count')).toHaveTextContent('2');
      expect(screen.getByTestId('new-commit-badge')).toBeInTheDocument();
      expect(screen.getByText('ASSET-000121')).toBeInTheDocument();
      expect(screen.getByText('ASSET-000122')).toBeInTheDocument();

      // Navigate back to Asset Master and verify invalidated queries refetch fresh data
      fireEvent.click(screen.getByTestId('view-assets-btn'));
      await screen.findByTestId('asset-list-view');

      await waitFor(() => {
        expect(vi.mocked(assetsApi.listAssets).mock.calls.length).toBeGreaterThan(listCallsBefore);
        expect(vi.mocked(assetsApi.getSummary).mock.calls.length).toBeGreaterThan(
          summaryCallsBefore
        );
      });
      expect(screen.queryByTestId('selected-count-badge')).not.toBeInTheDocument();
    });

    it('preserves token on transient network failure and handles already_committed retry as success', async () => {
      vi.mocked(assetsApi.validateAssetImport).mockResolvedValue(mockCleanValidationResponse);
      vi.mocked(assetsApi.commitAssetImport)
        .mockRejectedValueOnce(
          Object.assign(new Error('timeout of 60000ms exceeded'), {
            isAxiosError: true,
            code: 'ECONNABORTED',
          })
        )
        .mockResolvedValueOnce({
          ...mockCommitResponse,
          already_committed: true,
          message: 'This validation token was already committed. Returning original result.',
        });

      renderImportWizard();

      const file = createFile('retry.csv', 'Asset Name\r\nPress 1\r\n');
      fireEvent.change(screen.getByTestId('asset-import-file-input'), {
        target: { files: [file] },
      });
      fireEvent.click(screen.getByTestId('validate-import-btn'));
      await screen.findByTestId('validation-passed-alert');

      fireEvent.click(screen.getByTestId('proceed-to-commit-btn'));
      fireEvent.click(screen.getByTestId('asset-import-confirm-checkbox'));
      fireEvent.click(screen.getByTestId('commit-asset-import-btn'));

      // Transient network error: safe retry banner shown and token preserved
      await screen.findByTestId('commit-retryable-error-alert');
      fireEvent.click(screen.getByTestId('retry-commit-btn'));

      await screen.findByTestId('asset-import-success-screen');
      expect(screen.getByTestId('already-committed-badge')).toBeInTheDocument();
      expect(screen.getByText('ASSET-000121')).toBeInTheDocument();

      // Exact same token was sent on both attempts
      expect(assetsApi.commitAssetImport).toHaveBeenCalledTimes(2);
      expect(assetsApi.commitAssetImport).toHaveBeenNthCalledWith(1, {
        validation_token: VALID_TOKEN_SECRET,
      });
      expect(assetsApi.commitAssetImport).toHaveBeenNthCalledWith(2, {
        validation_token: VALID_TOKEN_SECRET,
      });
    });

    it('clears token and prompts re-upload when backend rejects an expired validation token', async () => {
      vi.mocked(assetsApi.validateAssetImport).mockResolvedValue(mockCleanValidationResponse);
      vi.mocked(assetsApi.commitAssetImport).mockRejectedValue({
        isAxiosError: true,
        response: {
          status: 422,
          data: {
            error: 'VALIDATION_ERROR',
            message: 'Validation token has expired. Please re-validate the file.',
            detail: 'TOKEN_EXPIRED',
          },
        },
      });

      renderImportWizard();

      const file = createFile('expired.csv', 'Asset Name\r\nPress 1\r\n');
      fireEvent.change(screen.getByTestId('asset-import-file-input'), {
        target: { files: [file] },
      });
      fireEvent.click(screen.getByTestId('validate-import-btn'));
      await screen.findByTestId('validation-passed-alert');

      fireEvent.click(screen.getByTestId('proceed-to-commit-btn'));
      fireEvent.click(screen.getByTestId('asset-import-confirm-checkbox'));
      fireEvent.click(screen.getByTestId('commit-asset-import-btn'));

      await screen.findByTestId('commit-token-error-alert');
      expect(screen.getByTestId('commit-asset-import-btn')).toBeDisabled();
      expect(screen.queryByTestId('retry-commit-btn')).not.toBeInTheDocument();

      // Clicking Upload & Validate Again returns cleanly to Step 1 with cleared state
      fireEvent.click(screen.getByTestId('revalidate-after-token-error-btn'));
      expect(screen.getByTestId('asset-import-step-upload')).toBeInTheDocument();
      expect(screen.queryByTestId('selected-import-file-card')).not.toBeInTheDocument();
    });

    it('clears previous validation state and token when replacing the file', async () => {
      vi.mocked(assetsApi.validateAssetImport)
        .mockResolvedValueOnce(mockCleanValidationResponse)
        .mockResolvedValueOnce(mockErrorValidationResponse);

      renderImportWizard();

      // 1. Validate first clean file
      const file1 = createFile('first.csv', 'Asset Name\r\nPump 1\r\n');
      fireEvent.change(screen.getByTestId('asset-import-file-input'), {
        target: { files: [file1] },
      });
      fireEvent.click(screen.getByTestId('validate-import-btn'));
      await screen.findByTestId('validation-passed-alert');

      // 2. Replace file -> returns to Step 1 with cleared selection & validation state
      fireEvent.click(screen.getByTestId('replace-file-btn'));
      expect(screen.getByTestId('asset-import-step-upload')).toBeInTheDocument();
      expect(screen.queryByTestId('selected-import-file-card')).not.toBeInTheDocument();

      // 3. Upload second file (which fails validation) -> cannot commit old token
      const file2 = createFile('second.csv', 'Asset Name\r\nBad Asset\r\n');
      fireEvent.change(screen.getByTestId('asset-import-file-input'), {
        target: { files: [file2] },
      });
      fireEvent.click(screen.getByTestId('validate-import-btn'));
      await screen.findByTestId('validation-blocked-alert');
      expect(screen.getByTestId('proceed-to-commit-btn')).toBeDisabled();
    });
  });
});

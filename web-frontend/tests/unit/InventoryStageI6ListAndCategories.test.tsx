import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { InventoryListPage } from '@/features/inventory/pages/InventoryListPage';
import { AppShell } from '@/layouts/AppShell';
import { inventoryApi } from '@/lib/api/inventory.api';
import { useAuthStore } from '@/store/auth.store';
import type {
  InventorySummary,
  MaterialCategory,
  MaterialListItem,
} from '@/features/inventory/types/inventory.types';

vi.mock('@/lib/api/inventory.api', () => ({
  inventoryApi: {
    getSummary: vi.fn(),
    listMaterials: vi.fn(),
    listCategories: vi.fn(),
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    activateCategory: vi.fn(),
    deactivateCategory: vi.fn(),
    exportMaterialsCsv: vi.fn(),
  },
}));

vi.mock('@/lib/api/auth.api', () => ({
  authApi: { logout: vi.fn().mockResolvedValue({}) },
}));

const MOCK_SUMMARY: InventorySummary = {
  total_materials: 12,
  active_materials: 10,
  inactive_materials: 2,
  critical_materials: 4,
  hazardous_materials: 1,
  total_categories: 3,
  active_categories: 2,
  inactive_categories: 1,
  out_of_stock_materials: 2,
  low_stock_materials: 3,
  below_minimum_materials: 1,
  over_maximum_materials: 1,
  healthy_materials: 5,
};

const MOCK_CATEGORIES: MaterialCategory[] = [
  {
    id: 'cat-1',
    organization_id: 'org-1',
    name: 'Bearings',
    description: 'Industrial radial and thrust bearings',
    is_active: true,
    created_by_user_id: 'usr-1',
    updated_by_user_id: 'usr-1',
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
  {
    id: 'cat-2',
    organization_id: 'org-1',
    name: 'Lubricants',
    description: 'Greases and oils',
    is_active: true,
    created_by_user_id: 'usr-1',
    updated_by_user_id: 'usr-1',
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
];

const MOCK_MATERIALS: MaterialListItem[] = [
  {
    id: 'mat-1',
    organization_id: 'org-1',
    material_code: 'MAT-000001',
    material_name: 'SKF Bearing 6205',
    inventory_type: 'INTERNAL',
    material_type: 'SPARE_PART',
    category: { id: 'cat-1', name: 'Bearings', is_active: true },
    unit_of_measure: { id: 'uom-pcs', code: 'PCS', name: 'Pieces', decimal_precision: 0 },
    on_hand_quantity: '8',
    minimum_quantity: '5',
    maximum_quantity: '30',
    reorder_point: '10',
    safety_stock: '2',
    stock_status: 'LOW_STOCK',
    is_critical: true,
    is_repairable: false,
    is_hazardous: false,
    is_active: true,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
  {
    id: 'mat-2',
    organization_id: 'org-1',
    material_code: 'MAT-000002',
    material_name: 'Synthetic Grease EP2',
    inventory_type: 'EXTERNAL',
    material_type: 'LUBRICANT',
    category: { id: 'cat-2', name: 'Lubricants', is_active: true },
    unit_of_measure: { id: 'uom-kg', code: 'KG', name: 'Kilogram', decimal_precision: 3 },
    on_hand_quantity: '0',
    minimum_quantity: '5',
    maximum_quantity: '25',
    reorder_point: '8',
    safety_stock: '2',
    stock_status: 'OUT_OF_STOCK',
    is_critical: false,
    is_repairable: false,
    is_hazardous: true,
    is_active: true,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
];

const FULL_INVENTORY_PERMISSIONS = [
  'inventory.materials.view',
  'inventory.materials.create',
  'inventory.materials.update',
  'inventory.materials.activate',
  'inventory.materials.deactivate',
  'inventory.materials.manage_relationships',
  'inventory.categories.manage',
  'inventory.stock.view',
  'inventory.stock.receive',
  'inventory.stock.issue',
  'inventory.stock.return',
  'inventory.stock.adjust',
  'inventory.transactions.view',
];

function renderWithProviders(ui: React.ReactElement, initialPath = '/inventory') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Parts Inventory Stage I-6: Main Page, Summary Cards, Filters, Categories & RBAC', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    useAuthStore.getState().setSession(
      {
        id: 'usr-mgr',
        user_code: 'USR-0002',
        email: 'manager@plant.com',
        full_name: 'Plant Manager',
        roles: ['MANAGER'],
        organization_id: 'org-1',
        status: 'ACTIVE',
      },
      'test-token',
      FULL_INVENTORY_PERMISSIONS
    );

    vi.mocked(inventoryApi.getSummary).mockResolvedValue(MOCK_SUMMARY);
    vi.mocked(inventoryApi.listCategories).mockResolvedValue({
      items: MOCK_CATEGORIES,
      total: MOCK_CATEGORIES.length,
      page: 1,
      page_size: 200,
    });
    vi.mocked(inventoryApi.listMaterials).mockResolvedValue({
      items: MOCK_MATERIALS,
      total: 35,
      page: 1,
      page_size: 25,
    });
    vi.mocked(inventoryApi.exportMaterialsCsv).mockResolvedValue(
      new Blob(['material_code,material_name\nMAT-000001,SKF Bearing 6205\n'], {
        type: 'text/csv',
      })
    );
  });

  it('renders main Inventory page, summary cards, card visibility controls, and list/category views', async () => {
    renderWithProviders(<InventoryListPage />);

    expect(screen.getByRole('heading', { name: 'Parts Inventory' })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('inventory-summary-count-total_materials')).toHaveTextContent('12');
    });
    expect(screen.getByTestId('inventory-summary-count-out_of_stock_materials')).toHaveTextContent(
      '2'
    );
    expect(screen.getByTestId('material-row-MAT-000001')).toBeInTheDocument();
    expect(screen.getByTestId('material-row-MAT-000002')).toBeInTheDocument();
    expect(screen.getByTestId('badge-critical-MAT-000001')).toBeInTheDocument();
    expect(screen.getByTestId('badge-hazardous-MAT-000002')).toBeInTheDocument();

    // Summary card visibility selector shows all 13 cards when "Show all" is clicked
    fireEvent.click(screen.getByTestId('inventory-summary-selector-btn'));
    expect(screen.getByTestId('inventory-summary-selector-popover')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('summary-show-all-btn'));
    expect(screen.getByTestId('inventory-summary-count-over_maximum_materials')).toHaveTextContent(
      '1'
    );
    expect(screen.getByTestId('inventory-summary-count-inactive_categories')).toHaveTextContent('1');

    // Toggle to By Category view
    fireEvent.click(screen.getByTestId('view-mode-category-btn'));
    expect(screen.getByTestId('inventory-category-view')).toBeInTheDocument();
    expect(screen.getByTestId('category-group-Bearings')).toBeInTheDocument();
    expect(screen.getByTestId('category-group-Lubricants')).toBeInTheDocument();
  });

  it('applies search, filters, server pagination, and filtered CSV export', async () => {
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:test-export');
    URL.revokeObjectURL = vi.fn();

    renderWithProviders(<InventoryListPage />);

    await waitFor(() => {
      expect(screen.getByTestId('material-row-MAT-000001')).toBeInTheDocument();
    });

    // Search + expand filters + filter by stock status
    fireEvent.change(screen.getByTestId('inventory-search-input'), {
      target: { value: 'Bearing' },
    });
    fireEvent.click(screen.getByTestId('inventory-toggle-filters-btn'));
    fireEvent.change(screen.getByTestId('filter-stock-status-select'), {
      target: { value: 'LOW_STOCK' },
    });

    await waitFor(() => {
      expect(inventoryApi.listMaterials).toHaveBeenLastCalledWith(
        expect.objectContaining({
          search: 'Bearing',
          stock_status: 'LOW_STOCK',
          page: 1,
          page_size: 25,
        }),
        expect.anything()
      );
    });

    // Export passes active filters to backend
    fireEvent.click(screen.getByTestId('inventory-export-btn'));
    await waitFor(() => {
      expect(inventoryApi.exportMaterialsCsv).toHaveBeenCalledWith(
        expect.objectContaining({
          search: 'Bearing',
          stock_status: 'LOW_STOCK',
        })
      );
    });

    // Next page pagination
    fireEvent.click(screen.getByTestId('inventory-next-page-btn'));
    await waitFor(() => {
      expect(inventoryApi.listMaterials).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
        expect.anything()
      );
    });

    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });

  it('shows empty state directing user to create categories when none exist', async () => {
    vi.mocked(inventoryApi.listCategories).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 200,
    });
    vi.mocked(inventoryApi.listMaterials).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 25,
    });

    renderWithProviders(<InventoryListPage />);

    await waitFor(() => {
      expect(screen.getByTestId('inventory-empty-no-categories')).toBeInTheDocument();
    });
    expect(screen.getByTestId('empty-create-category-btn')).toBeInTheDocument();
  });

  it('manages categories (create & deactivate) with zero SAP fields', async () => {
    vi.mocked(inventoryApi.createCategory).mockResolvedValue({
      id: 'cat-3',
      organization_id: 'org-1',
      name: 'Seals',
      description: 'Shaft seals',
      is_active: true,
      created_by_user_id: 'usr-mgr',
      updated_by_user_id: 'usr-mgr',
      created_at: '2026-12-03T10:00:00Z',
      updated_at: '2026-12-03T10:00:00Z',
    });
    vi.mocked(inventoryApi.deactivateCategory).mockResolvedValue({
      ...MOCK_CATEGORIES[0],
      is_active: false,
    });

    renderWithProviders(<InventoryListPage />);
    await waitFor(() => {
      expect(screen.getByTestId('inventory-manage-categories-btn')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('inventory-manage-categories-btn'));
    const modal = await screen.findByTestId('material-category-manager-modal');
    expect(modal).toBeInTheDocument();
    expect(modal.textContent?.toLowerCase()).not.toContain('sap');

    fireEvent.change(screen.getByTestId('category-name-input'), { target: { value: 'Seals' } });
    fireEvent.change(screen.getByTestId('category-description-input'), {
      target: { value: 'Shaft seals' },
    });
    fireEvent.click(screen.getByTestId('category-submit-btn'));

    await waitFor(() => {
      expect(inventoryApi.createCategory).toHaveBeenCalledWith({
        name: 'Seals',
        description: 'Shaft seals',
        is_active: true,
      });
    });

    // Deactivate triggers ConfirmDialog
    fireEvent.click(screen.getByTestId('toggle-category-Bearings'));
    expect(screen.getByTestId('confirm-category-toggle-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'));

    await waitFor(() => {
      expect(inventoryApi.deactivateCategory).toHaveBeenCalledWith('cat-1');
    });
  });

  it('displays active Parts Inventory navigation link in AppShell for both ADMIN and MANAGER', () => {
    for (const role of ['ADMIN', 'MANAGER']) {
      useAuthStore.getState().setSession(
        {
          id: `usr-${role}`,
          user_code: `USR-${role}`,
          email: `${role.toLowerCase()}@plant.com`,
          full_name: `${role} User`,
          roles: [role],
          organization_id: 'org-1',
          status: 'ACTIVE',
        },
        'token',
        FULL_INVENTORY_PERMISSIONS
      );

      const { unmount } = render(
        <MemoryRouter>
          <AppShell />
        </MemoryRouter>
      );
      const links = screen.getAllByRole('link', { name: /parts inventory/i });
      expect(links.length).toBeGreaterThan(0);
      expect(links[0]).toHaveAttribute('href', '/inventory');
      unmount();
    }
  });
});

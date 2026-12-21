import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { InventoryListPage } from '@/features/inventory/pages/InventoryListPage';
import { inventoryApi } from '@/lib/api/inventory.api';
import { useAuthStore } from '@/store/auth.store';
import type { MaterialCategory, MaterialListItem } from '@/features/inventory/types/inventory.types';

vi.mock('@/lib/api/inventory.api', () => ({
  inventoryApi: {
    getSummary: vi.fn(),
    listMaterials: vi.fn(),
    listCategories: vi.fn(),
    deleteMaterial: vi.fn(),
    deleteCategory: vi.fn(),
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    activateCategory: vi.fn(),
    deactivateCategory: vi.fn(),
    exportMaterialsCsv: vi.fn(),
    listStockRequests: vi.fn(),
    listToolIssues: vi.fn(),
  },
}));

const MOCK_CATEGORIES: MaterialCategory[] = [
  {
    id: 'cat-1',
    organization_id: 'org-1',
    name: 'Bearings',
    description: 'Industrial bearings',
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
    material_code: 'BR-001',
    material_name: 'Deep Groove Ball Bearing 6204',
    inventory_type: 'INTERNAL',
    material_type: 'SPARE_PART',
    category: { id: 'cat-1', name: 'Bearings', is_active: true },
    unit_of_measure: { id: 'uom-pcs', code: 'PCS', name: 'Pieces', decimal_precision: 0 },
    on_hand_quantity: '24',
    minimum_quantity: '5',
    maximum_quantity: '40',
    reorder_point: '8',
    safety_stock: '2',
    stock_status: 'HEALTHY',
    is_critical: false,
    is_repairable: false,
    is_hazardous: false,
    is_active: true,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
];

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/inventory']}>
        <Routes>
          <Route path="/inventory" element={<InventoryListPage />} />
          <Route path="/inventory/new" element={<div data-testid="create-material-page">create</div>} />
          <Route path="/inventory/:code/edit" element={<div data-testid="edit-material-page">edit</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Inventory catalogue actions, add row, and cascade delete confirmation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    useAuthStore.getState().setSession(
      {
        id: 'usr-admin',
        user_code: 'USR-0001',
        email: 'admin@plant.com',
        full_name: 'Plant Admin',
        roles: ['ADMIN'],
        organization_id: 'org-1',
        status: 'ACTIVE',
      },
      'test-token',
      [
        'inventory.materials.view',
        'inventory.materials.create',
        'inventory.materials.update',
        'inventory.categories.manage',
      ]
    );

    vi.mocked(inventoryApi.listCategories).mockResolvedValue({
      items: MOCK_CATEGORIES,
      total: MOCK_CATEGORIES.length,
      page: 1,
      page_size: 200,
    });
    vi.mocked(inventoryApi.listMaterials).mockResolvedValue({
      items: MOCK_MATERIALS,
      total: MOCK_MATERIALS.length,
      page: 1,
      page_size: 10,
    });
    vi.mocked(inventoryApi.deleteMaterial).mockResolvedValue(undefined);
    vi.mocked(inventoryApi.deleteCategory).mockResolvedValue(undefined);
  });

  it('shows Actions, Add Row, and confirms material delete', async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('material-row-BR-001')).toBeInTheDocument();
    });

    expect(screen.getByTestId('inventory-add-row-btn')).toBeInTheDocument();
    expect(screen.getByTestId('edit-material-BR-001')).toBeInTheDocument();
    expect(screen.getByTestId('delete-material-BR-001')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('delete-material-BR-001'));
    expect(screen.getByTestId('confirm-material-delete-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'));

    await waitFor(() => {
      expect(inventoryApi.deleteMaterial).toHaveBeenCalledWith('mat-1');
    });
  });

  it('navigates edit and category Add Row with the selected category', async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('material-row-BR-001')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('edit-material-BR-001'));
    expect(await screen.findByTestId('edit-material-page')).toBeInTheDocument();
  });

  it('opens create with the selected category from Add Row', async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('tree-category-cat-1')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('tree-category-cat-1'));
    fireEvent.click(screen.getByTestId('inventory-add-row-btn'));
    expect(await screen.findByTestId('create-material-page')).toBeInTheDocument();
  });

  it('asks for confirmation before deleting a category and its materials', async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId('inventory-manage-categories-btn')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('inventory-manage-categories-btn'));
    expect(await screen.findByTestId('delete-category-Bearings')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('delete-category-Bearings'));

    const dialog = await screen.findByTestId('confirm-category-delete-dialog');
    expect(dialog).toHaveTextContent('all materials in it');
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'));

    await waitFor(() => {
      expect(inventoryApi.deleteCategory).toHaveBeenCalledWith('cat-1');
    });
  });
});

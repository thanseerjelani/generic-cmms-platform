import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { InventoryListPage } from '@/features/inventory/pages/InventoryListPage';
import { inventoryApi } from '@/lib/api/inventory.api';
import { useAuthStore } from '@/store/auth.store';
import type { MaterialListItem } from '@/features/inventory/types/inventory.types';

vi.mock('@/lib/api/inventory.api', () => ({
  inventoryApi: {
    listMaterials: vi.fn(),
    listStockRequests: vi.fn(),
    createStockRequest: vi.fn(),
    approveStockRequest: vi.fn(),
    rejectStockRequest: vi.fn(),
    returnStockRequest: vi.fn(),
    collectStockRequest: vi.fn(),
    reportToolIssue: vi.fn(),
    listToolIssues: vi.fn(),
    acceptToolIssue: vi.fn(),
    rejectToolIssue: vi.fn(),
    listCategories: vi.fn(),
    getSummary: vi.fn().mockResolvedValue({
      total_materials: 2,
      active_materials: 2,
      inactive_materials: 0,
      critical_materials: 0,
      hazardous_materials: 0,
      total_categories: 1,
      active_categories: 1,
      inactive_categories: 0,
      out_of_stock_materials: 1,
      low_stock_materials: 0,
      below_minimum_materials: 0,
      over_maximum_materials: 0,
      healthy_materials: 1,
    }),
    exportMaterialsCsv: vi.fn(),
  },
}));

const TOOLS: MaterialListItem[] = [
  {
    id: 'mat-zero',
    organization_id: 'org-1',
    material_code: 'AP-0',
    material_name: 'Angle Plate',
    inventory_type: 'INTERNAL',
    material_type: 'NON_CONSUMABLE',
    category: { id: 'cat-1', name: 'Tools', is_active: true },
    unit_of_measure: { id: 'uom-pcs', code: 'PCS', name: 'Pieces', decimal_precision: 0 },
    dimensions: null,
    on_hand_quantity: '0',
    minimum_quantity: null,
    maximum_quantity: null,
    reorder_point: null,
    safety_stock: null,
    stock_status: 'OUT_OF_STOCK',
    is_critical: false,
    is_repairable: false,
    is_hazardous: false,
    is_active: true,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
  {
    id: 'mat-one',
    organization_id: 'org-1',
    material_code: 'AM410601',
    material_name: 'Master Cylinder',
    inventory_type: 'INTERNAL',
    material_type: 'NON_CONSUMABLE',
    category: { id: 'cat-1', name: 'Tools', is_active: true },
    unit_of_measure: { id: 'uom-pcs', code: 'PCS', name: 'Pieces', decimal_precision: 0 },
    dimensions: 'Ø 40 × 80',
    on_hand_quantity: '10',
    minimum_quantity: null,
    maximum_quantity: null,
    reorder_point: null,
    safety_stock: null,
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
      <MemoryRouter>
        <InventoryListPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Technician inventory request catalogue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().setSession(
      {
        id: 'usr-tech',
        user_code: 'USR-TECH',
        email: 'tech@plant.com',
        full_name: 'Plant Technician',
        roles: ['TECHNICIAN'],
        organization_id: 'org-1',
        status: 'ACTIVE',
      },
      'test-token',
      ['inventory.materials.view', 'inventory.requests.create']
    );
    vi.mocked(inventoryApi.listMaterials).mockResolvedValue({
      items: TOOLS,
      total: 2,
      page: 1,
      page_size: 10,
    });
    vi.mocked(inventoryApi.listCategories).mockResolvedValue({
      items: [
        {
          id: 'cat-1',
          organization_id: 'org-1',
          name: 'Tools',
          description: null,
          is_active: true,
          created_by_user_id: 'usr-1',
          updated_by_user_id: 'usr-1',
          created_at: '2026-12-01T10:00:00Z',
          updated_at: '2026-12-01T10:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      page_size: 200,
    });
    vi.mocked(inventoryApi.listToolIssues).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 200,
    });
    const technicianRequests: Array<{
      id: string;
      organization_id: string;
      material_id: string;
      material_code: string;
      material_name: string;
      dimensions: string | null;
      requested_by_user_id: string;
      requested_by_name: string;
      quantity: string;
      returned_quantity: string;
      remaining_quantity: string;
      status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'RETURNED';
      reviewed_by_user_id: string | null;
      reviewed_by_name: string | null;
      review_note: string | null;
      created_at: string;
      reviewed_at: string | null;
      available_quantity: string;
    }> = [
        {
          id: 'req-pending',
          organization_id: 'org-1',
          material_id: 'mat-one',
          material_code: 'AM410601',
          material_name: 'Master Cylinder',
          dimensions: 'Ø 40 × 80',
          requested_by_user_id: 'usr-tech',
          requested_by_name: 'Plant Technician',
          quantity: '1',
          returned_quantity: '0',
          remaining_quantity: '1',
          status: 'PENDING',
          reviewed_by_user_id: null,
          reviewed_by_name: null,
          review_note: null,
          created_at: '2026-12-14T10:00:00Z',
          reviewed_at: null,
          available_quantity: '10',
        },
        {
          id: 'req-accepted',
          organization_id: 'org-1',
          material_id: 'mat-zero',
          material_code: 'AP-0',
          material_name: 'Angle Plate',
          dimensions: null,
          requested_by_user_id: 'usr-tech',
          requested_by_name: 'Plant Technician',
          quantity: '1',
          returned_quantity: '0',
          remaining_quantity: '1',
          status: 'APPROVED',
          reviewed_by_user_id: 'usr-admin',
          reviewed_by_name: 'Plant Admin',
          review_note: null,
          created_at: '2026-12-14T09:00:00Z',
          reviewed_at: '2026-12-14T09:30:00Z',
          available_quantity: '0',
        },
    ];
    vi.mocked(inventoryApi.listStockRequests).mockImplementation(async (params = {}) => {
      const items = params.status
        ? technicianRequests.filter((req) => req.status === params.status)
        : technicianRequests;
      return { items, total: items.length, page: 1, page_size: 200 };
    });
    vi.mocked(inventoryApi.createStockRequest).mockResolvedValue({
      id: 'req-1',
      organization_id: 'org-1',
      material_id: 'mat-one',
      material_code: 'AM410601',
      material_name: 'Master Cylinder',
      dimensions: 'Ø 40 × 80',
      requested_by_user_id: 'usr-tech',
      requested_by_name: 'Plant Technician',
      quantity: '3',
      returned_quantity: '0',
      remaining_quantity: '3',
      status: 'PENDING',
      reviewed_by_user_id: null,
      reviewed_by_name: null,
      review_note: null,
      created_at: '2026-12-14T10:00:00Z',
      reviewed_at: null,
      available_quantity: '10',
    });
  });

  it('disables Request when quantity is 0 and allows request when quantity is 1 or more', async () => {
    vi.mocked(inventoryApi.listStockRequests).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 200,
    });
    renderPage();

    expect(await screen.findByTestId('technician-inventory-page')).toBeInTheDocument();
    expect(await screen.findByTestId('inventory-category-tree')).toBeInTheDocument();
    expect(await screen.findByText('Range / Size')).toBeInTheDocument();
    expect(screen.getByText('ID Code')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Request Angle Plate unavailable' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Request Master Cylinder' })).toBeEnabled();

    const requestCard = screen.getByTestId('technician-inventory-request-table');
    expect(requestCard).toContainElement(screen.getByTestId('technician-inventory-table-scroll'));
    expect(requestCard).toContainElement(screen.getByTestId('inventory-pagination-bar'));
    expect(screen.getByTestId('technician-inventory-table-scroll').className).toContain('max-h-[500px]');

    fireEvent.click(screen.getByRole('button', { name: 'Item Description' }));
    const requestRows = screen.getAllByTestId(/technician-request-row-/);
    expect(requestRows[0]).toHaveAttribute('data-testid', 'technician-request-row-AP-0');
    fireEvent.click(screen.getByRole('button', { name: 'Item Description' }));
    expect(screen.getAllByTestId(/technician-request-row-/)[0]).toHaveAttribute(
      'data-testid',
      'technician-request-row-AM410601'
    );
  });

  it('submits a technician quantity request without changing stock until approval', async () => {
    vi.mocked(inventoryApi.listStockRequests).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 200,
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Request Master Cylinder' }));
    fireEvent.change(screen.getByTestId('stock-request-quantity'), { target: { value: '3' } });
    fireEvent.click(screen.getByTestId('stock-request-submit'));

    await waitFor(() => {
      expect(inventoryApi.createStockRequest).toHaveBeenCalledWith({
        material_id: 'mat-one',
        quantity: 3,
        purpose_of_use: null,
      });
    });
  });

  it('shows the available quantity error when the technician requests more than stock', async () => {
    vi.mocked(inventoryApi.listStockRequests).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 200,
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Request Master Cylinder' }));
    fireEvent.change(screen.getByTestId('stock-request-quantity'), { target: { value: '17' } });
    expect(screen.getByTestId('stock-request-quantity-error')).toHaveTextContent(
      'Available quantity: 10. You cannot request more than this.'
    );
    expect(screen.getByTestId('stock-request-submit')).toBeDisabled();
  });

  it('shows reject remarks to the technician', async () => {
    vi.mocked(inventoryApi.listStockRequests).mockResolvedValue({
      items: [
        {
          id: 'req-rejected',
          organization_id: 'org-1',
          material_id: 'mat-one',
          material_code: 'AM410601',
          material_name: 'Master Cylinder',
          dimensions: 'Ø 40 × 80',
          requested_by_user_id: 'usr-tech',
          requested_by_name: 'Plant Technician',
          quantity: '1',
          returned_quantity: '0',
          remaining_quantity: '0',
          status: 'REJECTED',
          reviewed_by_user_id: 'usr-admin',
          reviewed_by_name: 'Plant Admin',
          review_note: 'Wrong size for this job',
          created_at: '2026-12-14T10:00:00Z',
          reviewed_at: '2026-12-14T10:05:00Z',
          available_quantity: '10',
        },
      ],
      total: 1,
      page: 1,
      page_size: 200,
    });
    renderPage();
    fireEvent.click(await screen.findByTestId('inventory-tab-return'));
    expect(await screen.findByTestId('request-remarks-req-rejected')).toHaveTextContent(
      'Wrong size for this job'
    );
  });

  it('enables Return Tool only after the request is accepted', async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId('inventory-tab-return'));
    expect(await screen.findByTestId('return-tool-req-pending')).toBeDisabled();
    expect(screen.getByTestId('return-tool-req-accepted')).toBeEnabled();
    expect(screen.getByText('Accepted')).toBeInTheDocument();
    expect(screen.getAllByText('Pending').length).toBeGreaterThan(0);
    expect(screen.getByTestId('kpi-total-requested')).toHaveTextContent('2');
    expect(screen.getByTestId('kpi-total-collected')).toHaveTextContent('1');
    expect(screen.getByTestId('kpi-to-return')).toHaveTextContent('1');
    expect(screen.getByTestId('kpi-yet-to-collect')).toHaveTextContent('0');
    expect(screen.getByTestId('report-issue-req-accepted')).toBeEnabled();
    expect(screen.getByTestId('report-issue-req-pending')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Range' })).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Request tools from the catalogue/i)
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByTestId('return-status-filter'), { target: { value: 'PENDING' } });
    expect(screen.getByTestId('return-row-req-pending')).toBeInTheDocument();
    expect(screen.queryByTestId('return-row-req-accepted')).not.toBeInTheDocument();
  });

  it('lets a technician return again while collection is still pending', async () => {
    vi.mocked(inventoryApi.listStockRequests).mockResolvedValue({
      items: [
        {
          id: 'req-partial',
          organization_id: 'org-1',
          material_id: 'mat-one',
          material_code: 'AM410601',
          material_name: 'Master Cylinder',
          dimensions: 'Ø 40 × 80',
          purpose_of_use: 'Cutting',
          requested_by_user_id: 'usr-tech',
          requested_by_name: 'Plant Technician',
          quantity: '3',
          returned_quantity: '1',
          collected_quantity: '0',
          pending_return_quantity: '1',
          remaining_quantity: '2',
          status: 'APPROVED',
          reviewed_by_user_id: 'usr-admin',
          reviewed_by_name: 'Plant Admin',
          review_note: null,
          created_at: '2026-12-14T10:00:00Z',
          reviewed_at: '2026-12-14T10:05:00Z',
          available_quantity: '7',
        },
      ],
      total: 1,
      page: 1,
      page_size: 200,
    });
    renderPage();
    fireEvent.click(await screen.findByTestId('inventory-tab-return'));
    expect(await screen.findByTestId('return-tool-req-partial')).toBeEnabled();
    expect(screen.getByTestId('kpi-to-return')).toHaveTextContent('2');
    expect(screen.getByTestId('kpi-yet-to-collect')).toHaveTextContent('1');
    fireEvent.click(screen.getByTestId('return-tool-req-partial'));
    expect(screen.getByTestId('return-tool-remaining')).toHaveTextContent(
      'Remaining quantity: 2. You cannot return more than this.'
    );
  });

  it('opens Report Issue modal and shows Custom Category when Other is selected', async () => {
    vi.mocked(inventoryApi.reportToolIssue).mockResolvedValue({
      id: 'issue-1',
      organization_id: 'org-1',
      stock_request_id: 'req-accepted',
      material_id: 'mat-zero',
      material_code: 'AP-0',
      material_name: 'Angle Plate',
      quantity: '1',
      category: 'Other',
      custom_category: 'Bent tip',
      category_label: 'Bent tip',
      description: null,
      status: 'PENDING',
      reported_by_user_id: 'usr-tech',
      reported_by_name: 'Plant Technician',
      reviewed_by_user_id: null,
      reviewed_by_name: null,
      review_note: null,
      created_at: '2026-12-15T10:00:00Z',
      reviewed_at: null,
      attachments: [],
    });
    vi.mocked(inventoryApi.listToolIssues).mockResolvedValue({
      items: [
        {
          id: 'issue-1',
          organization_id: 'org-1',
          stock_request_id: 'req-accepted',
          material_id: 'mat-zero',
          material_code: 'AP-0',
          material_name: 'Angle Plate',
          quantity: '1',
          category: 'Other',
          custom_category: 'Bent tip',
          category_label: 'Bent tip',
          description: null,
          status: 'PENDING',
          reported_by_user_id: 'usr-tech',
          reported_by_name: 'Plant Technician',
          reviewed_by_user_id: null,
          reviewed_by_name: null,
          review_note: null,
          created_at: '2026-12-15T10:00:00Z',
          reviewed_at: null,
          attachments: [],
        },
      ],
      total: 1,
      page: 1,
      page_size: 200,
    });
    renderPage();
    fireEvent.click(await screen.findByTestId('inventory-tab-return'));
    fireEvent.click(await screen.findByTestId('report-issue-req-accepted'));
    expect(screen.getByTestId('report-issue-modal')).toBeInTheDocument();
    expect(screen.getByTestId('report-issue-tool-name')).toHaveValue('Angle Plate');
    expect(screen.queryByTestId('report-issue-custom-category')).not.toBeInTheDocument();

    fireEvent.change(screen.getByTestId('report-issue-category'), {
      target: { value: 'Other' },
    });
    expect(screen.getByTestId('report-issue-custom-category')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('report-issue-quantity'), { target: { value: '1' } });
    fireEvent.change(screen.getByTestId('report-issue-custom-category'), {
      target: { value: 'Bent tip' },
    });
    expect(screen.getByTestId('report-issue-submit')).toBeEnabled();
    fireEvent.click(screen.getByTestId('report-issue-submit'));

    await waitFor(() => {
      expect(inventoryApi.reportToolIssue).toHaveBeenCalledWith(
        'req-accepted',
        expect.objectContaining({
          quantity: 1,
          category: 'Other',
          customCategory: 'Bent tip',
        })
      );
    });
    expect(await screen.findByTestId('tool-issues-tab')).toBeInTheDocument();
    expect(screen.getByText('Bent tip')).toBeInTheDocument();
  });

  it('opens the return modal and submits quantity without restoring stock immediately', async () => {
    let submitted = false;
    vi.mocked(inventoryApi.listStockRequests).mockImplementation(async () => ({
      items: [
        {
          id: 'req-accepted',
          organization_id: 'org-1',
          material_id: 'mat-zero',
          material_code: 'AP-0',
          material_name: 'Angle Plate',
          dimensions: null,
          purpose_of_use: 'Drawing Verification',
          requested_by_user_id: 'usr-tech',
          requested_by_name: 'Plant Technician',
          quantity: '1',
          returned_quantity: submitted ? '1' : '0',
          collected_quantity: '0',
          pending_return_quantity: submitted ? '1' : '0',
          remaining_quantity: submitted ? '0' : '1',
          status: 'APPROVED',
          reviewed_by_user_id: 'usr-admin',
          reviewed_by_name: 'Plant Admin',
          review_note: null,
          returned_at: submitted ? '2026-12-14T17:06:25Z' : null,
          created_at: '2026-12-14T09:00:00Z',
          reviewed_at: '2026-12-14T09:30:00Z',
          available_quantity: '0',
        },
      ],
      total: 1,
      page: 1,
      page_size: 200,
    }));
    vi.mocked(inventoryApi.returnStockRequest).mockImplementation(async () => {
      submitted = true;
      return {
      id: 'req-accepted',
      organization_id: 'org-1',
      material_id: 'mat-zero',
      material_code: 'AP-0',
      material_name: 'Angle Plate',
      dimensions: null,
      requested_by_user_id: 'usr-tech',
      requested_by_name: 'Plant Technician',
      quantity: '1',
      returned_quantity: '1',
      collected_quantity: '0',
      pending_return_quantity: '1',
      remaining_quantity: '0',
      status: 'APPROVED',
      reviewed_by_user_id: 'usr-admin',
      reviewed_by_name: 'Plant Admin',
      review_note: null,
      created_at: '2026-12-14T09:00:00Z',
      reviewed_at: '2026-12-14T09:30:00Z',
      available_quantity: '0',
      };
    });
    renderPage();
    fireEvent.click(await screen.findByTestId('inventory-tab-return'));
    fireEvent.click(await screen.findByTestId('return-tool-req-accepted'));
    expect(screen.getByTestId('return-tool-modal')).toBeInTheDocument();
    expect(screen.getByTestId('return-tool-name')).toHaveValue('Angle Plate');
    expect(screen.getByTestId('return-tool-remaining')).toHaveTextContent(
      'Remaining quantity: 1. You cannot return more than this.'
    );
    fireEvent.change(screen.getByTestId('return-tool-quantity'), { target: { value: '2' } });
    expect(screen.getByTestId('return-tool-submit')).toBeDisabled();
    fireEvent.change(screen.getByTestId('return-tool-quantity'), { target: { value: '1' } });
    fireEvent.change(screen.getByTestId('return-tool-remarks'), { target: { value: 'Job finished' } });
    fireEvent.click(screen.getByTestId('return-tool-submit'));
    await waitFor(() => {
      expect(inventoryApi.returnStockRequest).toHaveBeenCalledWith('req-accepted', {
        quantity: 1,
        remarks: 'Job finished',
      });
    });
    expect(await screen.findByTestId('tool-return-status-tab')).toBeInTheDocument();
    expect(await screen.findByTestId('tool-return-status-req-accepted')).toBeInTheDocument();
    expect(screen.getByTestId('tool-return-status-label-req-accepted')).toHaveTextContent('PENDING');
    expect(screen.getByTestId('inventory-tab-count-return-status')).toHaveTextContent('1');
    const statusCard = screen.getByTestId('tool-return-status-tab');
    expect(statusCard).toContainElement(screen.getByTestId('tool-return-status-scroll'));
    expect(statusCard).toContainElement(screen.getByTestId('inventory-pagination-bar'));
    expect(screen.getByRole('button', { name: 'Tool Name' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Range' })).not.toBeInTheDocument();
    expect(screen.getAllByTestId('tool-return-status-req-accepted')).toHaveLength(1);
  });
});

describe('Admin inventory request approval', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().setSession(
      {
        id: 'usr-admin',
        user_code: 'USR-ADMIN',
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
        'inventory.requests.review',
      ]
    );
    vi.mocked(inventoryApi.listMaterials).mockResolvedValue({
      items: TOOLS,
      total: 2,
      page: 1,
      page_size: 10,
    });
    vi.mocked(inventoryApi.listCategories).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 200,
    });
    vi.mocked(inventoryApi.listToolIssues).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 200,
    });
    vi.mocked(inventoryApi.listStockRequests).mockResolvedValue({
      items: [
        {
          id: 'req-1',
          organization_id: 'org-1',
          material_id: 'mat-one',
          material_code: 'AM410601',
          material_name: 'Master Cylinder',
          dimensions: 'Ø 40 × 80',
          requested_by_user_id: 'usr-tech',
          requested_by_name: 'Plant Technician',
          quantity: '3',
          returned_quantity: '0',
          remaining_quantity: '3',
          status: 'PENDING',
          reviewed_by_user_id: null,
          reviewed_by_name: null,
          review_note: null,
          created_at: '2026-12-14T10:00:00Z',
          reviewed_at: null,
          available_quantity: '10',
        },
      ],
      total: 1,
      page: 1,
      page_size: 100,
    });
    vi.mocked(inventoryApi.approveStockRequest).mockResolvedValue({
      id: 'req-1',
      organization_id: 'org-1',
      material_id: 'mat-one',
      material_code: 'AM410601',
      material_name: 'Master Cylinder',
      dimensions: 'Ø 40 × 80',
      requested_by_user_id: 'usr-tech',
      requested_by_name: 'Plant Technician',
      quantity: '3',
      returned_quantity: '0',
      remaining_quantity: '0',
      status: 'APPROVED',
      reviewed_by_user_id: 'usr-admin',
      reviewed_by_name: 'Plant Admin',
      review_note: null,
      created_at: '2026-12-14T10:00:00Z',
      reviewed_at: '2026-12-14T10:05:00Z',
      available_quantity: '7',
    });
  });

  it('keeps requested tools on a tab and lets admin approve a pending request', async () => {
    renderPage();
    expect(await screen.findByTestId('parts-inventory-page')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Qty' })).toBeInTheDocument();
    expect(screen.getByTestId('material-qty-AM410601')).toHaveTextContent('10');
    expect(screen.getByTestId('material-qty-AP-0')).toHaveTextContent('0');
    const catalogueCard = screen.getByTestId('inventory-list-table');
    expect(catalogueCard).toContainElement(screen.getByTestId('inventory-table-scroll'));
    expect(catalogueCard).toContainElement(screen.getByTestId('inventory-pagination-bar'));
    expect(screen.getByTestId('inventory-table-scroll').className).toContain('max-h-[500px]');
    fireEvent.click(screen.getByRole('button', { name: 'Material Name' }));
    expect(screen.getAllByTestId(/material-row-/)[0]).toHaveAttribute('data-testid', 'material-row-AP-0');
    expect(screen.queryByTestId('requested-tools-tab')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('inventory-tab-requested'));
    expect(await screen.findByTestId('requested-tools-tab')).toBeInTheDocument();
    fireEvent.click(await screen.findByTestId('approve-request-req-1'));
    expect(screen.getByTestId('confirm-approval-modal')).toBeInTheDocument();
    expect(inventoryApi.approveStockRequest).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('confirm-approval-submit'));
    await waitFor(() => {
      expect(inventoryApi.approveStockRequest).toHaveBeenCalledWith('req-1');
    });
  });

  it('requires remarks before an admin can reject a request', async () => {
    vi.mocked(inventoryApi.rejectStockRequest).mockResolvedValue({
      id: 'req-1',
      organization_id: 'org-1',
      material_id: 'mat-one',
      material_code: 'AM410601',
      material_name: 'Master Cylinder',
      dimensions: 'Ø 40 × 80',
      requested_by_user_id: 'usr-tech',
      requested_by_name: 'Plant Technician',
      quantity: '3',
      returned_quantity: '0',
      remaining_quantity: '0',
      status: 'REJECTED',
      reviewed_by_user_id: 'usr-admin',
      reviewed_by_name: 'Plant Admin',
      review_note: 'Wrong size',
      created_at: '2026-12-14T10:00:00Z',
      reviewed_at: '2026-12-14T10:05:00Z',
      available_quantity: '10',
    });
    renderPage();
    fireEvent.click(await screen.findByTestId('inventory-tab-requested'));
    fireEvent.click(await screen.findByTestId('reject-request-req-1'));
    expect(screen.getByTestId('reject-remarks-submit')).toBeDisabled();
    fireEvent.change(screen.getByTestId('reject-remarks-input'), {
      target: { value: 'Wrong size' },
    });
    fireEvent.click(screen.getByTestId('reject-remarks-submit'));
    await waitFor(() => {
      expect(inventoryApi.rejectStockRequest).toHaveBeenCalledWith('req-1', 'Wrong size');
    });
  });

  it('shows Collect only after a technician return and restores stock after confirmation', async () => {
    vi.mocked(inventoryApi.listStockRequests).mockResolvedValue({
      items: [
        {
          id: 'req-return',
          organization_id: 'org-1',
          material_id: 'mat-one',
          material_code: 'AM410601',
          material_name: 'Master Cylinder',
          dimensions: 'Ø 40 × 80',
          requested_by_user_id: 'usr-tech',
          requested_by_name: 'Plant Technician',
          quantity: '5',
          returned_quantity: '3',
          collected_quantity: '0',
          pending_return_quantity: '3',
          remaining_quantity: '2',
          status: 'APPROVED',
          reviewed_by_user_id: 'usr-admin',
          reviewed_by_name: 'Plant Admin',
          review_note: null,
          return_note: 'Partial return',
          returned_by_name: 'Plant Technician',
          returned_at: '2026-12-14T12:00:00Z',
          collected_by_name: null,
          collected_at: null,
          created_at: '2026-12-14T10:00:00Z',
          reviewed_at: '2026-12-14T10:05:00Z',
          available_quantity: '5',
        },
      ],
      total: 1,
      page: 1,
      page_size: 100,
    });
    vi.mocked(inventoryApi.collectStockRequest).mockResolvedValue({
      id: 'req-return',
      organization_id: 'org-1',
      material_id: 'mat-one',
      material_code: 'AM410601',
      material_name: 'Master Cylinder',
      dimensions: 'Ø 40 × 80',
      requested_by_user_id: 'usr-tech',
      requested_by_name: 'Plant Technician',
      quantity: '5',
      returned_quantity: '3',
      collected_quantity: '3',
      pending_return_quantity: '0',
      remaining_quantity: '2',
      status: 'APPROVED',
      reviewed_by_user_id: 'usr-admin',
      reviewed_by_name: 'Plant Admin',
      review_note: null,
      created_at: '2026-12-14T10:00:00Z',
      reviewed_at: '2026-12-14T10:05:00Z',
      available_quantity: '8',
    });
    renderPage();
    fireEvent.click(await screen.findByTestId('inventory-tab-requested'));
    fireEvent.click(await screen.findByTestId('inventory-tab-returns'));
    expect(screen.getByTestId('inventory-tab-count-returns')).toHaveTextContent('1');
    expect(await screen.findByTestId('collect-request-req-return')).toBeInTheDocument();
    const requestsCard = screen.getByTestId('requested-tools-tab');
    expect(requestsCard).toContainElement(screen.getByTestId('inventory-requests-table-scroll'));
    expect(requestsCard).toContainElement(screen.getByTestId('inventory-pagination-bar'));
    expect(screen.getByRole('button', { name: 'Tool Name' })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('collect-request-req-return'));
    expect(inventoryApi.collectStockRequest).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('confirm-collect-submit'));
    await waitFor(() => {
      expect(inventoryApi.collectStockRequest).toHaveBeenCalledWith('req-return');
    });
  });
});

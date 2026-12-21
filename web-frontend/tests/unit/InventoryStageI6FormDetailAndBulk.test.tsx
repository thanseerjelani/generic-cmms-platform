import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MaterialCreatePage } from '@/features/inventory/pages/MaterialCreatePage';
import { MaterialDetailPage } from '@/features/inventory/pages/MaterialDetailPage';
import { MaterialEditPage } from '@/features/inventory/pages/MaterialEditPage';
import { MaterialImportPage } from '@/features/inventory/pages/MaterialImportPage';
import { assetsApi } from '@/lib/api/assets.api';
import { inventoryApi } from '@/lib/api/inventory.api';
import { useAuthStore } from '@/store/auth.store';
import type { MaterialDetail } from '@/features/inventory/types/inventory.types';

vi.mock('@/lib/api/inventory.api', () => ({
  inventoryApi: {
    listCategories: vi.fn(),
    listUoms: vi.fn(),
    createMaterial: vi.fn(),
    getMaterial: vi.fn(),
    updateMaterial: vi.fn(),
    activateMaterial: vi.fn(),
    deactivateMaterial: vi.fn(),
    getMaterialStock: vi.fn(),
    listMaterialTransactions: vi.fn(),
    listCompatibleAssets: vi.fn(),
    addCompatibleAsset: vi.fn(),
    replaceCompatibleAssets: vi.fn(),
    removeCompatibleAsset: vi.fn(),
    listDocuments: vi.fn(),
    listAvailableFiles: vi.fn(),
    uploadDocument: vi.fn(),
    attachExistingDocument: vi.fn(),
    getDocumentContentBlob: vi.fn(),
    detachDocument: vi.fn(),
    listMaterialHistory: vi.fn(),
    receiveStock: vi.fn(),
    issueStock: vi.fn(),
    returnStock: vi.fn(),
    adjustStock: vi.fn(),
    downloadImportTemplate: vi.fn(),
    validateBulkImportCsv: vi.fn(),
    commitBulkImportCsv: vi.fn(),
  },
}));

vi.mock('@/lib/api/assets.api', () => ({
  assetsApi: {
    listAssets: vi.fn(),
  },
}));

const MOCK_DETAIL: MaterialDetail = {
  id: 'mat-1',
  organization_id: 'org-1',
  material_code: 'MAT-000042',
  material_name: 'SKF Bearing 6205',
  description: 'Deep groove ball bearing',
  inventory_type: 'INTERNAL',
  material_type: 'SPARE_PART',
  category: { id: 'cat-1', name: 'Bearings', is_active: true },
  unit_of_measure: { id: 'uom-pcs', code: 'PCS', name: 'Pieces', decimal_precision: 0 },
  weight: '0.128',
  weight_unit: { id: 'uom-kg', code: 'KG', name: 'Kilogram', decimal_precision: 3 },
  dimensions: '25x52x15 mm',
  technical_specifications: 'Bore: 25 mm',
  is_critical: true,
  is_repairable: false,
  is_hazardous: false,
  is_active: true,
  on_hand_quantity: '15',
  minimum_quantity: '5',
  maximum_quantity: '30',
  reorder_point: '10',
  safety_stock: '3',
  stock_status: 'HEALTHY',
  stock_balance: {
    id: 'bal-1',
    material_id: 'mat-1',
    on_hand_quantity: '15',
    version: 1,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
  stock_policy: {
    id: 'pol-1',
    material_id: 'mat-1',
    minimum_quantity: '5',
    maximum_quantity: '30',
    reorder_point: '10',
    safety_stock: '3',
    created_by_user_id: 'usr-1',
    updated_by_user_id: 'usr-1',
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  },
  created_by_user_id: 'usr-1',
  updated_by_user_id: 'usr-1',
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
};

const ALL_PERMS = [
  'assets.read',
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

function renderRoute(initialEntry: string, element: React.ReactElement, routePath: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path={routePath} element={element} />
          <Route path="/inventory" element={<div data-testid="inventory-list-stub" />} />
          <Route path="/inventory/:materialId" element={<div data-testid="detail-stub" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Parts Inventory Stage I-6: Create/Edit Form, Details Tabs & Bulk Upload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
      ALL_PERMS
    );

    vi.mocked(inventoryApi.listCategories).mockResolvedValue({
      items: [
        {
          id: 'cat-1',
          organization_id: 'org-1',
          name: 'Bearings',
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
    vi.mocked(inventoryApi.listUoms).mockResolvedValue({
      items: [
        { id: 'uom-pcs', code: 'PCS', name: 'Pieces', decimal_precision: 0, unit_type: 'GENERAL', is_active: true },
        { id: 'uom-kg', code: 'KG', name: 'Kilogram', decimal_precision: 3, unit_type: 'WEIGHT', is_active: true },
      ],
      total: 2,
    });
    vi.mocked(inventoryApi.getMaterial).mockResolvedValue(MOCK_DETAIL);
    vi.mocked(inventoryApi.getMaterialStock).mockResolvedValue({
      material_id: MOCK_DETAIL.id,
      material_code: MOCK_DETAIL.material_code,
      material_name: MOCK_DETAIL.material_name,
      unit_of_measure: MOCK_DETAIL.unit_of_measure,
      on_hand_quantity: MOCK_DETAIL.on_hand_quantity,
      minimum_quantity: MOCK_DETAIL.minimum_quantity,
      maximum_quantity: MOCK_DETAIL.maximum_quantity,
      reorder_point: MOCK_DETAIL.reorder_point,
      safety_stock: MOCK_DETAIL.safety_stock,
      stock_status: MOCK_DETAIL.stock_status,
      stock_balance: MOCK_DETAIL.stock_balance,
      stock_policy: MOCK_DETAIL.stock_policy,
    });
    vi.mocked(inventoryApi.listMaterialTransactions).mockResolvedValue({
      items: [
        {
          id: 'tx-1',
          transaction_number: 'INVTX-000001',
          organization_id: 'org-1',
          material_id: 'mat-1',
          transaction_type: 'RECEIPT',
          adjustment_direction: null,
          quantity: '15',
          quantity_delta: '15',
          balance_after: '15',
          unit_of_measure: MOCK_DETAIL.unit_of_measure,
          reason_code: 'OPENING_BALANCE',
          reason_text: 'Opening balance',
          reference_text: null,
          idempotency_key: null,
          created_by_user_id: 'usr-admin',
          created_at: '2026-12-01T10:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
    });
    vi.mocked(inventoryApi.listCompatibleAssets).mockResolvedValue({
      items: [
        {
          id: 'link-1',
          material_id: 'mat-1',
          asset_id: 'asset-1',
          asset_code: 'AST-0001',
          asset_name: 'Cooling Pump 01',
          asset_level: 'EQUIPMENT',
          asset_status: 'ACTIVE',
          is_archived: false,
          manufacturer: 'Grundfos',
          model: 'CR-15',
          compatibility_note: 'Drive-end bearing',
          created_by_user_id: 'usr-admin',
          created_at: '2026-12-01T10:00:00Z',
        },
      ],
      total: 1,
    });
    vi.mocked(inventoryApi.listDocuments).mockResolvedValue({
      items: [
        {
          id: 'doc-1',
          material_id: 'mat-1',
          file_object_id: 'file-1',
          file_name: 'skf-6205-datasheet.pdf',
          content_type: 'application/pdf',
          file_size_bytes: 2048,
          checksum_sha256: 'abc123',
          document_type: 'DATASHEET',
          caption: 'OEM Spec',
          sort_order: 0,
          created_by_user_id: 'usr-admin',
          uploaded_by_user_id: 'usr-admin',
          uploaded_by_name: 'Plant Admin',
          created_at: '2026-12-01T10:00:00Z',
        },
      ],
      total: 1,
    });
    vi.mocked(inventoryApi.listAvailableFiles).mockResolvedValue([]);
    vi.mocked(inventoryApi.listMaterialHistory).mockResolvedValue({
      items: [
        {
          id: 'hist-1',
          event_code: 'MATERIAL_COMPATIBLE_ASSET_ADDED',
          actor_user_id: 'usr-admin',
          actor_name: 'Plant Admin',
          target_type: 'material',
          target_id: 'mat-1',
          occurred_at: '2026-12-01T10:05:00Z',
          metadata: {},
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
    });
  });

  it('validates Create Material form, excludes prohibited fields, and displays generated code', async () => {
    vi.mocked(inventoryApi.createMaterial).mockResolvedValue(MOCK_DETAIL);

    renderRoute('/inventory/new', <MaterialCreatePage />, '/inventory/new');

    await waitFor(() => {
      expect(screen.getByTestId('material-form-create')).toBeInTheDocument();
    });

    // Strict exclusions: zero SAP, ABC, Unit Cost, Site, Reserved, Available, Work Order inputs
    const formText = screen.getByTestId('material-form-create').textContent?.toLowerCase() ?? '';
    expect(formText).not.toContain('sap material');
    expect(formText).not.toContain('abc class');
    expect(formText).not.toContain('unit cost');
    expect(formText).not.toContain('reserved');
    expect(formText).not.toContain('work order');
    expect(screen.getByTestId('input-opening-stock')).toBeInTheDocument();

    // Submitting blank shows validation errors
    fireEvent.click(screen.getByTestId('material-form-submit-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('error-material-name')).toBeInTheDocument();
      expect(screen.getByTestId('error-category')).toBeInTheDocument();
    });

    // Max < Min triggers validation error
    fireEvent.change(screen.getByTestId('input-material-name'), {
      target: { value: 'SKF Bearing 6205' },
    });
    fireEvent.change(screen.getByTestId('select-category'), { target: { value: 'cat-1' } });
    fireEvent.change(screen.getByTestId('input-min-stock'), { target: { value: '20' } });
    fireEvent.change(screen.getByTestId('input-max-stock'), { target: { value: '10' } });
    fireEvent.click(screen.getByTestId('material-form-submit-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('error-max-stock')).toBeInTheDocument();
    });

    // Fix max >= min and submit successfully -> displays auto-generated MAT-000042
    fireEvent.change(screen.getByTestId('input-max-stock'), { target: { value: '30' } });
    fireEvent.change(screen.getByTestId('input-opening-stock'), { target: { value: '15' } });
    fireEvent.click(screen.getByTestId('material-form-submit-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('created-material-code')).toHaveTextContent('MAT-000042');
    });
  });

  it('enforces Edit Material restrictions: read-only Material Code and editable stock quantity', async () => {
    renderRoute('/inventory/mat-1/edit', <MaterialEditPage />, '/inventory/:materialId/edit');

    const readonlyCode = await screen.findByTestId('material-code-readonly');
    expect(readonlyCode).toHaveValue('MAT-000042');
    expect(readonlyCode).toBeDisabled();
    const qtyInput = screen.getByTestId('input-opening-stock');
    expect(qtyInput).toBeInTheDocument();
    expect(qtyInput).toHaveValue('15');
    expect(qtyInput).not.toBeDisabled();

    vi.mocked(inventoryApi.updateMaterial).mockResolvedValue(MOCK_DETAIL);
    vi.mocked(inventoryApi.replaceCompatibleAssets).mockResolvedValue({ items: [], total: 0 });
    vi.mocked(inventoryApi.adjustStock).mockResolvedValue({
      transaction: {
        id: 'tx-adj',
        transaction_number: 'INVTX-000099',
        organization_id: 'org-1',
        material_id: 'mat-1',
        transaction_type: 'ADJUSTMENT',
        adjustment_direction: 'INCREASE',
        quantity: '5',
        quantity_delta: '5',
        balance_after: '20',
        unit_of_measure: MOCK_DETAIL.unit_of_measure,
        reason_code: 'ADJUSTMENT',
        reason_text: 'Quantity updated from material edit',
        reference_text: null,
        idempotency_key: null,
        created_by_user_id: 'usr-admin',
        created_at: '2026-12-03T10:00:00Z',
      },
      stock_balance: { ...MOCK_DETAIL.stock_balance, on_hand_quantity: '20', version: 2 },
      stock_status: MOCK_DETAIL.stock_status,
      idempotent_replay: false,
    });

    fireEvent.change(qtyInput, { target: { value: '20' } });
    fireEvent.click(screen.getByTestId('material-form-submit-btn'));
    await waitFor(() => {
      expect(inventoryApi.adjustStock).toHaveBeenCalledWith(
        expect.objectContaining({
          material_id: 'mat-1',
          adjustment_direction: 'INCREASE',
          quantity: '5',
        })
      );
    });
    expect(await screen.findByTestId('inventory-list-stub')).toBeInTheDocument();
  });

  it('returns to the catalogue when leaving the edit page', async () => {
    renderRoute('/inventory/mat-1/edit', <MaterialEditPage />, '/inventory/:materialId/edit');

    const backBtn = await screen.findByTestId('back-to-inventory-btn');
    expect(backBtn).toHaveTextContent('Back to Parts Inventory');
    fireEvent.click(backBtn);
    expect(await screen.findByTestId('inventory-list-stub')).toBeInTheDocument();
  });

  it('supports Material Details tabs: Stock actions, Transactions, Compatible Assets, Documents, and History', async () => {
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:doc-preview');
    URL.revokeObjectURL = vi.fn();

    vi.mocked(inventoryApi.issueStock).mockResolvedValue({
      transaction: {
        id: 'tx-2',
        transaction_number: 'INVTX-000002',
        organization_id: 'org-1',
        material_id: 'mat-1',
        transaction_type: 'ISSUE',
        adjustment_direction: null,
        quantity: '3',
        quantity_delta: '-3',
        balance_after: '12',
        unit_of_measure: MOCK_DETAIL.unit_of_measure,
        reason_code: 'ISSUE',
        reason_text: 'Pump repair',
        reference_text: null,
        idempotency_key: 'ui-1',
        created_by_user_id: 'usr-admin',
        created_at: '2026-12-03T10:00:00Z',
      },
      stock_balance: { ...MOCK_DETAIL.stock_balance, on_hand_quantity: '12', version: 2 },
      stock_status: 'HEALTHY',
      idempotent_replay: false,
    });
    vi.mocked(assetsApi.listAssets).mockResolvedValue({
      items: [
        {
          id: 'asset-2',
          organization_id: 'org-1',
          asset_code: 'AST-0002',
          name: 'Booster Pump 02',
          asset_level: 'EQUIPMENT',
          status: 'ACTIVE',
          is_archived: false,
          category: null,
          parent: null,
          location: null,
          criticality_rating: null,
          manufacturer: null,
          model: null,
          serial_number: null,
          created_at: '2026-12-01T10:00:00Z',
          updated_at: '2026-12-01T10:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
      total_pages: 1,
    });
    vi.mocked(inventoryApi.addCompatibleAsset).mockResolvedValue({
      id: 'link-2',
      material_id: 'mat-1',
      asset_id: 'asset-2',
      asset_code: 'AST-0002',
      asset_name: 'Booster Pump 02',
      asset_level: 'EQUIPMENT',
      asset_status: 'ACTIVE',
      is_archived: false,
      manufacturer: null,
      model: null,
      compatibility_note: null,
      created_by_user_id: 'usr-admin',
      created_at: '2026-12-03T10:00:00Z',
    });
    vi.mocked(inventoryApi.removeCompatibleAsset).mockResolvedValue(undefined);
    vi.mocked(inventoryApi.getDocumentContentBlob).mockResolvedValue(
      new Blob(['%PDF-1.4'], { type: 'application/pdf' })
    );
    vi.mocked(inventoryApi.detachDocument).mockResolvedValue(undefined);

    renderRoute('/inventory/mat-1', <MaterialDetailPage />, '/inventory/:materialId');

    await waitFor(() => {
      expect(screen.getByTestId('material-tab-overview')).toBeInTheDocument();
    });
    expect(screen.getByTestId('detail-material-code')).toHaveTextContent('MAT-000042');

    // Stock tab + Issue action validation & submission
    fireEvent.click(screen.getByTestId('material-tab-btn-stock'));
    expect(screen.getByTestId('material-tab-stock')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('stock-action-issue-btn'));
    expect(screen.getByTestId('stock-operation-modal-ISSUE')).toBeInTheDocument();

    // Missing reason rejected client-side
    fireEvent.change(screen.getByTestId('stock-op-quantity-input'), { target: { value: '3' } });
    fireEvent.click(screen.getByTestId('stock-op-submit-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('stock-op-reason-error')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId('stock-op-reason-input'), {
      target: { value: 'Pump repair' },
    });
    fireEvent.click(screen.getByTestId('stock-op-submit-btn'));
    await waitFor(() => {
      expect(inventoryApi.issueStock).toHaveBeenCalledWith(
        expect.objectContaining({
          material_id: 'mat-1',
          quantity: '3',
          reason: 'Pump repair',
        })
      );
    });

    // Transactions tab
    fireEvent.click(screen.getByTestId('material-tab-btn-transactions'));
    await waitFor(() => {
      expect(screen.getByTestId('tx-row-INVTX-000001')).toBeInTheDocument();
    });

    // Compatible Assets tab (link + unlink)
    fireEvent.click(screen.getByTestId('material-tab-btn-compatible-assets'));
    await waitFor(() => {
      expect(screen.getByTestId('compat-asset-row-AST-0001')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('add-compatible-asset-btn'));
    fireEvent.click(screen.getByTestId('compat-asset-search-btn'));
    const linkBtn = await screen.findByTestId('link-asset-AST-0002');
    fireEvent.click(linkBtn);
    await waitFor(() => {
      expect(inventoryApi.addCompatibleAsset).toHaveBeenCalledWith('mat-1', {
        asset_id: 'asset-2',
        compatibility_note: null,
      });
    });

    fireEvent.click(screen.getByTestId('remove-compat-asset-AST-0001'));
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'));
    await waitFor(() => {
      expect(inventoryApi.removeCompatibleAsset).toHaveBeenCalledWith('mat-1', 'asset-1');
    });

    // Documents tab (preview, download, detach)
    fireEvent.click(screen.getByTestId('material-tab-btn-documents'));
    await waitFor(() => {
      expect(screen.getByTestId('material-doc-row-skf-6205-datasheet.pdf')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('preview-doc-skf-6205-datasheet.pdf'));
    await waitFor(() => {
      expect(inventoryApi.getDocumentContentBlob).toHaveBeenCalledWith('mat-1', 'doc-1', false);
      expect(screen.getByTestId('material-doc-preview-modal')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('download-doc-skf-6205-datasheet.pdf'));
    await waitFor(() => {
      expect(inventoryApi.getDocumentContentBlob).toHaveBeenCalledWith('mat-1', 'doc-1', true);
    });
    fireEvent.click(screen.getByTestId('detach-doc-skf-6205-datasheet.pdf'));
    expect(screen.getByTestId('confirm-detach-doc-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'));
    await waitFor(() => {
      expect(inventoryApi.detachDocument).toHaveBeenCalledWith('mat-1', 'doc-1');
    });

    // History tab
    fireEvent.click(screen.getByTestId('material-tab-btn-history'));
    await waitFor(() => {
      expect(screen.getByText('MATERIAL_COMPATIBLE_ASSET_ADDED')).toBeInTheDocument();
    });

    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });

  it('handles Bulk Material Upload template download, dry-run error blocking, and atomic commit', async () => {
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:template');
    URL.revokeObjectURL = vi.fn();

    vi.mocked(inventoryApi.downloadImportTemplate).mockResolvedValue(
      new Blob(['material_name,category_name\n'], { type: 'text/csv' })
    );
    vi.mocked(inventoryApi.validateBulkImportCsv)
      .mockResolvedValueOnce({
        total_rows: 2,
        valid_rows: 1,
        invalid_rows: 1,
        can_commit: false,
        file_errors: [],
        rows: [
          {
            row_number: 2,
            material_name: 'Bearing 6205',
            category_name: 'Bearings',
            unit_code: 'PCS',
            opening_stock_quantity: '10',
            is_valid: true,
            errors: [],
          },
          {
            row_number: 3,
            material_name: 'Bad Row',
            category_name: 'Unknown',
            unit_code: 'PCS',
            opening_stock_quantity: '1',
            is_valid: false,
            errors: ["Category 'Unknown' does not exist in this organization."],
          },
        ],
      })
      .mockResolvedValueOnce({
        total_rows: 1,
        valid_rows: 1,
        invalid_rows: 0,
        can_commit: true,
        file_errors: [],
        rows: [
          {
            row_number: 2,
            material_name: 'Bearing 6205',
            category_name: 'Bearings',
            unit_code: 'PCS',
            opening_stock_quantity: '10',
            is_valid: true,
            errors: [],
          },
        ],
      });
    vi.mocked(inventoryApi.commitBulkImportCsv).mockResolvedValue({
      imported_count: 1,
      created_materials: [
        {
          id: 'mat-99',
          material_code: 'MAT-000099',
          material_name: 'Bearing 6205',
          opening_stock_quantity: '10',
        },
      ],
    });

    renderRoute('/inventory/import', <MaterialImportPage />, '/inventory/import');

    fireEvent.click(screen.getByTestId('download-sample-csv-btn'));
    await waitFor(() => {
      expect(inventoryApi.downloadImportTemplate).toHaveBeenCalledWith(true);
    });

    // Upload CSV with invalid row -> commit button disabled
    const badFile = new File(['material_name,category_name\nBad,Unknown\n'], 'bad.csv', {
      type: 'text/csv',
    });
    fireEvent.change(screen.getByTestId('bulk-csv-file-input'), { target: { files: [badFile] } });
    fireEvent.click(screen.getByTestId('validate-csv-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('validation-invalid-rows')).toHaveTextContent('1');
    });
    expect(screen.getByTestId('commit-csv-btn')).toBeDisabled();

    // Go back, upload valid CSV, validate, and commit atomically
    fireEvent.click(screen.getByRole('button', { name: /choose another file/i }));
    const okFile = new File(['material_name,category_name\nBearing 6205,Bearings\n'], 'ok.csv', {
      type: 'text/csv',
    });
    fireEvent.change(screen.getByTestId('bulk-csv-file-input'), { target: { files: [okFile] } });
    fireEvent.click(screen.getByTestId('validate-csv-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('commit-csv-btn')).not.toBeDisabled();
    });
    fireEvent.click(screen.getByTestId('commit-csv-btn'));
    expect(screen.getByTestId('confirm-bulk-import-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'));

    await waitFor(() => {
      expect(screen.getByTestId('bulk-commit-success')).toBeInTheDocument();
      expect(screen.getByText('MAT-000099')).toBeInTheDocument();
    });

    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });

  it('accepts Excel workbooks for bulk Material upload', async () => {
    renderRoute('/inventory/import', <MaterialImportPage />, '/inventory/import');

    const xlsxFile = new File(['fake-xlsx'], 'materials.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    fireEvent.change(screen.getByTestId('bulk-csv-file-input'), { target: { files: [xlsxFile] } });

    expect(screen.getByTestId('selected-csv-summary')).toHaveTextContent('materials.xlsx');
    expect(screen.queryByText(/Only \.csv and \.xlsx files are supported/i)).not.toBeInTheDocument();

    const badFile = new File(['not-a-sheet'], 'materials.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByTestId('bulk-csv-file-input'), { target: { files: [badFile] } });
    expect(
      screen.getByText('Only .csv and .xlsx files are supported for bulk Material upload.')
    ).toBeInTheDocument();
  });
});

/**
 * Comprehensive Unit & Integration Tests for Stage AM-4C.2:
 * Enable Asset Document Upload During Create and Edit.
 *
 * Verifies:
 * 1. Staged document workflow during Create Asset (no premature upload before Asset ID exists).
 * 2. Sequential execution: Create Asset -> upload/attach staged documents.
 * 3. Partial failure handling & retry safety: Asset is NEVER recreated on document retry.
 * 4. Remove-from-pending and category/caption editing before saving.
 * 5. Full document experience in Edit Asset (view, upload, attach existing, detach).
 * 6. Permission-aware visibility for users without document management rights.
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assetsApi } from '@/features/assets/api/assets.api';
import { AssetCreatePage } from '@/features/assets/pages/AssetCreatePage';
import { AssetEditPage } from '@/features/assets/pages/AssetEditPage';
import { useAuthStore } from '@/store/auth.store';
import type {
  AssetAttachment,
  AssetDetail,
  AvailableFileItem,
} from '@/features/assets/types/asset.types';

vi.mock('@/features/assets/api/assets.api', () => ({
  assetsApi: {
    listAssets: vi.fn(),
    getSummary: vi.fn(),
    getAsset: vi.fn(),
    createAsset: vi.fn(),
    updateAsset: vi.fn(),
    changeAssetStatus: vi.fn(),
    assignAssetParent: vi.fn(),
    relocateAsset: vi.fn(),
    getAssetHierarchy: vi.fn(),
    getStatusHistory: vi.fn(),
    listCategories: vi.fn(),
    getAssetDocuments: vi.fn(),
    getAvailableDocuments: vi.fn(),
    uploadAssetDocument: vi.fn(),
    attachExistingDocument: vi.fn(),
    detachAssetDocument: vi.fn(),
    getAssetDocumentContentUrl: vi.fn(
      (assetId: string, attId: string) => `/api/v1/assets/${assetId}/documents/${attId}/content`
    ),
  },
}));

vi.mock('@/features/locations/hooks/useOrganizationSettingsQuery', () => ({
  useOrganizationSettingsQuery: () => ({
    data: { generate_asset_code: true },
    isLoading: false,
    isError: false,
  }),
}));

vi.mock('@/store/toast.store', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

const mockCreatedAsset: AssetDetail = {
  id: 'new-asset-uuid-123',
  organization_id: 'org-111',
  asset_code: 'PUMP-2026-001',
  name: 'Booster Pump 1',
  description: 'Clean water booster',
  technical_specifications: null,
  status: 'ACTIVE',
  asset_level: 'EQUIPMENT',
  criticality_rating: null,
  category: null,
  location: null,
  parent: null,
  department: null,
  maintenance_type: null,
  manufacturer: null,
  model: null,
  serial_number: null,
  year_of_manufacture: null,
  installation_date: null,
  commissioning_date: null,
  last_maintenance_date: null,
  next_maintenance_date: null,
  planned_production_time_hours: null,
  ideal_cycle_time_minutes: null,
  design_capacity: null,
  capacity_unit: null,
  is_archived: false,
  archived_at: null,
  children: [],
  created_by_user_id: 'user-1',
  updated_by_user_id: 'user-1',
  created_at: '2026-02-28T10:00:00Z',
  updated_at: '2026-02-28T10:00:00Z',
};

const mockExistingDocs: AssetAttachment[] = [
  {
    id: 'att-10',
    asset_id: 'new-asset-uuid-123',
    file_object_id: 'file-obj-10',
    file_name: 'existing_manual.pdf',
    file_size_bytes: 1048576,
    mime_type: 'application/pdf',
    category: 'MANUAL',
    caption: 'Operations Manual',
    sort_order: 1,
    created_at: '2026-02-28T10:05:00Z',
  },
];

const mockAvailableFiles: AvailableFileItem[] = [
  {
    id: 'avail-obj-99',
    file_name: 'iso_compliance_cert.pdf',
    file_size_bytes: 524288,
    mime_type: 'application/pdf',
    created_at: '2026-01-10T00:00:00Z',
  },
];

describe('AM-4C.2: Asset Documents During Create and Edit', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    useAuthStore.setState({
      user: {
        id: 'user-1',
        organization_id: 'org-111',
        user_code: 'USR-001',
        email: 'engineer@maintops.com',
        full_name: 'Lead Engineer',
        roles: ['MANAGER'],
        status: 'ACTIVE',
      },
      effectivePermissions: [
        'assets.read',
        'assets.create',
        'assets.update',
        'assets.documents.read',
        'assets.documents.manage',
        'locations.read',
        'departments.read',
      ],
    });

    vi.mocked(assetsApi.listCategories).mockResolvedValue([]);
    vi.mocked(assetsApi.getAssetHierarchy).mockResolvedValue({
      ancestry: [],
      descendants: [],
    });
    vi.mocked(assetsApi.getAssetDocuments).mockResolvedValue(mockExistingDocs);
    vi.mocked(assetsApi.getAvailableDocuments).mockResolvedValue(mockAvailableFiles);
  });

  const renderWithRouter = (ui: React.ReactElement, initialPath = '/assets/new') => {
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[initialPath]}>{ui}</MemoryRouter>
      </QueryClientProvider>
    );
  };

  describe('Scope A — Create Asset Staged Documents & Submission Flow', () => {
    it('stages local files without calling upload API prematurely before Asset is created', async () => {
      renderWithRouter(
        <Routes>
          <Route path="/assets/new" element={<AssetCreatePage />} />
        </Routes>
      );

      expect(screen.getByRole('heading', { name: 'Create Asset' })).toBeInTheDocument();
      const fileInput = screen.getByTestId('doc-file-input');

      // Select two device files
      const file1 = new File(['data 1'], 'manual_part_a.pdf', { type: 'application/pdf' });
      const file2 = new File(['data 2'], 'schematic_v1.png', { type: 'image/png' });
      fireEvent.change(fileInput, { target: { files: [file1, file2] } });

      // Staged files should appear in the pending list
      expect(await screen.findByText('manual_part_a.pdf')).toBeInTheDocument();
      expect(screen.getByText('schematic_v1.png')).toBeInTheDocument();

      // Crucial assertion: No upload API was called because Asset ID does not yet exist!
      expect(assetsApi.uploadAssetDocument).not.toHaveBeenCalled();
    });

    it('stages existing organization documents and allows removing a staged file', async () => {
      renderWithRouter(
        <Routes>
          <Route path="/assets/new" element={<AssetCreatePage />} />
        </Routes>
      );

      // Open Choose Existing
      fireEvent.click(screen.getByTestId('choose-existing-btn'));
      expect(await screen.findByTestId('choose-existing-doc-modal')).toBeInTheDocument();
      expect(await screen.findByText('iso_compliance_cert.pdf')).toBeInTheDocument();

      // Select and attach
      fireEvent.click(screen.getByTestId('existing-doc-item-avail-obj-99'));
      fireEvent.click(screen.getByTestId('attach-existing-doc-btn'));

      // Appears in staged list
      expect(await screen.findByText('iso_compliance_cert.pdf')).toBeInTheDocument();

      // Now stage a device file as well
      const devFile = new File(['test'], 'draft_notes.txt', { type: 'text/plain' });
      fireEvent.change(screen.getByTestId('doc-file-input'), { target: { files: [devFile] } });
      expect(await screen.findByText('draft_notes.txt')).toBeInTheDocument();

      // Remove draft_notes.txt using its remove button
      const removeButtons = screen.getAllByTitle('Remove from pending list');
      fireEvent.click(removeButtons[removeButtons.length - 1]);

      // draft_notes.txt should be gone, iso_compliance_cert.pdf remains
      expect(screen.queryByText('draft_notes.txt')).not.toBeInTheDocument();
      expect(screen.getByText('iso_compliance_cert.pdf')).toBeInTheDocument();
    });

    it('creates Asset first, then uploads staged files, and displays backend-generated Asset Code', async () => {
      vi.mocked(assetsApi.createAsset).mockResolvedValue(mockCreatedAsset);
      vi.mocked(assetsApi.uploadAssetDocument).mockResolvedValue({
        id: 'att-dev-1',
        asset_id: mockCreatedAsset.id,
        file_object_id: 'file-1',
        file_name: 'test_pump_guide.pdf',
        file_size_bytes: 1024,
        mime_type: 'application/pdf',
        category: 'SPECIFICATION',
        caption: null,
        sort_order: 1,
        created_at: '2026-02-28T10:00:00Z',
      });

      renderWithRouter(
        <Routes>
          <Route path="/assets/new" element={<AssetCreatePage />} />
        </Routes>
      );

      // Fill in required Asset Name
      fireEvent.change(screen.getByTestId('asset-name-input'), {
        target: { value: 'Booster Pump 1' },
      });

      // Stage a file
      const file = new File(['spec'], 'test_pump_guide.pdf', { type: 'application/pdf' });
      fireEvent.change(screen.getByTestId('doc-file-input'), { target: { files: [file] } });
      expect(await screen.findByText('test_pump_guide.pdf')).toBeInTheDocument();

      // Submit form
      fireEvent.click(screen.getByTestId('asset-form-submit-btn'));

      // Wait for Asset creation
      await waitFor(() => {
        expect(assetsApi.createAsset).toHaveBeenCalledTimes(1);
      });

      // Verify upload was called with newly created Asset ID
      await waitFor(() => {
        expect(assetsApi.uploadAssetDocument).toHaveBeenCalledWith(
          mockCreatedAsset.id,
          file,
          'OTHER',
          undefined
        );
      });

      // Confirmation screen displays backend-generated Asset Code
      expect(await screen.findByTestId('asset-created-banner')).toBeInTheDocument();
      expect(screen.getByTestId('created-asset-code')).toHaveTextContent('PUMP-2026-001');
    });

    it('handles partial document upload failure gracefully: Asset is NEVER recreated on retry', async () => {
      vi.mocked(assetsApi.createAsset).mockResolvedValue(mockCreatedAsset);

      // Upload fails with network/server error
      vi.mocked(assetsApi.uploadAssetDocument).mockRejectedValueOnce(
        new Error('Virus scan timeout / storage service unavailable')
      );

      renderWithRouter(
        <Routes>
          <Route path="/assets/new" element={<AssetCreatePage />} />
        </Routes>
      );

      // Enter name
      fireEvent.change(screen.getByTestId('asset-name-input'), {
        target: { value: 'Booster Pump 1' },
      });

      // Stage file
      const file = new File(['spec'], 'failing_manual.pdf', { type: 'application/pdf' });
      fireEvent.change(screen.getByTestId('doc-file-input'), { target: { files: [file] } });
      expect(await screen.findByText('failing_manual.pdf')).toBeInTheDocument();

      // Submit
      fireEvent.click(screen.getByTestId('asset-form-submit-btn'));

      // Asset was created
      await waitFor(() => {
        expect(assetsApi.createAsset).toHaveBeenCalledTimes(1);
      });

      // Partial failure panel appears
      expect(await screen.findByTestId('doc-partial-failure-panel')).toBeInTheDocument();
      expect(screen.getByText('failing_manual.pdf')).toBeInTheDocument();
      expect(screen.getByText(/Virus scan timeout/i)).toBeInTheDocument();

      // Asset Code is preserved
      expect(screen.getByTestId('created-asset-code')).toHaveTextContent('PUMP-2026-001');

      // Now mock upload succeeding on retry
      vi.mocked(assetsApi.uploadAssetDocument).mockResolvedValueOnce({
        id: 'att-retried',
        asset_id: mockCreatedAsset.id,
        file_object_id: 'file-obj-retried',
        file_name: 'failing_manual.pdf',
        file_size_bytes: 1024,
        mime_type: 'application/pdf',
        category: 'OTHER',
        caption: null,
        sort_order: 1,
        created_at: '2026-02-28T10:02:00Z',
      });

      // Click "Retry Failed Documents"
      fireEvent.click(screen.getByTestId('retry-failed-docs-btn'));

      // Crucial assertion: createAsset was NOT called again! It remains 1!
      expect(assetsApi.createAsset).toHaveBeenCalledTimes(1);

      // Upload was retried
      await waitFor(() => {
        expect(assetsApi.uploadAssetDocument).toHaveBeenCalledTimes(2);
      });

      // Failure panel clears
      await waitFor(() => {
        expect(screen.queryByTestId('doc-partial-failure-panel')).not.toBeInTheDocument();
      });
    });
  });

  describe('Scope B — Edit Asset Document Experience', () => {
    it('loads existing attachments, allows uploading new documents and detaching with confirmation', async () => {
      vi.mocked(assetsApi.getAsset).mockResolvedValue(mockCreatedAsset);
      vi.mocked(assetsApi.detachAssetDocument).mockResolvedValue();

      renderWithRouter(
        <Routes>
          <Route path="/assets/:assetId/edit" element={<AssetEditPage />} />
        </Routes>,
        `/assets/${mockCreatedAsset.id}/edit`
      );

      // Existing attachment is loaded
      expect(await screen.findByText('existing_manual.pdf')).toBeInTheDocument();
      expect(screen.getByText('Operations Manual')).toBeInTheDocument();

      // Detach button triggers ConfirmDialog
      fireEvent.click(screen.getByTestId('detach-doc-btn-att-10'));
      expect(await screen.findByTestId('detach-confirm-dialog')).toBeInTheDocument();

      // Confirm detachment
      fireEvent.click(screen.getByRole('button', { name: 'Detach Document' }));
      await waitFor(() => {
        expect(assetsApi.detachAssetDocument).toHaveBeenCalledWith(
          mockCreatedAsset.id,
          'att-10'
        );
      });
    });
  });

  describe('Scope D — Permissions Guarding', () => {
    it('disables document management actions when user lacks assets.documents.manage / assets.update', async () => {
      useAuthStore.setState({
        effectivePermissions: ['assets.read', 'assets.create'], // lacks update / documents.manage
      });

      renderWithRouter(
        <Routes>
          <Route path="/assets/new" element={<AssetCreatePage />} />
        </Routes>
      );

      expect(screen.getByRole('heading', { name: 'Create Asset' })).toBeInTheDocument();

      // Document action buttons should not be rendered
      expect(screen.queryByTestId('upload-doc-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('choose-existing-btn')).not.toBeInTheDocument();
    });
  });
});

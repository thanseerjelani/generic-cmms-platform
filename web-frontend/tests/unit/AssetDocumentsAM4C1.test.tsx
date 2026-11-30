/**
 * Unit & Integration Tests for Asset Documents (Stage AM-4C.1).
 * Verifies document listing, upload, 20MB size rejection, choose existing,
 * inline preview/download links, detach workflow, and RBAC visibility.
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assetsApi } from '@/features/assets/api/assets.api';
import { AssetDocumentsSection } from '@/features/assets/components/details/AssetDocumentsSection';
import { AssetDocumentsCard } from '@/features/assets/components/form/AssetDocumentsCard';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import type { AssetAttachment, AssetDetail, AvailableFileItem } from '@/features/assets/types/asset.types';

vi.mock('@/features/assets/api/assets.api', () => ({
  assetsApi: {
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

vi.mock('@/store/toast.store', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

const mockAsset: AssetDetail = {
  id: 'asset-111',
  organization_id: 'org-111',
  asset_code: 'PUMP-001',
  name: 'Primary Feed Pump',
  description: 'Main pump',
  technical_specifications: null,
  status: 'ACTIVE',
  asset_level: 'EQUIPMENT',
  criticality_rating: 'HIGH',
  category: { id: 'cat-1', name: 'Pumps & Motors' },
  location: null,
  parent: null,
  department: null,
  maintenance_type: 'PREVENTIVE',
  manufacturer: 'Grundfos',
  model: 'CR-15',
  serial_number: 'SN-9988',
  year_of_manufacture: 2021,
  installation_date: '2021-03-01',
  commissioning_date: '2021-03-15',
  last_maintenance_date: null,
  next_maintenance_date: null,
  planned_production_time_hours: null,
  ideal_cycle_time_minutes: null,
  design_capacity: 500,
  capacity_unit: 'GPM',
  is_archived: false,
  archived_at: null,
  children: [],
  created_by_user_id: 'user-admin',
  updated_by_user_id: 'user-admin',
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z',
};

const mockDocs: AssetAttachment[] = [
  {
    id: 'att-1',
    asset_id: 'asset-111',
    file_object_id: 'file-1',
    file_name: 'pump_spec.pdf',
    file_size_bytes: 1048576, // 1 MB
    mime_type: 'application/pdf',
    category: 'SPECIFICATION',
    caption: 'Official datasheet',
    sort_order: 1,
    created_at: '2024-02-01T10:00:00Z',
  },
  {
    id: 'att-2',
    asset_id: 'asset-111',
    file_object_id: 'file-2',
    file_name: 'pump_schematic.png',
    file_size_bytes: 524288, // 512 KB
    mime_type: 'image/png',
    category: 'SCHEMATIC',
    caption: null,
    sort_order: 2,
    created_at: '2024-02-02T11:00:00Z',
  },
];

const mockAvailableFiles: AvailableFileItem[] = [
  {
    id: 'avail-1',
    file_name: 'standard_maintenance_guide.pdf',
    file_size_bytes: 2097152,
    mime_type: 'application/pdf',
    created_at: '2024-01-15T00:00:00Z',
  },
];

describe('Asset Documents Integration (AM-4C.1)', () => {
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
        id: 'user-admin',
        organization_id: 'org-111',
        user_code: 'USR-001',
        email: 'admin@test.com',
        full_name: 'Admin User',
        roles: ['ADMIN'],
        status: 'ACTIVE',
      },
      effectivePermissions: ['assets.read', 'assets.update', 'assets.documents.manage'],
    });

    vi.mocked(assetsApi.getAssetDocuments).mockResolvedValue(mockDocs);
    vi.mocked(assetsApi.getAvailableDocuments).mockResolvedValue(mockAvailableFiles);
  });

  const renderWithClient = (ui: React.ReactElement) => {
    return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
  };

  it('renders attached documents with filenames, sizes, and action links', async () => {
    renderWithClient(<AssetDocumentsSection asset={mockAsset} />);

    expect(await screen.findByText('pump_spec.pdf')).toBeInTheDocument();
    expect(screen.getByText('pump_schematic.png')).toBeInTheDocument();
    expect(screen.getByText('SPECIFICATION')).toBeInTheDocument();
    expect(screen.getByText('SCHEMATIC')).toBeInTheDocument();
    expect(screen.getByText('Official datasheet')).toBeInTheDocument();

    const viewBtn = screen.getByTestId('preview-doc-btn-att-1');
    expect(viewBtn).toHaveAttribute(
      'href',
      '/api/v1/assets/asset-111/documents/att-1/content'
    );
  });

  it('rejects files larger than 20MB client-side with an error toast', async () => {
    renderWithClient(<AssetDocumentsSection asset={mockAsset} />);

    await screen.findByText('pump_spec.pdf');
    const fileInput = screen.getByTestId('doc-file-input');

    // Create a dummy file larger than 20MB (21MB)
    const largeFile = new File(['x'.repeat(100)], 'huge_manual.pdf', { type: 'application/pdf' });
    Object.defineProperty(largeFile, 'size', { value: 21 * 1024 * 1024 });

    fireEvent.change(fileInput, { target: { files: [largeFile] } });

    expect(toast.error).toHaveBeenCalledWith('File size exceeds the 20MB limit.');
    expect(assetsApi.uploadAssetDocument).not.toHaveBeenCalled();
  });

  it('uploads valid files from device and updates list', async () => {
    vi.mocked(assetsApi.uploadAssetDocument).mockResolvedValue({
      id: 'att-3',
      asset_id: 'asset-111',
      file_object_id: 'file-3',
      file_name: 'wiring.pdf',
      file_size_bytes: 1024,
      mime_type: 'application/pdf',
      category: 'OTHER',
      caption: null,
      sort_order: 3,
      created_at: '2024-02-03T00:00:00Z',
    });

    renderWithClient(<AssetDocumentsSection asset={mockAsset} />);

    await screen.findByText('pump_spec.pdf');
    const fileInput = screen.getByTestId('doc-file-input');

    const validFile = new File(['valid content'], 'wiring.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    await waitFor(() => {
      expect(assetsApi.uploadAssetDocument).toHaveBeenCalledWith(
        'asset-111',
        validFile,
        'OTHER',
        undefined
      );
    });
    expect(toast.success).toHaveBeenCalledWith('Uploaded and attached wiring.pdf successfully.');
  });

  it('opens Choose Existing modal and attaches organization file without re-uploading', async () => {
    vi.mocked(assetsApi.attachExistingDocument).mockResolvedValue({
      id: 'att-4',
      asset_id: 'asset-111',
      file_object_id: 'avail-1',
      file_name: 'standard_maintenance_guide.pdf',
      file_size_bytes: 2097152,
      mime_type: 'application/pdf',
      category: 'MANUAL',
      caption: 'Linked manual',
      sort_order: 4,
      created_at: '2024-02-04T00:00:00Z',
    });

    renderWithClient(<AssetDocumentsSection asset={mockAsset} />);

    await screen.findByText('pump_spec.pdf');
    fireEvent.click(screen.getByTestId('choose-existing-btn'));

    expect(await screen.findByTestId('choose-existing-doc-modal')).toBeInTheDocument();
    expect(await screen.findByTestId('existing-doc-item-avail-1')).toBeInTheDocument();
    expect(await screen.findByText('standard_maintenance_guide.pdf')).toBeInTheDocument();

    // Select the file
    fireEvent.click(screen.getByTestId('existing-doc-item-avail-1'));

    // Set category and caption
    fireEvent.change(screen.getByTestId('existing-doc-category-select'), {
      target: { value: 'MANUAL' },
    });
    fireEvent.change(screen.getByTestId('existing-doc-caption-input'), {
      target: { value: 'Linked manual' },
    });

    // Confirm attachment
    fireEvent.click(screen.getByTestId('attach-existing-doc-btn'));

    await waitFor(() => {
      expect(assetsApi.attachExistingDocument).toHaveBeenCalledWith('asset-111', {
        file_object_id: 'avail-1',
        category: 'MANUAL',
        caption: 'Linked manual',
      });
    });
    expect(toast.success).toHaveBeenCalledWith('Document attached successfully.');
  });

  it('detaches document with ConfirmDialog confirmation', async () => {
    vi.mocked(assetsApi.detachAssetDocument).mockResolvedValue();

    renderWithClient(<AssetDocumentsSection asset={mockAsset} />);

    await screen.findByText('pump_spec.pdf');
    fireEvent.click(screen.getByTestId('detach-doc-btn-att-1'));

    // Dialog appears
    expect(await screen.findByTestId('detach-confirm-dialog')).toBeInTheDocument();
    expect(
      screen.getByText(/Are you sure you want to detach "pump_spec.pdf"/)
    ).toBeInTheDocument();

    // Confirm detach
    const confirmBtn = screen.getByRole('button', { name: 'Detach Document' });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(assetsApi.detachAssetDocument).toHaveBeenCalledWith('asset-111', 'att-1');
    });
    expect(toast.success).toHaveBeenCalledWith('Detached pump_spec.pdf from asset.');
  });

  it('hides upload and detach actions for technician without update permissions', async () => {
    useAuthStore.setState({
      effectivePermissions: ['assets.read'], // Missing assets.update / assets.documents.manage
    });

    renderWithClient(<AssetDocumentsSection asset={mockAsset} />);

    await screen.findByText('pump_spec.pdf');
    expect(screen.queryByTestId('upload-doc-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('choose-existing-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('detach-doc-btn-att-1')).not.toBeInTheDocument();

    // View and download links remain accessible for read-authorized users
    expect(screen.getByTestId('preview-doc-btn-att-1')).toBeInTheDocument();
    expect(screen.getByTestId('download-doc-btn-att-1')).toBeInTheDocument();
  });

  it('renders informative message on AssetDocumentsCard in Create mode', () => {
    renderWithClient(<AssetDocumentsCard />);

    expect(screen.getByText('Upload from Device')).toBeInTheDocument();
    expect(screen.getByText('Choose from MaintOps Docs')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Document attachments can be uploaded or linked immediately once the Asset record is created.'
      )
    ).toBeInTheDocument();
    // In AM-4C.2, authorized users can stage uploads directly in Create mode
    expect(screen.getByTestId('upload-doc-btn')).toBeInTheDocument();
  });
});

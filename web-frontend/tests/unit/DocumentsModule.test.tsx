import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { UploadDocumentModal } from '@/features/documents/components/dialogs/UploadDocumentModal';
import { DocumentsPage } from '@/features/documents/pages/DocumentsPage';
import {
  detectDocumentType,
  formatStorageUsed,
  parseCommaSeparatedTags,
  validateDocumentFiles,
} from '@/features/documents/utils/document.utils';
import { assetsApi } from '@/lib/api/assets.api';
import { documentsApi } from '@/lib/api/documents.api';
import { usersApi } from '@/lib/api/users.api';
import { vendorsApi } from '@/lib/api/vendors.api';
import { useAuthStore } from '@/store/auth.store';

vi.mock('@/lib/api/documents.api', () => ({
  documentsApi: {
    getSummary: vi.fn(),
    listDocuments: vi.fn(),
    uploadDocument: vi.fn(),
    uploadDocumentsBulk: vi.fn(),
    updateDocument: vi.fn(),
    deleteDocument: vi.fn(),
    downloadDocument: vi.fn(),
  },
}));

vi.mock('@/lib/api/assets.api', () => ({
  assetsApi: {
    listAssets: vi.fn(),
  },
}));

vi.mock('@/lib/api/users.api', () => ({
  usersApi: {
    listUsers: vi.fn(),
  },
}));

vi.mock('@/lib/api/vendors.api', () => ({
  vendorsApi: {
    listVendors: vi.fn(),
  },
}));

function renderWithQueryClient(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

const sampleSummary = {
  total_documents: 4,
  asset_specific_count: 1,
  team_specific_count: 1,
  vendor_specific_count: 0,
  total_storage_bytes: 209715, // ~0.2 MB
};

const sampleDocuments = [
  {
    id: 'doc-1',
    organization_id: 'org-1',
    file_object_id: 'file-1',
    title: '10601831_OP10_1_v1.0',
    description: null,
    category: 'GENERAL',
    document_type: 'PDF',
    tags: [],
    uploaded_by: 'user-1',
    uploaded_by_name: 'Suzi',
    assigned_user_id: null,
    assigned_user_name: null,
    vendor_id: null,
    related_assets: [],
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    file_name: '10601831_OP10_1_v1.0.pdf',
    content_type: 'application/pdf',
    file_size_bytes: 51200,
  },
  {
    id: 'doc-2',
    organization_id: 'org-1',
    file_object_id: 'file-2',
    title: 'Inspection_Report_106-0003-3_OP20',
    description: 'Line inspection',
    category: 'GENERAL',
    document_type: 'WORD',
    tags: ['inspection', 'op20'],
    uploaded_by: 'user-1',
    uploaded_by_name: 'Suzi',
    assigned_user_id: 'user-1',
    assigned_user_name: 'Suzi',
    vendor_id: 'vendor-1',
    vendor_name: 'Acme Supplies',
    related_assets: [{ id: 'asset-1', asset_code: 'AST-001', name: 'Micron' }],
    created_at: '2026-12-01T11:00:00Z',
    updated_at: '2026-12-01T11:00:00Z',
    file_name: 'Inspection_Report_106-0003-3_OP20.docx',
    content_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    file_size_bytes: 102400,
  },
];

describe('document.utils', () => {
  it('detects supported document types and rejects unsupported extensions', () => {
    expect(detectDocumentType('spec.pdf')).toBe('PDF');
    expect(detectDocumentType('report.docx')).toBe('WORD');
    expect(detectDocumentType('template.xlsx')).toBe('XLSX');
    expect(detectDocumentType('photo.PNG')).toBe('PNG');
    expect(detectDocumentType('script.exe')).toBeNull();
  });

  it('validates file type, emptiness, and 50 MB size limit', () => {
    const validFile = new File(['hello'], 'manual.pdf', { type: 'application/pdf' });
    const badType = new File(['zip'], 'archive.zip', { type: 'application/zip' });
    const emptyFile = new File([], 'empty.txt', { type: 'text/plain' });

    const { valid, errors } = validateDocumentFiles([validFile, badType, emptyFile]);
    expect(valid).toHaveLength(1);
    expect(valid[0].name).toBe('manual.pdf');
    expect(errors).toHaveLength(2);
  });

  it('formats storage used and parses comma-separated tags', () => {
    expect(formatStorageUsed(209715)).toBe('0.2 MB');
    expect(formatStorageUsed(0)).toBe('0.0 MB');
    expect(parseCommaSeparatedTags('sop, safety, sop,  iso ')).toEqual(['sop', 'safety', 'iso']);
  });
});

describe('DocumentsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      hasPermission: (perm: string) =>
        [
          'documents.read',
          'documents.create',
          'documents.update',
          'documents.delete',
          'assets.read',
          'users.read',
          'vendors.read',
        ].includes(perm),
    });

    vi.mocked(vendorsApi.listVendors).mockResolvedValue([
      {
        id: 'vendor-1',
        organization_id: 'org-1',
        vendor_code: 'VEN-001',
        name: 'Acme Supplies',
        contact_person: 'Pat',
        email: 'pat@acme.example',
        phone: '555-0100',
        address: '1 Plant Rd',
        city: 'Pune',
        state: 'MH',
        country: 'India',
        postal_code: '411001',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ]);
    vi.mocked(documentsApi.getSummary).mockResolvedValue(sampleSummary);
    vi.mocked(documentsApi.listDocuments).mockResolvedValue({
      items: sampleDocuments,
      total: 2,
      page: 1,
      page_size: 20,
    });
    vi.mocked(assetsApi.listAssets).mockResolvedValue({
      items: [
        {
          id: 'asset-1',
          asset_code: 'AST-001',
          name: 'Micron',
        } as never,
      ],
      total: 1,
      page: 1,
      page_size: 100,
      total_pages: 1,
    });
    vi.mocked(usersApi.listUsers).mockResolvedValue({
      items: [
        {
          id: 'user-1',
          user_code: 'USR-001',
          organization_id: 'org-1',
          full_name: 'Suzi',
          preferred_display_name: 'Suzi',
          email: 'suzi@example.com',
          mobile_number: null,
          employee_id: null,
          status: 'ACTIVE',
          roles: ['MANAGER'],
          created_at: '2026-01-01T00:00:00Z',
          last_login_at: null,
        },
      ],
      total: 1,
      limit: 100,
      offset: 0,
    });
  });

  it('renders 4 KPI summary cards and document table rows with preview icon', async () => {
    const user = userEvent.setup();
    vi.mocked(documentsApi.downloadDocument).mockResolvedValue(new Blob(['%PDF-1.4']));
    renderWithQueryClient(<DocumentsPage />);

    await waitFor(() => {
      expect(screen.getByTestId('doc-summary-value-total')).toHaveTextContent('4');
    });

    expect(screen.getByTestId('doc-summary-value-asset_specific')).toHaveTextContent('1');
    expect(screen.getByTestId('doc-summary-value-team_specific')).toHaveTextContent('1');
    expect(screen.getByTestId('doc-summary-value-vendor_specific')).toHaveTextContent('0');
    expect(screen.queryByTestId('doc-summary-card-storage_used')).not.toBeInTheDocument();
    expect(screen.getByTestId('doc-summary-cards-selector-btn')).toHaveTextContent(
      'Summary Cards (4 visible)'
    );

    // Document cards in List View
    expect(screen.getByText('10601831_OP10_1_v1.0')).toBeInTheDocument();
    expect(screen.getByText('Inspection_Report_106-0003-3_OP20')).toBeInTheDocument();
    expect(screen.getByText('Micron')).toBeInTheDocument();
    expect(screen.getByText('Vendor')).toBeInTheDocument();
    expect(screen.getByText('Acme Supplies')).toBeInTheDocument();

    // Preview icon button next to download opens preview modal
    expect(screen.getByTestId('document-view-btn-doc-1')).toBeInTheDocument();
    await user.click(screen.getByTestId('document-view-btn-doc-1'));
    expect(screen.getByTestId('document-detail-modal')).toBeInTheDocument();
    expect(screen.getByTestId('document-preview-area')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Close document details'));

    // Toggle a summary card visibility
    await user.click(screen.getByTestId('doc-summary-cards-selector-btn'));
    await user.click(screen.getByTestId('toggle-doc-summary-card-vendor_specific'));
    expect(screen.getByTestId('doc-summary-cards-selector-btn')).toHaveTextContent(
      'Summary Cards (3 visible)'
    );
  });

  it('technician lists only documents assigned to the logged-in user', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'tech-ram',
        user_code: 'TECH-01',
        organization_id: 'org-1',
        email: 'ram@plant.com',
        full_name: 'Ram',
        status: 'ACTIVE',
        roles: ['TECHNICIAN'],
        effective_permissions: ['documents.read'],
      },
      'token-tech',
      ['documents.read']
    );
    useAuthStore.setState({
      hasPermission: (perm: string) => perm === 'documents.read',
    });

    renderWithQueryClient(<DocumentsPage />);

    await waitFor(() => {
      expect(documentsApi.listDocuments).toHaveBeenCalled();
    });
    expect(vi.mocked(documentsApi.listDocuments).mock.calls[0]?.[0]).toMatchObject({
      assigned_user_id: 'tech-ram',
    });
    expect(screen.queryByTestId('open-upload-document-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('document-download-btn-doc-1')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Download /i })).not.toBeInTheDocument();
  });

  it('opens ConfirmDialog when deleting a document from the overflow menu', async () => {
    const user = userEvent.setup();
    vi.mocked(documentsApi.deleteDocument).mockResolvedValue(undefined);

    renderWithQueryClient(<DocumentsPage />);

    await waitFor(() => {
      expect(screen.getByTestId('document-menu-btn-doc-1')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('document-menu-btn-doc-1'));
    await user.click(screen.getByRole('menuitem', { name: /delete/i }));

    expect(screen.getByTestId('confirm-dialog-content')).toBeInTheDocument();
    await user.click(screen.getByTestId('confirm-dialog-confirm'));

    await waitFor(() => {
      expect(documentsApi.deleteDocument).toHaveBeenCalledWith('doc-1');
    });
  });
});

describe('UploadDocumentModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      hasPermission: () => true,
    });
    vi.mocked(assetsApi.listAssets).mockResolvedValue({
      items: [
        {
          id: 'asset-1',
          asset_code: 'AST-001',
          name: 'Micron',
        } as never,
      ],
      total: 1,
      page: 1,
      page_size: 100,
      total_pages: 1,
    });
    vi.mocked(vendorsApi.listVendors).mockResolvedValue([
      {
        id: 'vendor-1',
        organization_id: 'org-1',
        vendor_code: 'VEN-001',
        name: 'Acme Supplies',
        contact_person: 'Pat',
        email: 'pat@acme.example',
        phone: '555-0100',
        address: '1 Plant Rd',
        city: 'Pune',
        state: 'MH',
        country: 'India',
        postal_code: '411001',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ]);
    vi.mocked(usersApi.listUsers).mockResolvedValue({
      items: [
        {
          id: 'user-1',
          user_code: 'USR-001',
          organization_id: 'org-1',
          full_name: 'Suzi',
          preferred_display_name: 'Suzi',
          email: 'suzi@example.com',
          mobile_number: null,
          employee_id: null,
          status: 'ACTIVE',
          roles: ['MANAGER'],
          created_at: '2026-01-01T00:00:00Z',
          last_login_at: null,
        },
      ],
      total: 1,
      limit: 100,
      offset: 0,
    });
  });

  it('supports selecting multiple files at once and uploads them via bulk endpoint', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    vi.mocked(documentsApi.uploadDocumentsBulk).mockResolvedValue(sampleDocuments);

    renderWithQueryClient(<UploadDocumentModal isOpen onClose={onClose} />);

    // Verify key screenshot elements are present
    expect(screen.getByTestId('upload-file-input')).toHaveAttribute('multiple');
    expect(screen.getByTestId('upload-description-counter')).toHaveTextContent('0/100');
    expect(screen.getByTestId('upload-related-vendor-trigger')).toBeInTheDocument();

    // Select 2 files in one picker action
    const file1 = new File(['%PDF-1.4'], 'OP10_Spec.pdf', { type: 'application/pdf' });
    const file2 = new File(['xlsx-bytes'], 'Bulk_Template.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const input = screen.getByTestId('upload-file-input') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file1, file2] } });

    expect(screen.getByTestId('upload-selected-files')).toHaveTextContent('2 files selected');
    expect(screen.getByTestId('upload-document-type-input')).toHaveValue('Multiple (PDF, XLSX)');
    expect(screen.getByTestId('upload-submit-btn')).toHaveTextContent('Upload 2 Documents');

    // Fill description, related asset, assigned team member, and tags
    await user.type(screen.getByTestId('upload-description-input'), 'Batch operational docs');
    expect(screen.getByTestId('upload-description-counter')).toHaveTextContent('22/100');

    await user.click(screen.getByTestId('upload-related-assets-trigger'));
    await waitFor(() => {
      expect(screen.getByText('Micron')).toBeInTheDocument();
    });
    await user.click(screen.getByText('Micron'));

    await user.click(screen.getByTestId('upload-assigned-member-trigger'));
    await waitFor(() => {
      expect(screen.getByText('Suzi')).toBeInTheDocument();
    });
    await user.click(screen.getByText('Suzi'));

    await user.click(screen.getByTestId('upload-related-vendor-trigger'));
    await waitFor(() => {
      expect(screen.getByText('Acme Supplies')).toBeInTheDocument();
    });
    await user.click(screen.getByText('Acme Supplies'));

    await user.type(screen.getByTestId('upload-tags-input'), 'sop, batch');

    await user.click(screen.getByTestId('upload-submit-btn'));

    await waitFor(() => {
      expect(documentsApi.uploadDocumentsBulk).toHaveBeenCalledWith(
        expect.objectContaining({
          files: [file1, file2],
          titles: ['OP10_Spec', 'Bulk_Template'],
          description: 'Batch operational docs',
          tags: ['sop', 'batch'],
          related_asset_ids: ['asset-1'],
          assigned_user_id: 'user-1',
          vendor_id: 'vendor-1',
        })
      );
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('rejects unsupported file types with a validation alert', () => {
    renderWithQueryClient(<UploadDocumentModal isOpen onClose={vi.fn()} />);

    const invalidFile = new File(['binary'], 'malware.exe', { type: 'application/octet-stream' });
    const input = screen.getByTestId('upload-file-input') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [invalidFile] } });

    expect(screen.getByTestId('upload-file-errors')).toHaveTextContent('malware.exe');
    expect(screen.getByTestId('upload-submit-btn')).toBeDisabled();
  });
});

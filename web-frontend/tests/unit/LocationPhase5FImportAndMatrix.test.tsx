/**
 * Comprehensive Unit and Integration Tests for:
 * 1. Bulk Location Import Wizard (3-step workflow, template download, validation, token security, atomic commit)
 * 2. Location Type Catalogue & Interactive Transition Matrix Administration
 * 3. Route & Navigation Access Control
 * (MaintOps M9 Phase 5F)
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { useAuthStore } from '@/store/auth.store';
import { LocationImportWizard } from '@/features/locations/components/import/LocationImportWizard';
import { ImportStepUpload } from '@/features/locations/components/import/ImportStepUpload';
import { ImportStepValidate } from '@/features/locations/components/import/ImportStepValidate';
import { ImportStepCommit } from '@/features/locations/components/import/ImportStepCommit';
import { LocationTypeMatrixEditor } from '@/features/settings/components/LocationTypeMatrixEditor';
import { LocationTypeSettingsPage } from '@/features/settings/pages/LocationTypeSettingsPage';
import { LocationListPage } from '@/features/locations/pages/LocationListPage';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { LocationImportPage } from '@/features/locations/pages/LocationImportPage';
import { NAVIGATION_REGISTRY } from '@/config/navigation';
import type {
  ImportCommitResponse,
  ImportDryRunResponse,
  LocationType,
} from '@/features/locations/types/location.types';

// ── Mock Centralized Axios Client ────────────────────────────────────────────

const { mockApiClient } = vi.hoisted(() => {
  const client = {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  };
  return { mockApiClient: client };
});

vi.mock('@/lib/axios/client', () => ({
  apiClient: mockApiClient,
  default: mockApiClient,
}));

// ── Mock Window ObjectURL ────────────────────────────────────────────────────

const mockCreateObjectURL = vi.fn();
const mockRevokeObjectURL = vi.fn();
window.URL.createObjectURL = mockCreateObjectURL;
window.URL.revokeObjectURL = mockRevokeObjectURL;

// ── Test Fixtures ────────────────────────────────────────────────────────────

const mockLocationTypes: LocationType[] = [
  {
    id: 'type-site',
    code: 'SITE',
    name: 'Industrial Site',
    description: 'Top-level physical site boundary',
    is_root_type: true,
    is_site_level: true,
    is_active: true,
    sort_order: 1,
    allowed_child_type_ids: ['type-plant', 'type-building'],
  },
  {
    id: 'type-plant',
    code: 'PLANT',
    name: 'Processing Plant',
    description: 'Operational plant unit',
    is_root_type: true,
    is_site_level: false,
    is_active: true,
    sort_order: 2,
    allowed_child_type_ids: ['type-building', 'type-area'],
  },
  {
    id: 'type-building',
    code: 'BUILDING',
    name: 'Building Structure',
    description: 'Enclosed building structure',
    is_root_type: false,
    is_site_level: false,
    is_active: true,
    sort_order: 3,
    allowed_child_type_ids: ['type-area'],
  },
  {
    id: 'type-area',
    code: 'AREA',
    name: 'Functional Area',
    description: 'Work area or processing zone',
    is_root_type: false,
    is_site_level: false,
    is_active: true,
    sort_order: 4,
    allowed_child_type_ids: [],
  },
];

const mockValidDryRunResponse: ImportDryRunResponse = {
  original_filename: 'locations_batch.csv',
  file_checksum: 'a1b2c3d4e5f67890123456789abcdef0',
  source_format: 'csv',
  total_rows: 5,
  total_valid_rows: 5,
  total_invalid_rows: 0,
  total_warnings: 1,
  can_commit: true,
  validation_token: 'signed.hmac.validation.token.v1',
  errors: [],
  warnings: [
    {
      row_number: 2,
      location_code: 'PLANT-02',
      field_name: 'timezone',
      error_code: 'DEFAULT_TIMEZONE_APPLIED',
      message: 'Timezone omitted; defaulting to installation timezone UTC.',
      severity: 'WARNING',
    },
  ],
  execution_order: ['SITE-01', 'PLANT-01', 'PLANT-02', 'BLD-01', 'AREA-01'],
};

const mockInvalidDryRunResponse: ImportDryRunResponse = {
  original_filename: 'locations_with_errors.csv',
  file_checksum: 'f0e1d2c3b4a567890123456789abcdef',
  source_format: 'csv',
  total_rows: 4,
  total_valid_rows: 2,
  total_invalid_rows: 2,
  total_warnings: 0,
  can_commit: false,
  validation_token: null,
  errors: [
    {
      row_number: 3,
      location_code: 'BLD-01',
      field_name: 'parent_code',
      error_code: 'UNKNOWN_PARENT',
      message: 'Parent location "NONEXISTENT-PLANT" does not exist in database or earlier file rows.',
      severity: 'ERROR',
    },
    {
      row_number: 4,
      location_code: 'BLD-02',
      field_name: 'type_code',
      error_code: 'INVALID_TRANSITION',
      message: 'Location type "AREA" cannot be a child of parent type "AREA".',
      severity: 'ERROR',
    },
  ],
  warnings: [],
  execution_order: [],
};

const mockCommitResponse: ImportCommitResponse = {
  import_batch_id: '99999999-8888-7777-6666-555555555555',
  total_rows: 5,
  created_locations: 5,
  root_locations: 1,
  child_locations: 4,
  source_format: 'csv',
  file_checksum: 'a1b2c3d4e5f67890123456789abcdef0',
  audit_correlation_id: 'corr-batch-999',
};

// ── Test Wrapper ─────────────────────────────────────────────────────────────

function renderWithClient(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('MaintOps M9 Phase 5F — Bulk Import & Location Type Matrix Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateObjectURL.mockReturnValue('blob:http://localhost/test-blob');

    useAuthStore.setState({
      user: {
        id: 'user-admin-id',
        user_code: 'ADM-001',
        email: 'admin@plant.local',
        full_name: 'Admin User',
        status: 'ACTIVE',
        organization_id: 'org-1',
        roles: ['ADMIN'],
        effective_permissions: [
          'locations.read',
          'locations.create',
          'locations.import',
          'location_types.manage',
        ],
      },
      effectivePermissions: [
        'locations.read',
        'locations.create',
        'locations.import',
        'location_types.manage',
      ],
      isAuthenticated: true,
      isInitialized: true,
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 1. Bulk Location Import — Step 1: Upload & Templates
  // ───────────────────────────────────────────────────────────────────────────

  describe('1. Step 1: Template Download and File Upload', () => {
    it('downloads CSV template with content-disposition filename and revokes object URL', async () => {
      const user = userEvent.setup();
      const mockBlob = new Blob(['location_code,name,type_code'], { type: 'text/csv' });
      mockApiClient.get.mockResolvedValueOnce({
        data: mockBlob,
        headers: { 'content-disposition': 'attachment; filename="locations_template_v1.2.csv"' },
      });

      renderWithClient(
        <ImportStepUpload
          selectedFile={null}
          onFileSelect={vi.fn()}
          onContinue={vi.fn()}
          onDownloadTemplate={async (format) => {
            const { blob, filename } = await (await import('@/lib/api/locations.api')).locationsApi.downloadImportTemplate(format);
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.URL.revokeObjectURL(url);
          }}
          isDownloadingTemplate={false}
          downloadError={null}
        />,
      );

      const downloadCsvBtn = screen.getByTestId('download-csv-template-btn');
      await user.click(downloadCsvBtn);

      expect(mockApiClient.get).toHaveBeenCalledWith('/locations/import/template', {
        params: { format: 'csv' },
        responseType: 'blob',
        signal: undefined,
      });
      expect(mockCreateObjectURL).toHaveBeenCalledWith(mockBlob);
      expect(mockRevokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/test-blob');
    });

    it('downloads XLSX template when requested', async () => {
      const user = userEvent.setup();
      const mockBlob = new Blob(['mock xlsx bytes'], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      mockApiClient.get.mockResolvedValueOnce({
        data: mockBlob,
        headers: {},
      });

      renderWithClient(
        <ImportStepUpload
          selectedFile={null}
          onFileSelect={vi.fn()}
          onContinue={vi.fn()}
          onDownloadTemplate={async (format) => {
            await (await import('@/lib/api/locations.api')).locationsApi.downloadImportTemplate(format);
          }}
          isDownloadingTemplate={false}
          downloadError={null}
        />,
      );

      const downloadXlsxBtn = screen.getByTestId('download-xlsx-template-btn');
      await user.click(downloadXlsxBtn);

      expect(mockApiClient.get).toHaveBeenCalledWith('/locations/import/template', {
        params: { format: 'xlsx' },
        responseType: 'blob',
        signal: undefined,
      });
    });

    it('rejects unsupported file formats (.pdf or .txt) with a validation alert', async () => {
      const onFileSelect = vi.fn();
      renderWithClient(
        <ImportStepUpload
          selectedFile={null}
          onFileSelect={onFileSelect}
          onContinue={vi.fn()}
          onDownloadTemplate={vi.fn()}
          isDownloadingTemplate={false}
          downloadError={null}
        />,
      );

      const invalidFile = new File(['dummy'], 'invalid_file.pdf', { type: 'application/pdf' });
      const input = screen.getByTestId('location-import-file-input');
      await fireEvent.change(input, { target: { files: [invalidFile] } });

      expect(
        screen.getByText(/Unsupported file format "invalid_file.pdf"/i),
      ).toBeInTheDocument();
      expect(onFileSelect).toHaveBeenCalledWith(null);
    });

    it('rejects files exceeding client-side maximum file size limit (20 MB)', async () => {
      const onFileSelect = vi.fn();
      renderWithClient(
        <ImportStepUpload
          selectedFile={null}
          onFileSelect={onFileSelect}
          onContinue={vi.fn()}
          onDownloadTemplate={vi.fn()}
          isDownloadingTemplate={false}
          downloadError={null}
        />,
      );

      // Create fake file of 25 MB
      const oversizedFile = new File(['a'], 'oversized.csv', { type: 'text/csv' });
      Object.defineProperty(oversizedFile, 'size', { value: 25 * 1024 * 1024 });

      const input = screen.getByTestId('location-import-file-input');
      await fireEvent.change(input, { target: { files: [oversizedFile] } });

      expect(
        screen.getByText(/exceeds the maximum allowed limit of 20 MB/i),
      ).toBeInTheDocument();
      expect(onFileSelect).toHaveBeenCalledWith(null);
    });

    it('accepts valid CSV file and enables Validate File button', async () => {
      const user = userEvent.setup();
      const onContinue = vi.fn();
      const validFile = new File(['location_code,name\nPLANT-01,Plant'], 'valid.csv', {
        type: 'text/csv',
      });

      renderWithClient(
        <ImportStepUpload
          selectedFile={validFile}
          onFileSelect={vi.fn()}
          onContinue={onContinue}
          onDownloadTemplate={vi.fn()}
          isDownloadingTemplate={false}
          downloadError={null}
        />,
      );

      expect(screen.getByTestId('selected-file-name')).toHaveTextContent('valid.csv');
      const validateBtn = screen.getByTestId('start-validation-btn');
      expect(validateBtn).toBeEnabled();

      await user.click(validateBtn);
      expect(onContinue).toHaveBeenCalledTimes(1);
    });

    it('removes selected file and resets input when remove button is clicked', async () => {
      const user = userEvent.setup();
      const onFileSelect = vi.fn();
      const validFile = new File(['data'], 'test.csv', { type: 'text/csv' });

      renderWithClient(
        <ImportStepUpload
          selectedFile={validFile}
          onFileSelect={onFileSelect}
          onContinue={vi.fn()}
          onDownloadTemplate={vi.fn()}
          isDownloadingTemplate={false}
          downloadError={null}
        />,
      );

      const removeBtn = screen.getByTestId('remove-file-btn');
      await user.click(removeBtn);
      expect(onFileSelect).toHaveBeenCalledWith(null);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 2. Bulk Location Import — Step 2: Dry-Run Validation & Diagnostics
  // ───────────────────────────────────────────────────────────────────────────

  describe('2. Step 2: Dry-Run Validation & Diagnostics', () => {
    it('displays summary metrics and validation success when dry-run passes', async () => {
      const user = userEvent.setup();
      const onProceedToCommit = vi.fn();

      renderWithClient(
        <ImportStepValidate
          dryRunResult={mockValidDryRunResponse}
          isValidating={false}
          validationError={null}
          onProceedToCommit={onProceedToCommit}
          onBackToUpload={vi.fn()}
          onRevalidate={vi.fn()}
        />,
      );

      expect(screen.getByText('Total Rows')).toBeInTheDocument();
      expect(screen.getAllByText('5').length).toBeGreaterThanOrEqual(1); // total valid & total rows
      expect(screen.getByTestId('validation-success-alert')).toBeInTheDocument();

      const proceedBtn = screen.getByTestId('proceed-to-commit-btn');
      expect(proceedBtn).toBeEnabled();

      await user.click(proceedBtn);
      expect(onProceedToCommit).toHaveBeenCalledTimes(1);
    });

    it('displays error diagnostic grid and blocks commit when errors exist', () => {
      renderWithClient(
        <ImportStepValidate
          dryRunResult={mockInvalidDryRunResponse}
          isValidating={false}
          validationError={null}
          onProceedToCommit={vi.fn()}
          onBackToUpload={vi.fn()}
          onRevalidate={vi.fn()}
        />,
      );

      expect(screen.getByTestId('validation-error-alert')).toBeInTheDocument();
      expect(screen.getByText('Row 3')).toBeInTheDocument();
      expect(screen.getByText('UNKNOWN_PARENT')).toBeInTheDocument();
      expect(screen.getByText(/Parent location "NONEXISTENT-PLANT"/i)).toBeInTheDocument();

      const proceedBtn = screen.getByTestId('proceed-to-commit-btn');
      expect(proceedBtn).toBeDisabled();
    });

    it('filters issues table by severity (All, Errors, Warnings)', async () => {
      const user = userEvent.setup();
      renderWithClient(
        <ImportStepValidate
          dryRunResult={mockValidDryRunResponse}
          isValidating={false}
          validationError={null}
          onProceedToCommit={vi.fn()}
          onBackToUpload={vi.fn()}
          onRevalidate={vi.fn()}
        />,
      );

      // Initially shows 1 warning
      expect(screen.getByText('DEFAULT_TIMEZONE_APPLIED')).toBeInTheDocument();

      // Click "Errors Only"
      const errorsFilterBtn = screen.getByRole('button', { name: /Errors \(0\)/i });
      await user.click(errorsFilterBtn);

      // Warning should disappear
      expect(screen.queryByText('DEFAULT_TIMEZONE_APPLIED')).not.toBeInTheDocument();

      // Click "Warnings Only"
      const warningsFilterBtn = screen.getByRole('button', { name: /Warnings \(1\)/i });
      await user.click(warningsFilterBtn);
      expect(screen.getByText('DEFAULT_TIMEZONE_APPLIED')).toBeInTheDocument();
    });

    it('shows loading state while dry-run validation is executing', () => {
      renderWithClient(
        <ImportStepValidate
          dryRunResult={null}
          isValidating={true}
          validationError={null}
          onProceedToCommit={vi.fn()}
          onBackToUpload={vi.fn()}
          onRevalidate={vi.fn()}
        />,
      );

      expect(
        screen.getByText(/Executing dry-run validation against backend rules/i),
      ).toBeInTheDocument();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 3. Bulk Location Import — Step 3: Atomic Commit & Token Security
  // ───────────────────────────────────────────────────────────────────────────

  describe('3. Step 3: Atomic Commit & Token Lifecycle', () => {
    const validFile = new File(['content'], 'test.csv', { type: 'text/csv' });

    it('requires explicit confirmation checkbox before enabling commit button', async () => {
      const user = userEvent.setup();
      const onCommit = vi.fn();

      renderWithClient(
        <ImportStepCommit
          selectedFile={validFile}
          dryRunResult={mockValidDryRunResponse}
          commitResult={null}
          isCommitting={false}
          commitError={null}
          onCommit={onCommit}
          onBackToValidate={vi.fn()}
          onRevalidate={vi.fn()}
          onReset={vi.fn()}
        />,
      );

      const commitBtn = screen.getByTestId('commit-import-btn');
      expect(commitBtn).toBeDisabled();

      const checkbox = screen.getByTestId('commit-confirm-checkbox');
      await user.click(checkbox);
      expect(commitBtn).toBeEnabled();

      await user.click(commitBtn);
      expect(onCommit).toHaveBeenCalledTimes(1);
    });

    it('submits exact original file and validation token via multipart form-data', async () => {
      mockApiClient.post.mockResolvedValueOnce({ data: mockCommitResponse });

      const api = (await import('@/lib/api/locations.api')).locationsApi;
      const res = await api.commitLocationImport(validFile, 'signed.hmac.token.123');

      expect(mockApiClient.post).toHaveBeenCalledWith(
        '/locations/import/commit',
        expect.any(FormData),
        expect.objectContaining({
          headers: { 'Content-Type': 'multipart/form-data' },
        }),
      );
      expect(res.created_locations).toBe(5);
      expect(res.audit_correlation_id).toBe('corr-batch-999');
    });

    it('displays commit summary results and navigation button upon success', async () => {
      renderWithClient(
        <ImportStepCommit
          selectedFile={validFile}
          dryRunResult={mockValidDryRunResponse}
          commitResult={mockCommitResponse}
          isCommitting={false}
          commitError={null}
          onCommit={vi.fn()}
          onBackToValidate={vi.fn()}
          onRevalidate={vi.fn()}
          onReset={vi.fn()}
        />,
      );

      expect(
        screen.getByText('Bulk Import Successfully Committed'),
      ).toBeInTheDocument();
      expect(screen.getByTestId('created-locations-count')).toHaveTextContent('5');
      expect(screen.getByTestId('view-locations-btn')).toBeInTheDocument();
    });

    it('handles expired or consumed token (HTTP 409) and offers re-validation', async () => {
      const onRevalidate = vi.fn();
      const error = new Error('HTTP 409 Conflict: Validation token expired or already consumed.');

      renderWithClient(
        <ImportStepCommit
          selectedFile={validFile}
          dryRunResult={mockValidDryRunResponse}
          commitResult={null}
          isCommitting={false}
          commitError={error}
          onCommit={vi.fn()}
          onBackToValidate={vi.fn()}
          onRevalidate={onRevalidate}
          onReset={vi.fn()}
        />,
      );

      expect(
        screen.getByText(/Validation Token Expired or Already Consumed/i),
      ).toBeInTheDocument();
      const revalidateBtn = screen.getByRole('button', { name: /Re-run Validation Now/i });
      await userEvent.setup().click(revalidateBtn);
      expect(onRevalidate).toHaveBeenCalledTimes(1);
    });

    it('preserves ephemeral token lifecycle: token is not stored in localStorage or sessionStorage', async () => {
      const user = userEvent.setup();
      const localSpy = vi.spyOn(Storage.prototype, 'setItem');
      const sessionSpy = vi.spyOn(sessionStorage, 'setItem');

      mockApiClient.post.mockResolvedValueOnce({ data: mockValidDryRunResponse });

      renderWithClient(<LocationImportWizard />);

      // Upload file
      const input = screen.getByTestId('location-import-file-input');
      await fireEvent.change(input, { target: { files: [validFile] } });

      const validateBtn = screen.getByTestId('start-validation-btn');
      await user.click(validateBtn);

      await waitFor(() => {
        expect(screen.getByTestId('proceed-to-commit-btn')).toBeInTheDocument();
      });

      // Verify token was NOT persisted to browser storage
      expect(localSpy).not.toHaveBeenCalledWith(
        expect.stringMatching(/token/i),
        expect.anything(),
      );
      expect(sessionSpy).not.toHaveBeenCalledWith(
        expect.stringMatching(/token/i),
        expect.anything(),
      );
    });

    it('handles ambiguous network/timeout failure: immediately invalidates token, disables commit, and explains unconfirmed outcome', async () => {
      const user = userEvent.setup();
      mockApiClient.post.mockResolvedValueOnce({ data: mockValidDryRunResponse });
      mockApiClient.post.mockRejectedValueOnce(new Error('Network Error: Connection reset by peer'));

      renderWithClient(<LocationImportWizard />);

      // 1. Upload and Validate
      const input = screen.getByTestId('location-import-file-input');
      await fireEvent.change(input, { target: { files: [validFile] } });
      await user.click(screen.getByTestId('start-validation-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('proceed-to-commit-btn')).toBeInTheDocument();
      });

      // 2. Proceed to Step 3
      await user.click(screen.getByTestId('proceed-to-commit-btn'));

      // 3. Confirm and execute commit
      const checkbox = screen.getByTestId('commit-confirm-checkbox');
      await user.click(checkbox);
      const commitBtn = screen.getByTestId('commit-import-btn');
      expect(commitBtn).toBeEnabled();

      await user.click(commitBtn);

      // 4. Ambiguous failure occurs: unconfirmed alert shown, commit disabled, no false success
      await waitFor(() => {
        expect(screen.getByText('Commit Outcome Unconfirmed / Failed')).toBeInTheDocument();
      });
      expect(screen.getByText(/The commit request encountered an error/i)).toBeInTheDocument();
      expect(screen.queryByText('Bulk Import Successfully Committed')).not.toBeInTheDocument();

      // 5. Commit button is strictly disabled because the token was invalidated in component state
      expect(screen.getByTestId('commit-import-btn')).toBeDisabled();
    });

    it('prohibits reusing previous token after failure, requires fresh validation, and enforces fresh confirmation', async () => {
      const user = userEvent.setup();
      mockApiClient.post.mockResolvedValueOnce({ data: mockValidDryRunResponse }); // 1st validation
      mockApiClient.post.mockRejectedValueOnce(new Error('Network Timeout')); // Commit fails
      mockApiClient.post.mockResolvedValueOnce({
        data: { ...mockValidDryRunResponse, validation_token: 'new.fresh.token.v2' },
      }); // 2nd validation

      renderWithClient(<LocationImportWizard />);

      // Step 1 -> Step 2 -> Step 3
      const input = screen.getByTestId('location-import-file-input');
      await fireEvent.change(input, { target: { files: [validFile] } });
      await user.click(screen.getByTestId('start-validation-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('proceed-to-commit-btn')).toBeInTheDocument();
      });
      await user.click(screen.getByTestId('proceed-to-commit-btn'));

      // Check confirm & click commit
      await user.click(screen.getByTestId('commit-confirm-checkbox'));
      await user.click(screen.getByTestId('commit-import-btn'));

      // Error appears and token is invalidated
      await waitFor(() => {
        expect(screen.getByText('Commit Outcome Unconfirmed / Failed')).toBeInTheDocument();
      });
      expect(screen.getByTestId('commit-import-btn')).toBeDisabled();

      // Click "Re-run Validation Now"
      const revalidateBtn = screen.getByRole('button', { name: /Re-run Validation Now/i });
      await user.click(revalidateBtn);

      // Sent back to Step 2 for operator review
      await waitFor(() => {
        expect(screen.getByTestId('proceed-to-commit-btn')).toBeInTheDocument();
      });

      // Proceed to Step 3 again
      await user.click(screen.getByTestId('proceed-to-commit-btn'));

      // Fresh confirmation is mandatory: checkbox must be unchecked and commit disabled
      const newCommitBtn = screen.getByTestId('commit-import-btn');
      expect(newCommitBtn).toBeDisabled();
      const newCheckbox = screen.getByTestId('commit-confirm-checkbox');
      expect(newCheckbox).not.toBeChecked();

      // Checking confirmation enables commit with new token
      await user.click(newCheckbox);
      expect(newCommitBtn).toBeEnabled();
    });

    it('clears validation token immediately upon successful commit while keeping success summary visible', async () => {
      const user = userEvent.setup();
      mockApiClient.post.mockResolvedValueOnce({ data: mockValidDryRunResponse });
      mockApiClient.post.mockResolvedValueOnce({ data: mockCommitResponse });

      renderWithClient(<LocationImportWizard />);

      // Upload -> Validate -> Proceed
      const input = screen.getByTestId('location-import-file-input');
      await fireEvent.change(input, { target: { files: [validFile] } });
      await user.click(screen.getByTestId('start-validation-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('proceed-to-commit-btn')).toBeInTheDocument();
      });
      await user.click(screen.getByTestId('proceed-to-commit-btn'));

      // Confirm & Commit
      await user.click(screen.getByTestId('commit-confirm-checkbox'));
      await user.click(screen.getByTestId('commit-import-btn'));

      // Success screen visible with summary
      await waitFor(() => {
        expect(screen.getByText('Bulk Import Successfully Committed')).toBeInTheDocument();
      });
      expect(screen.getByTestId('created-locations-count')).toHaveTextContent('5');
      expect(screen.getByTestId('view-locations-btn')).toBeInTheDocument();

      // Commit button no longer exists in DOM
      expect(screen.queryByTestId('commit-import-btn')).not.toBeInTheDocument();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 4. Location Type Catalogue & Transition Matrix Administration
  // ───────────────────────────────────────────────────────────────────────────

  describe('4. Location Type Catalogue & Transition Matrix Administration', () => {
    it('renders dynamic catalogue with all 4 types and correct parent-child orientation', () => {
      renderWithClient(
        <LocationTypeMatrixEditor locationTypes={mockLocationTypes} />,
      );

      // Verify parent and child types in headers
      expect(screen.getAllByText('Industrial Site').length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText('Processing Plant').length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText('Building Structure').length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText('Functional Area').length).toBeGreaterThanOrEqual(2);

      // Initial transition SITE -> PLANT should be checked
      const sitePlantCell = screen.getByTestId('matrix-cell-SITE-PLANT');
      expect(sitePlantCell).toBeChecked();

      // AREA -> SITE should be unchecked
      const areaSiteCell = screen.getByTestId('matrix-cell-AREA-SITE');
      expect(areaSiteCell).not.toBeChecked();
    });

    it('toggles transition cell, shows Unsaved Changes badge, and enables Save button', async () => {
      const user = userEvent.setup();
      renderWithClient(
        <LocationTypeMatrixEditor locationTypes={mockLocationTypes} />,
      );

      const saveBtn = screen.getByTestId('save-matrix-btn');
      expect(saveBtn).toBeDisabled();
      expect(screen.queryByText('Unsaved Changes')).not.toBeInTheDocument();

      // Toggle AREA -> SITE (currently unchecked)
      const areaSiteCell = screen.getByTestId('matrix-cell-AREA-SITE');
      await user.click(areaSiteCell);

      expect(areaSiteCell).toBeChecked();
      expect(screen.getByText('Unsaved Changes')).toBeInTheDocument();
      expect(saveBtn).toBeEnabled();
    });

    it('resets unsaved changes back to initial state when Reset button is clicked', async () => {
      const user = userEvent.setup();
      renderWithClient(
        <LocationTypeMatrixEditor locationTypes={mockLocationTypes} />,
      );

      const areaSiteCell = screen.getByTestId('matrix-cell-AREA-SITE');
      await user.click(areaSiteCell);
      expect(areaSiteCell).toBeChecked();

      const resetBtn = screen.getByRole('button', { name: /Reset/i });
      await user.click(resetBtn);

      expect(areaSiteCell).not.toBeChecked();
      expect(screen.queryByText('Unsaved Changes')).not.toBeInTheDocument();
    });

    it('submits full matrix payload to PUT /api/v1/location-types/transitions and shows success alert', async () => {
      const user = userEvent.setup();
      mockApiClient.put.mockResolvedValueOnce({
        data: {
          transitions: [
            { parent_type_id: 'type-site', child_type_id: 'type-plant' },
            { parent_type_id: 'type-site', child_type_id: 'type-building' },
            { parent_type_id: 'type-plant', child_type_id: 'type-building' },
            { parent_type_id: 'type-plant', child_type_id: 'type-area' },
            { parent_type_id: 'type-building', child_type_id: 'type-area' },
            { parent_type_id: 'type-area', child_type_id: 'type-site' }, // new transition
          ],
          types: mockLocationTypes,
        },
      });

      renderWithClient(
        <LocationTypeMatrixEditor locationTypes={mockLocationTypes} />,
      );

      // Toggle AREA -> SITE
      const areaSiteCell = screen.getByTestId('matrix-cell-AREA-SITE');
      await user.click(areaSiteCell);

      const saveBtn = screen.getByTestId('save-matrix-btn');
      await user.click(saveBtn);

      await waitFor(() => {
        expect(mockApiClient.put).toHaveBeenCalledWith(
          '/location-types/transitions',
          expect.objectContaining({
            transitions: expect.arrayContaining([
              { parent_type_id: 'type-site', child_type_id: 'type-plant' },
              { parent_type_id: 'type-area', child_type_id: 'type-site' },
            ]),
          }),
        );
      });

      expect(screen.getByTestId('matrix-save-success')).toBeInTheDocument();
    });

    it('preserves unsaved edits and displays error alert when backend rejects transition matrix', async () => {
      const user = userEvent.setup();
      mockApiClient.put.mockRejectedValueOnce(
        new Error('Invalid transition: Circular type dependency detected.'),
      );

      renderWithClient(
        <LocationTypeMatrixEditor locationTypes={mockLocationTypes} />,
      );

      const areaSiteCell = screen.getByTestId('matrix-cell-AREA-SITE');
      await user.click(areaSiteCell);

      const saveBtn = screen.getByTestId('save-matrix-btn');
      await user.click(saveBtn);

      await waitFor(() => {
        expect(screen.getByTestId('matrix-save-error')).toBeInTheDocument();
      });

      // Cell remains checked and unsaved changes badge remains
      expect(areaSiteCell).toBeChecked();
      expect(screen.getByText('Unsaved Changes')).toBeInTheDocument();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 5. Navigation & Route Protection
  // ───────────────────────────────────────────────────────────────────────────

  describe('5. Navigation & Route Access Control', () => {
    it('blocks direct route access to /locations/import when locations.import permission is missing', () => {
      useAuthStore.setState({
        user: {
          id: 'user-no-import',
          user_code: 'TECH-01',
          email: 'tech@plant.local',
          full_name: 'Tech User',
          status: 'ACTIVE',
          organization_id: 'org-1',
          roles: ['TECHNICIAN'],
          effective_permissions: ['locations.read'], // Missing locations.import
        },
        effectivePermissions: ['locations.read'],
      });

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/locations/import']}>
            <Routes>
              <Route element={<ProtectedRoute requiredPermission="locations.import" />}>
                <Route path="/locations/import" element={<LocationImportPage />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(screen.getByRole('heading', { name: /Access Restricted/i })).toBeInTheDocument();
      expect(screen.queryByTestId('location-import-wizard')).not.toBeInTheDocument();
    });

    it('blocks direct route access to /settings/location-types when location_types.manage is missing', () => {
      useAuthStore.setState({
        user: {
          id: 'user-no-manage-types',
          user_code: 'TECH-01',
          email: 'tech@plant.local',
          full_name: 'Tech User',
          status: 'ACTIVE',
          organization_id: 'org-1',
          roles: ['TECHNICIAN'],
          effective_permissions: ['locations.read'], // Missing location_types.manage
        },
        effectivePermissions: ['locations.read'],
      });

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/settings/location-types']}>
            <Routes>
              <Route element={<ProtectedRoute requiredPermission="location_types.manage" />}>
                <Route path="/settings/location-types" element={<LocationTypeSettingsPage />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(screen.getByRole('heading', { name: /Access Restricted/i })).toBeInTheDocument();
    });

    it('includes Location in navigation config under CONFIGURATION group', () => {
      const configRoot = NAVIGATION_REGISTRY.find((n: { id: string }) => n.id === 'configuration-root');
      const item = configRoot?.children?.find((n: { id: string }) => n.id === 'resources-locations-sites');
      expect(item).toBeDefined();
      expect(item?.title).toBe('Location');
      expect(item?.group).toBe('CONFIGURATION');
      expect(item?.path).toBe('/locations');
      expect(item?.requiredPermissions).toContain('locations.read');
      expect(item?.status).toBe('active');
    });

    it('LocationListPage renders active Import button when user holds locations.import', () => {
      mockApiClient.get.mockImplementation((url: string) => {
        if (url.includes('/locations/tree')) return Promise.resolve({ data: [] });
        if (url.includes('/locations')) return Promise.resolve({ data: { items: [], total: 0, page: 1, page_size: 50, pages: 1 } });
        if (url.includes('/location-types')) return Promise.resolve({ data: [] });
        return Promise.resolve({ data: {} });
      });

      renderWithClient(<LocationListPage />);

      const importBtn = screen.getByTestId('import-locations-btn');
      expect(importBtn).toBeInTheDocument();
      expect(importBtn).toBeEnabled();
      expect(screen.queryByText('Available in Phase 5F.')).not.toBeInTheDocument();
    });
  });
});


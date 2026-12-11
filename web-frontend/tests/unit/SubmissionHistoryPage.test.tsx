import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SubmissionHistoryPage } from '@/features/work-orders/pages/SubmissionHistoryPage';

const mockSubmissionsQuery = vi.fn();
const mockExecutionQuery = vi.fn();
const mockDownloadEvidence = vi.fn();

let mockPerms = [
  'work_orders.read',
  'work_orders.view_scoped',
  'assets.read',
  'users.read',
  'teams.read',
  'checklists.templates.view',
];

vi.mock('@/store/auth.store', () => ({
  useAuthStore: () => ({
    user: { id: 'user-1', full_name: 'Planner One', effective_permissions: mockPerms },
    hasPermission: (p: string) => mockPerms.includes(p),
  }),
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderQueries', () => ({
  useWorkOrderSubmissionsQuery: (...args: unknown[]) => mockSubmissionsQuery(...args),
  useWorkOrderExecutionQuery: (...args: unknown[]) => mockExecutionQuery(...args),
}));

vi.mock('@/features/work-orders/api/workOrders.api', () => ({
  workOrdersApi: {
    downloadExecutionEvidence: (...args: unknown[]) => mockDownloadEvidence(...args),
  },
}));

vi.mock('@/features/preventive-maintenance/hooks/usePmQueries', () => ({
  usePmAssignableAssetsQuery: () => ({
    data: { items: [{ id: 'asset-1', asset_code: 'CNC-01', name: 'CNC Lathe' }] },
  }),
  usePmAssignableUsersQuery: () => ({
    data: { items: [{ id: 'tech-1', full_name: 'Alex Tech', email: 'alex@example.com' }] },
  }),
  usePmAssignableTeamsQuery: () => ({
    data: [{ id: 'team-1', name: 'Alpha Crew' }],
  }),
  usePublishedChecklistsCatalogQuery: () => ({
    data: [{ checklistId: 'tpl-1', checklistName: 'Cleaning & Housekeeping' }],
  }),
}));

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <SubmissionHistoryPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const sampleSubmissionRow = {
  work_order_id: 'wo-1',
  work_order_number: 'WO-000201',
  title: 'PM Inspection — CNC Lathe',
  asset_id: 'asset-1',
  asset_code: 'CNC-01',
  asset_name: 'CNC Lathe',
  submitted_by_user_id: 'tech-1',
  submitted_by_name: 'Alex Tech',
  assignee_type: 'TEAM' as const,
  assignee_user_id: null,
  assignee_team_id: 'team-1',
  assignee_name: 'Alpha Crew',
  submitted_at: '2026-12-10T10:00:00Z',
  status: 'COMPLETED',
  source_type: 'PM_OCCURRENCE',
  checklist_count: 1,
  checkpoint_count: 1,
  required_checkpoints: 1,
  required_answered: 1,
  evidence_count: 1,
};

const sampleExecutionDetail = {
  work_order: {
    id: 'wo-1',
    work_order_number: 'WO-000201',
    title: 'PM Inspection — CNC Lathe',
    status: 'COMPLETED',
    checklist: {
      checklist_template_id: 'tpl-1',
      checklist_template_version_id: 'ver-1',
      template_code_snapshot: 'CL-01',
      template_name_snapshot: 'Cleaning & Housekeeping',
      version_number_snapshot: 1,
      checklist_sources_snapshot: [
        {
          checklist_template_id: 'tpl-1',
          checklist_template_version_id: 'ver-1',
          checklist_template_code: 'CL-01',
          checklist_template_name: 'Cleaning & Housekeeping',
          checklist_version_number: 1,
          display_order: 1,
        },
      ],
      checkpoint_rules_snapshot: [
        {
          checklist_template_id: 'tpl-1',
          checklist_template_version_id: 'ver-1',
          template_checkpoint_id: 'cp-1',
          checkpoint_code: 'CP-01',
          prompt: 'Check emergency stop button',
          response_type: 'BOOLEAN',
          is_required: true,
          display_order: 1,
          photo_evidence_policy: 'REQUIRED',
          video_evidence_policy: 'DISABLED',
          document_evidence_policy: 'DISABLED',
        },
      ],
    },
  },
  responses: [
    {
      id: 'resp-1',
      work_order_id: 'wo-1',
      work_order_checklist_id: 'wocl-1',
      checklist_template_id: 'tpl-1',
      checklist_template_version_id: 'ver-1',
      template_checkpoint_id: 'cp-1',
      checkpoint_code_snapshot: 'CP-01',
      response_type_snapshot: 'BOOLEAN',
      boolean_value: false,
      numeric_value: null,
      text_value: null,
      remarks: 'E-stop sticky',
      status: 'SUBMITTED',
      version: 1,
      created_at: '2026-12-10T09:50:00Z',
      updated_at: '2026-12-10T10:00:00Z',
    },
  ],
  evidence: [
    {
      id: 'ev-1',
      work_order_id: 'wo-1',
      work_order_checklist_id: 'wocl-1',
      checklist_template_version_id: 'ver-1',
      template_checkpoint_id: 'cp-1',
      evidence_type: 'PHOTO',
      file_object_id: 'file-1',
      file_name: 'estop.png',
      content_type: 'image/png',
      file_size_bytes: 2048,
      checksum_sha256: 'abc',
      created_at: '2026-12-10T09:55:00Z',
    },
  ],
  completeness: {
    total_checkpoints: 1,
    required_checkpoints: 1,
    required_answered: 1,
    required_unanswered: 0,
    optional_answered: 0,
    missing_required_photo_count: 0,
    missing_required_video_count: 0,
    missing_required_document_count: 0,
    missing_items: [],
    ready_for_submission: true,
  },
};

describe('SubmissionHistoryPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSubmissionsQuery.mockReturnValue({
      data: { items: [sampleSubmissionRow], total: 1, page: 1, page_size: 25 },
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: vi.fn(),
    });
    mockExecutionQuery.mockReturnValue({
      data: sampleExecutionDetail,
      isLoading: false,
      isError: false,
    });
    mockDownloadEvidence.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
  });

  it('renders submitted Work Orders, filters, opens read-only detail, and downloads evidence', async () => {
    const createObjectUrlSpy = vi.fn(() => 'blob:test');
    const revokeObjectUrlSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectUrlSpy, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectUrlSpy, writable: true });

    renderPage();

    expect(screen.getByText('Submission History')).toBeInTheDocument();
    expect(screen.getByText('WO-000201')).toBeInTheDocument();
    expect(screen.getAllByText('Alpha Crew').length).toBeGreaterThanOrEqual(1);

    // Filter by assignee type -> TEAM
    fireEvent.change(screen.getByLabelText('Filter by assignment type'), {
      target: { value: 'TEAM' },
    });
    await waitFor(() => {
      expect(mockSubmissionsQuery).toHaveBeenLastCalledWith(
        expect.objectContaining({ assignee_type: 'TEAM', page: 1 })
      );
    });

    // Open read-only Submission Detail modal
    fireEvent.click(screen.getByRole('button', { name: 'View Submission' }));
    expect(screen.getByText('Submission Record — WO-000201')).toBeInTheDocument();
    expect(screen.getByText('Check emergency stop button')).toBeInTheDocument();
    expect(screen.getByText('No')).toBeInTheDocument();
    expect(screen.getByText('E-stop sticky')).toBeInTheDocument();

    // In-app preview evidence
    fireEvent.click(screen.getByRole('button', { name: 'Preview estop.png' }));
    await waitFor(() => {
      expect(screen.getByTestId('evidence-preview-modal')).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByAltText('estop.png')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close evidence preview' }));

    // Download evidence directly
    fireEvent.click(screen.getByRole('button', { name: 'Download estop.png' }));
    await waitFor(() => {
      expect(mockDownloadEvidence).toHaveBeenCalledWith('wo-1', 'ev-1');
    });
  });

  it('renders loading, empty, and error states cleanly', () => {
    mockSubmissionsQuery.mockReturnValue({
      data: undefined,
      isLoading: true,
      isFetching: true,
      isError: false,
      refetch: vi.fn(),
    });
    const { rerender } = renderPage();
    expect(screen.getByText('Loading submission history...')).toBeInTheDocument();

    mockSubmissionsQuery.mockReturnValue({
      data: { items: [], total: 0, page: 1, page_size: 25 },
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: vi.fn(),
    });
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <SubmissionHistoryPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(
      screen.getByText('No submitted Work Order executions match your current filters.')
    ).toBeInTheDocument();

    mockSubmissionsQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isFetching: false,
      isError: true,
      error: { message: 'Access denied' },
      refetch: vi.fn(),
    });
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <SubmissionHistoryPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText('Unable to load Submission History')).toBeInTheDocument();
    expect(screen.getByText('Access denied')).toBeInTheDocument();
  });

  it('hides technician and team selectors for unscoped Technicians', () => {
    mockPerms = ['work_orders.read', 'assets.read', 'users.read', 'teams.read'];
    renderPage();
    expect(
      screen.getByText(
        'Read-only archive of your submitted Work Order checklist responses and attached evidence.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Filter by submitted technician')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Filter by assigned team')).not.toBeInTheDocument();
  });
});

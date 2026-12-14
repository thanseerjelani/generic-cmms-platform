import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SubmissionHistoryPage } from '@/features/work-orders/pages/SubmissionHistoryPage';

const mockListSubmissions = vi.fn();
const mockGetExecution = vi.fn();
const mockExecutionQuery = vi.fn();
let mockCalendarItems: Array<Record<string, unknown>> = [];

let mockPerms = [
  'work_orders.read',
  'work_orders.view_scoped',
  'assets.read',
  'pm.assignments.view',
  'users.read',
  'teams.read',
  'checklists.templates.view',
];

let mockRoles = ['MANAGER'];

vi.mock('@/store/auth.store', () => ({
  useAuthStore: () => ({
    user: {
      id: 'user-1',
      full_name: 'Planner One',
      roles: mockRoles,
      effective_permissions: mockPerms,
    },
    hasPermission: (p: string) => mockPerms.includes(p),
    hasAnyRole: (codes: string[]) =>
      codes.some((c) => mockRoles.includes(c.toUpperCase())),
  }),
}));

vi.mock('@/store/toast.store', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderQueries', () => ({
  useWorkOrderExecutionQuery: (...args: unknown[]) => mockExecutionQuery(...args),
}));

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
    completed_at: '2026-12-10T10:00:00Z',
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
          expected_value: 'Yes',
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
      boolean_value: true,
      numeric_value: null,
      text_value: null,
      remarks: null,
      status: 'SUBMITTED',
      submitted_at: '2026-12-10T10:00:00Z',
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
      occurrence_checkpoint_rule_id: null,
      evidence_type: 'PHOTO',
      file_object_id: 'file-1',
      file_name: 'proof.jpg',
      content_type: 'image/jpeg',
      file_size_bytes: 2048,
      checksum_sha256: 'abc',
      uploaded_by_user_id: 'tech-1',
      created_at: '2026-12-10T10:00:00Z',
      deleted_at: null,
    },
    {
      id: 'ev-2',
      work_order_id: 'wo-1',
      work_order_checklist_id: 'wocl-1',
      checklist_template_version_id: 'ver-1',
      template_checkpoint_id: 'cp-1',
      occurrence_checkpoint_rule_id: null,
      evidence_type: 'DOCUMENT',
      file_object_id: 'file-2',
      file_name: 'notes.pdf',
      content_type: 'application/pdf',
      file_size_bytes: 4096,
      checksum_sha256: 'def',
      uploaded_by_user_id: 'tech-1',
      created_at: '2026-12-10T10:01:00Z',
      deleted_at: null,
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

vi.mock('@/features/work-orders/api/workOrders.api', () => ({
  workOrdersApi: {
    listSubmissions: (...args: unknown[]) => mockListSubmissions(...args),
    getExecution: (...args: unknown[]) => mockGetExecution(...args),
  },
}));

vi.mock('@/features/preventive-maintenance/hooks/usePmQueries', () => ({
  usePmAssignableAssetsQuery: () => ({
    data: {
      items: [
        {
          id: 'asset-1',
          asset_code: 'CNC-01',
          name: 'CNC Lathe',
          status: 'ACTIVE',
        },
      ],
    },
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  usePmCalendarQuery: () => ({
    data: { items: mockCalendarItems, total: mockCalendarItems.length },
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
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

describe('SubmissionHistoryPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRoles = ['MANAGER'];
    mockPerms = [
      'work_orders.read',
      'work_orders.update',
      'work_orders.view_scoped',
      'assets.read',
      'pm.assignments.view',
      'users.read',
      'teams.read',
      'checklists.templates.view',
    ];
    mockCalendarItems = [];
    mockListSubmissions.mockResolvedValue({
      items: [sampleSubmissionRow],
      total: 1,
      page: 1,
      page_size: 200,
    });
    mockGetExecution.mockResolvedValue(sampleExecutionDetail);
    mockExecutionQuery.mockReturnValue({
      data: sampleExecutionDetail,
      isLoading: false,
      isError: false,
    });
  });

  it('renders the machines × days matrix with legend and month controls', async () => {
    renderPage();

    expect(await screen.findByTestId('submission-history-matrix')).toBeInTheDocument();
    expect(screen.getByText(/Fully completed/i)).toBeInTheDocument();
    expect(screen.getByText(/Not submitted \(today \/ past day\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Fully completed \(all checkpoints OK\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Partial \(any checkpoint no \/ wrong\)/i)).toBeInTheDocument();
    expect(screen.queryByText(/today after 5 PM/i)).not.toBeInTheDocument();
    expect(screen.getByText('Asset')).toBeInTheDocument();
    expect(screen.getByText(/Click row \/ day for checkpoints/i)).toBeInTheDocument();
    expect(screen.getByTestId('asset-filter')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Filter by asset/i })).toBeInTheDocument();
    expect(screen.getByText('Assets')).toBeInTheDocument();
    expect(await screen.findByText('CNC Lathe')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'month' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download PDF/i })).toBeInTheDocument();
    const todayCells = document.querySelectorAll('[data-today="true"]');
    expect(todayCells.length).toBeGreaterThan(0);
    expect(todayCells[0]?.className).toMatch(/bg-sky-100/);
  });

  it('shows Clear and resets to month + today when filters change', async () => {
    renderPage();
    await screen.findByTestId('submission-history-matrix');

    fireEvent.click(screen.getByRole('button', { name: 'year' }));
    expect(await screen.findByTestId('submission-clear-filters')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('submission-clear-filters'));
    expect(screen.getByRole('button', { name: 'month' }).className).toMatch(/bg-primary/);
    expect(screen.queryByTestId('submission-clear-filters')).not.toBeInTheDocument();
  });

  it('opens checkpoint detail modal when a completed cell is clicked', async () => {
    renderPage();

    await screen.findByText('CNC Lathe');

    await waitFor(() => {
      expect(mockListSubmissions).toHaveBeenCalled();
    });

    const cellBtn = await screen.findByRole('button', {
      name: /CNC Lathe on 2026-12-10/i,
    });
    fireEvent.click(cellBtn);

    expect(
      await screen.findByText(/CNC Lathe \(CNC-01\) — Checkpoints & Responses/i)
    ).toBeInTheDocument();
    expect(screen.getByText('Check emergency stop button')).toBeInTheDocument();
    expect(screen.getByText('Expected')).toBeInTheDocument();
    expect(screen.getByText('Yes')).toBeInTheDocument();
    expect(screen.getByText('yes')).toBeInTheDocument();
    expect(screen.getByText('Alex Tech')).toBeInTheDocument();
    expect(screen.getByText('Files')).toBeInTheDocument();
    const filesBtn = screen.getByRole('button', { name: /View 2 files for CP-01/i });
    fireEvent.click(filesBtn);
    expect(await screen.findByText('Attachments')).toBeInTheDocument();
    expect(screen.getByText('proof.jpg')).toBeInTheDocument();
    expect(screen.getByText('notes.pdf')).toBeInTheDocument();
    expect(screen.getAllByText('Download').length).toBe(2);
  });

  it('shows loading state while matrix data is fetching', async () => {
    mockListSubmissions.mockImplementation(() => new Promise(() => undefined));
    renderPage();
    expect(await screen.findByText('Loading submission history...')).toBeInTheDocument();
  });

  it('for technicians only lists machines from their submissions, not the full asset catalog', async () => {
    mockRoles = ['TECHNICIAN'];
    mockPerms = ['work_orders.read', 'pm.assignments.view', 'pm.occurrences.view'];
    renderPage();

    expect(await screen.findByText('CNC Lathe')).toBeInTheDocument();
    // Asset comes from their submission row (asset-1), not from a full assets.read catalog.
    expect(mockListSubmissions).toHaveBeenCalled();
    expect(await screen.findByText('Conforming')).toBeInTheDocument();
    expect(screen.getByText('Non-conforming')).toBeInTheDocument();
    expect(screen.queryByText(/Fully completed/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Partial/i)).not.toBeInTheDocument();
  });

  it('keeps a due day as Not submitted when the checklist is filed the next day', async () => {
    mockCalendarItems = [
      {
        asset_id: 'asset-1',
        due_at: '2026-12-10T08:00:00Z',
        asset_code_snapshot: 'CNC-01',
        asset_name_snapshot: 'CNC Lathe',
      },
    ];
    mockListSubmissions.mockResolvedValue({
      items: [
        {
          ...sampleSubmissionRow,
          submitted_at: '2026-12-11T10:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      page_size: 200,
    });
    renderPage();

    const dueDay = await screen.findByRole('button', {
      name: /CNC Lathe on 2026-12-10: Not submitted \(today \/ past day\)/i,
    });
    expect(dueDay).toBeInTheDocument();
    fireEvent.click(dueDay);
    expect(await screen.findByText('Not submitted')).toBeInTheDocument();
  });

  it('hides Download in attachments for technicians', async () => {
    mockRoles = ['TECHNICIAN'];
    mockPerms = ['work_orders.read', 'pm.assignments.view', 'pm.occurrences.view'];
    renderPage();

    await screen.findByText('CNC Lathe');
    const cellBtn = await screen.findByRole('button', {
      name: /CNC Lathe on 2026-12-10/i,
    });
    fireEvent.click(cellBtn);

    const filesBtn = await screen.findByRole('button', { name: /View 2 files for CP-01/i });
    fireEvent.click(filesBtn);

    expect(await screen.findByText('Attachments')).toBeInTheDocument();
    expect(screen.getByText('proof.jpg')).toBeInTheDocument();
    expect(screen.queryByText('Download')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View proof.jpg/i })).toBeInTheDocument();
  });
});

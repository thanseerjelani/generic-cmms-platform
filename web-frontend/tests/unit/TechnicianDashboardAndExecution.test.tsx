import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OperatorDashboardSection } from '@/features/dashboard/components/OperatorDashboardSection';
import { OverdueWorkOrdersModal } from '@/features/work-orders/components/dialogs/OverdueWorkOrdersModal';
import { WorkOrderActionBar } from '@/features/work-orders/components/WorkOrderActionBar';
import { WorkOrderExecutionPage } from '@/features/work-orders/pages/WorkOrderExecutionPage';
import type { WorkOrderDetail } from '@/features/work-orders/types/workOrder.types';

const mockListQuery = vi.fn();
const mockExecutionQuery = vi.fn();
const mockActionMutateAsync = vi.fn();
const mockSaveMutateAsync = vi.fn();
const mockUploadMutateAsync = vi.fn();
const mockDeleteMutateAsync = vi.fn();
const mockSubmitMutateAsync = vi.fn();

let mockPerms = ['work_orders.read', 'work_orders.start', 'work_orders.complete'];

vi.mock('@/store/auth.store', () => ({
  useAuthStore: (selector?: (s: Record<string, unknown>) => unknown) => {
    const state = {
      user: { id: 'tech-1', full_name: 'Alex Tech', effective_permissions: mockPerms },
      permissions: mockPerms,
      hasPermission: (p: string) => mockPerms.includes(p),
    };
    return selector ? selector(state) : state;
  },
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderQueries', () => ({
  useWorkOrdersListQuery: (...args: unknown[]) => mockListQuery(...args),
  useWorkOrderExecutionQuery: (...args: unknown[]) => mockExecutionQuery(...args),
  useWorkOrderDetailQuery: () => ({ data: undefined, isLoading: false }),
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderMutations', () => ({
  useWorkOrderActionMutation: () => ({ mutateAsync: mockActionMutateAsync, isPending: false }),
  useSaveExecutionResponsesMutation: () => ({ mutateAsync: mockSaveMutateAsync, isPending: false }),
  useUploadExecutionEvidenceMutation: () => ({
    mutateAsync: mockUploadMutateAsync,
    isPending: false,
  }),
  useDeleteExecutionEvidenceMutation: () => ({
    mutateAsync: mockDeleteMutateAsync,
    isPending: false,
  }),
  useSubmitExecutionMutation: () => ({ mutateAsync: mockSubmitMutateAsync, isPending: false }),
}));

function renderUi(ui: React.ReactElement, initialEntries = ['/']) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

const sampleExecution = {
  work_order: {
    id: 'wo-1',
    work_order_number: 'WO-000101',
    organization_id: 'org-1',
    title: 'Multi-Checklist PM — Lathe 04',
    description: null,
    work_type: 'PM',
    priority: 'HIGH',
    source_type: 'PM_OCCURRENCE',
    asset_id: 'asset-1',
    asset_code: 'LAT-04',
    asset_name: 'CNC Lathe 04',
    location_id: null,
    assignee_name: 'Alex Tech',
    status: 'IN_PROGRESS',
    requires_verification: true,
    requires_approval: false,
    approved_at: null,
    scheduled_start_at: '2026-12-10T08:00:00Z',
    due_at: '2026-12-10T12:00:00Z',
    started_at: '2026-12-10T08:15:00Z',
    completed_at: null,
    verified_at: null,
    closed_at: null,
    cancelled_at: null,
    cancellation_reason: null,
    active_assignment: {
      id: 'asgn-1',
      assignee_type: 'USER',
      user_id: 'tech-1',
      team_id: null,
      is_active: true,
      assigned_at: '2026-12-10T07:00:00Z',
    },
    pm_occurrence_id: 'occ-1',
    pm_schedule_id: 'sched-1',
    pm_assignment_batch_id: 'batch-1',
    created_at: '2026-12-10T07:00:00Z',
    updated_at: '2026-12-10T08:15:00Z',
    completion_notes: null,
    verification_notes: null,
    closure_notes: null,
    correlation_id: null,
    origin: null,
    assignments: [],
    status_history: [],
    checklist: {
      id: 'chk-1',
      checklist_template_id: 'tpl-1',
      checklist_template_version_id: 'ver-1',
      template_code_snapshot: 'CHK-CLEAN',
      template_name_snapshot: 'Cleaning & Housekeeping',
      version_number_snapshot: 1,
      is_multi_checklist: true,
      checklist_sources_snapshot: [
        {
          checklist_template_id: 'tpl-1',
          checklist_template_version_id: 'ver-1',
          checklist_template_code: 'CHK-CLEAN',
          checklist_template_name: 'Cleaning & Housekeeping',
          checklist_version_number: 1,
          display_order: 1,
        },
        {
          checklist_template_id: 'tpl-2',
          checklist_template_version_id: 'ver-2',
          checklist_template_code: 'CHK-LUB',
          checklist_template_name: 'Lubrication & Greasing',
          checklist_version_number: 2,
          display_order: 2,
        },
      ],
      checkpoint_rules_snapshot: [
        {
          occurrence_checkpoint_rule_id: 'ocr-1',
          schedule_checkpoint_rule_id: 'scr-1',
          checklist_template_id: 'tpl-1',
          checklist_template_version_id: 'ver-1',
          checklist_template_code: 'CHK-CLEAN',
          checklist_template_name: 'Cleaning & Housekeeping',
          checklist_version_number: 1,
          template_checkpoint_id: 'cp-1',
          checkpoint_code: 'CP-001',
          prompt: 'Verify chuck guard clean',
          response_type: 'BOOLEAN',
          is_required: true,
          instructions: 'Inspect and wipe chuck guard',
          unit: null,
          expected_value: 'Yes',
          display_order: 1,
          frequency_type: 'TIME_BASED',
          interval_value: 1,
          interval_unit: 'DAY',
          photo_evidence_policy: 'REQUIRED',
          video_evidence_policy: 'DISABLED',
          document_evidence_policy: 'OPTIONAL',
          rule_due_at: '2026-12-10T08:00:00Z',
        },
        {
          occurrence_checkpoint_rule_id: 'ocr-2',
          schedule_checkpoint_rule_id: 'scr-2',
          checklist_template_id: 'tpl-2',
          checklist_template_version_id: 'ver-2',
          checklist_template_code: 'CHK-LUB',
          checklist_template_name: 'Lubrication & Greasing',
          checklist_version_number: 2,
          template_checkpoint_id: 'cp-2',
          checkpoint_code: 'CP-002',
          prompt: 'Measure spindle oil pressure',
          response_type: 'NUMERIC',
          is_required: false,
          instructions: null,
          unit: 'PSI',
          expected_value: '45',
          display_order: 2,
          frequency_type: 'TIME_BASED',
          interval_value: 7,
          interval_unit: 'DAY',
          photo_evidence_policy: 'DISABLED',
          video_evidence_policy: 'DISABLED',
          document_evidence_policy: 'DISABLED',
          rule_due_at: '2026-12-10T08:00:00Z',
        },
      ],
      timezone_snapshot: 'UTC',
      created_at: '2026-12-10T07:00:00Z',
    },
  },
  responses: [],
  evidence: [],
  completeness: {
    total_checkpoints: 2,
    required_checkpoints: 1,
    required_answered: 0,
    required_unanswered: 1,
    optional_answered: 0,
    missing_required_photo_count: 1,
    missing_required_video_count: 0,
    missing_required_document_count: 0,
    missing_items: [
      {
        checklist_template_version_id: 'ver-1',
        template_checkpoint_id: 'cp-1',
        checkpoint_code: 'CP-001',
        reason: 'MISSING_REQUIRED_RESPONSE',
      },
      {
        checklist_template_version_id: 'ver-1',
        template_checkpoint_id: 'cp-1',
        checkpoint_code: 'CP-001',
        reason: 'MISSING_REQUIRED_PHOTO',
      },
    ],
    ready_for_submission: false,
  },
};

describe('Stage 5.3 — Technician Dashboard & Work Order Execution Frontend', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPerms = ['work_orders.read', 'work_orders.start', 'work_orders.complete'];
    mockListQuery.mockReturnValue({
      data: {
        items: [
          {
            ...sampleExecution.work_order,
            status: 'ASSIGNED',
            active_assignment: { assignee_type: 'USER', user_id: 'tech-1', team_id: null },
          },
          {
            ...sampleExecution.work_order,
            id: 'wo-2',
            work_order_number: 'WO-000102',
            title: 'Team Inspection — Mill 02',
            status: 'IN_PROGRESS',
            active_assignment: { assignee_type: 'TEAM', user_id: null, team_id: 'team-1' },
          },
        ],
        total: 2,
        page: 1,
        page_size: 10,
      },
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: vi.fn(),
    });
    mockExecutionQuery.mockReturnValue({
      data: sampleExecution,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
  });

  it('renders Technician Dashboard with Direct & Team assignments, filters, and Start/Continue actions', () => {
    renderUi(<OperatorDashboardSection canViewTeams />);
    expect(mockListQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        statuses: ['OPEN', 'ASSIGNED'],
        sort_by: 'created_at',
        sort_dir: 'desc',
      }),
      true
    );
    expect(screen.getByText('WO-000101')).toBeInTheDocument();
    expect(screen.getByText('WO-000102')).toBeInTheDocument();
    expect(screen.getByText('Direct')).toBeInTheDocument();
    expect(screen.getByText('Team')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start Work/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Continue Work/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter queue by assignment type'), {
      target: { value: 'TEAM' },
    });
    expect(mockListQuery).toHaveBeenCalledWith(
      expect.objectContaining({ assignee_type: 'TEAM' }),
      true
    );
  });

  it('renders Technician Dashboard error/retry and permission-denied states', () => {
    mockListQuery.mockReturnValueOnce({
      data: undefined,
      isLoading: false,
      isFetching: false,
      isError: true,
      error: { response: { status: 500 } },
      refetch: vi.fn(),
    });
    const { rerender } = renderUi(<OperatorDashboardSection canViewTeams={false} />);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();

    mockPerms = [];
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <OperatorDashboardSection canViewTeams={false} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText(/work_orders\.read/i)).toBeInTheDocument();
  });

  it('renders WorkOrderExecutionPage with multi-Checklist grouping, BOOLEAN false selection, Save Draft & 409 recovery', async () => {
    mockSaveMutateAsync.mockRejectedValueOnce({ response: { status: 409 } });

    renderUi(
      <Routes>
        <Route path="/work-orders/:workOrderId/execute" element={<WorkOrderExecutionPage />} />
      </Routes>,
      ['/work-orders/wo-1/execute']
    );

    expect(screen.getByText('CNC Lathe 04')).toBeInTheDocument();
    expect(screen.getByText('Cleaning & Housekeeping')).toBeInTheDocument();
    expect(screen.getByText('Lubrication & Greasing')).toBeInTheDocument();
    expect(screen.getByText('v2')).toBeInTheDocument();

    // Video upload is DISABLED for CP-001 -> must not render Upload Video
    expect(screen.queryByText(/Upload Video/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Upload Photo/i)).toBeInTheDocument();
    expect(screen.getByText(/Upload Document/i)).toBeInTheDocument();

    // Select explicit "No" (false) on BOOLEAN checkpoint + enter NUMERIC reading
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    fireEvent.change(screen.getByLabelText(/Numeric Reading/i), { target: { value: '44.5' } });

    // Trigger Save Draft -> simulated 409 Conflict preserves local unsaved answers
    fireEvent.click(screen.getByRole('button', { name: /Save Draft/i }));
    await waitFor(() => {
      expect(screen.getByText(/Version conflict detected/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'No' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText(/Numeric Reading/i)).toHaveValue('44.5');
  });

  it('locks execution read-only when Work Order is COMPLETED', () => {
    mockExecutionQuery.mockReturnValue({
      data: {
        ...sampleExecution,
        work_order: { ...sampleExecution.work_order, status: 'COMPLETED' },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    renderUi(
      <Routes>
        <Route path="/work-orders/:workOrderId/execute" element={<WorkOrderExecutionPage />} />
      </Routes>,
      ['/work-orders/wo-1/execute']
    );

    expect(screen.queryByRole('button', { name: /Save Draft/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Submit & Complete/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Execution responses and evidence are locked read-only/i)).toBeInTheDocument();
  });

  it('hides Start and displays approval needed message when requires_approval is true and not approved', () => {
    const unapprovedWorkOrder = {
      ...sampleExecution.work_order,
      status: 'ASSIGNED' as const,
      requires_approval: true,
      approved_at: null,
      started_at: null,
    };

    // 1. WorkOrderActionBar
    const { unmount: unmountActionBar } = renderUi(
      <WorkOrderActionBar
        workOrder={unapprovedWorkOrder as unknown as WorkOrderDetail}
        permissions={mockPerms}
      />
    );
    expect(screen.queryByRole('button', { name: /^Start$/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Approval needed before starting/i)).toBeInTheDocument();
    unmountActionBar();

    // 2. WorkOrderExecutionPage
    mockExecutionQuery.mockReturnValue({
      data: {
        ...sampleExecution,
        work_order: unapprovedWorkOrder,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    const { unmount: unmountExec } = renderUi(
      <Routes>
        <Route path="/work-orders/:workOrderId/execute" element={<WorkOrderExecutionPage />} />
      </Routes>,
      ['/work-orders/wo-1/execute']
    );
    expect(screen.queryByRole('button', { name: /Start Work/i })).not.toBeInTheDocument();
    expect(screen.getByText('Approval Needed')).toBeInTheDocument();
    expect(
      screen.getByText(/Approval needed: a Manager or Supervisor must approve this Work Order before execution can start\./i)
    ).toBeInTheDocument();
    unmountExec();

    // 3. OperatorDashboardSection
    mockListQuery.mockReturnValue({
      data: {
        items: [
          {
            ...unapprovedWorkOrder,
            checklist_count: 1,
            checkpoint_count: 2,
          },
        ],
        total: 1,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    renderUi(<OperatorDashboardSection canViewTeams={false} />);
    expect(screen.queryByRole('button', { name: /Start Work/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View/i })).toBeInTheDocument();
    expect(screen.getByText(/Approval Needed/i)).toBeInTheDocument();
  });

  it('pops OverdueWorkOrdersModal for Technician with overdue Work Orders and hides for Assigners', () => {
    window.sessionStorage.clear();
    mockPerms = ['work_orders.read', 'work_orders.start', 'work_orders.complete'];
    mockListQuery.mockReturnValue({
      data: {
        items: [
          {
            ...sampleExecution.work_order,
            id: 'wo-overdue-1',
            work_order_number: 'WO-000999',
            title: 'Overdue Pump Inspection',
            status: 'ASSIGNED',
            due_at: '2020-01-01T00:00:00Z',
          },
        ],
        total: 1,
      },
      isLoading: false,
      isError: false,
    });

    const { unmount } = renderUi(<OverdueWorkOrdersModal />);
    expect(screen.getByTestId('overdue-work-orders-modal')).toBeInTheDocument();
    expect(screen.getByText('Overdue Work Orders (1)')).toBeInTheDocument();
    expect(screen.getByText('WO-000999')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open/i })).toBeInTheDocument();
    unmount();

    // Manager/Supervisor with work_orders.assign should NOT see the technician login modal
    mockPerms = ['work_orders.read', 'work_orders.start', 'work_orders.assign'];
    renderUi(<OverdueWorkOrdersModal />);
    expect(screen.queryByTestId('overdue-work-orders-modal')).not.toBeInTheDocument();
  });
});

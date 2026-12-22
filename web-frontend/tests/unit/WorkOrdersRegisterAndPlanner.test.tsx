import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PmAssignmentsPage } from '@/features/preventive-maintenance/pages/PmAssignmentsPage';
import { WorkOrderDetailPage } from '@/features/work-orders/pages/WorkOrderDetailPage';
import { WorkOrdersPage } from '@/features/work-orders/pages/WorkOrdersPage';

const mockUseWorkOrdersListQuery = vi.fn();
const mockUseWorkOrderDetailQuery = vi.fn();
const mockActionMutateAsync = vi.fn();

let mockPermissions: string[] = [
  'work_orders.read',
  'work_orders.create',
  'work_orders.update',
  'work_orders.assign',
  'work_orders.start',
  'work_orders.complete',
  'work_orders.verify',
  'work_orders.close',
  'work_orders.cancel',
  'pm.assignments.view',
  'pm.assignments.create',
  'pm.occurrences.view',
];

vi.mock('@/store/auth.store', () => ({
  useAuthStore: () => ({
    user: {
      id: 'user-1',
      effective_permissions: mockPermissions,
    },
  }),
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderQueries', () => ({
  useWorkOrdersListQuery: (...args: unknown[]) => mockUseWorkOrdersListQuery(...args),
  useWorkOrderDetailQuery: (...args: unknown[]) => mockUseWorkOrderDetailQuery(...args),
  useWorkOrderExecutionQuery: () => ({ data: undefined, isLoading: false, isError: false }),
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderMutations', () => ({
  useWorkOrderActionMutation: () => ({
    mutateAsync: mockActionMutateAsync,
    isPending: false,
  }),
}));

vi.mock('@/features/assets/hooks/useAssetsQueries', () => ({
  useAssetsListQuery: () => ({ data: { items: [{ id: 'asset-1', asset_code: 'AST-001', name: 'CNC Mill 01' }] } }),
}));

vi.mock('@/features/users/hooks/useUsersQueries', () => ({
  useUsersListQuery: () => ({ data: { items: [{ id: 'user-2', full_name: 'Alex Tech', email: 'alex@test.com' }] } }),
}));

vi.mock('@/features/teams/hooks/useTeamsQueries', () => ({
  useTeamsListQuery: () => ({ data: [{ id: 'team-1', name: 'Mechanical Team' }] }),
}));

vi.mock('@/features/preventive-maintenance/hooks/usePmQueries', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/preventive-maintenance/hooks/usePmQueries')>();
  return {
    ...actual,
    usePmAssignableAssetsQuery: () => ({
      data: { items: [{ id: 'asset-1', asset_code: 'AST-001', name: 'CNC Mill 01' }] },
      isLoading: false,
    }),
    usePmAssignableUsersQuery: () => ({
      data: { items: [{ id: 'user-2', full_name: 'Alex Tech', email: 'alex@test.com' }] },
      isLoading: false,
    }),
    usePmAssignableTeamsQuery: () => ({
      data: [{ id: 'team-1', name: 'Mechanical Team' }],
      isLoading: false,
    }),
    usePmCalendarQuery: () => ({
    data: {
      from_at: '2026-12-01T00:00:00Z',
      to_at: '2026-12-31T23:59:59Z',
      items: [
        {
          item_type: 'OCCURRENCE',
          due_at: '2026-12-10T08:00:00Z',
          due_state: 'DUE_TODAY',
          is_overdue: false,
          organization_id: 'org-1',
          assignment_batch_id: 'batch-1',
          pm_schedule_id: 'sched-1',
          schedule_code: 'PMS-000001',
          asset_id: 'asset-1',
          asset_code_snapshot: 'AST-001',
          asset_name_snapshot: 'CNC Mill 01',
          location_id_snapshot: null,
          checklist_template_id: null,
          checklist_template_version_id: null,
          checklist_template_code_snapshot: null,
          checklist_template_name_snapshot: 'Multi-Checklist (2)',
          checklist_version_number_snapshot: null,
          is_multi_checklist: true,
          checklist_sources_snapshot: [
            {
              checklist_template_id: 'tpl-1',
              checklist_template_version_id: 'ver-1',
              checklist_template_code_snapshot: 'CHK-CLEAN',
              checklist_template_name_snapshot: 'Cleaning & Housekeeping',
              checklist_version_number_snapshot: 1,
              checkpoint_count: 1,
            },
            {
              checklist_template_id: 'tpl-2',
              checklist_template_version_id: 'ver-2',
              checklist_template_code_snapshot: 'CHK-LUB',
              checklist_template_name_snapshot: 'Lubrication & Greasing',
              checklist_version_number_snapshot: 2,
              checkpoint_count: 1,
            },
          ],
          assignee_type: 'TECHNICIAN',
          assignee_user_id: 'user-2',
          assignee_team_id: null,
          assignee_name_snapshot: 'Alex Tech',
          timezone_snapshot: 'UTC',
          occurrence_id: 'occ-1',
          occurrence_code: 'PMO-000001',
          occurrence_status: 'GENERATED',
          work_order_id: 'wo-1',
          checkpoint_count: 2,
          checkpoints: [
            {
              schedule_checkpoint_rule_id: 'rule-1',
              template_checkpoint_id: 'cp-1',
              checkpoint_code_snapshot: 'CP-001',
              checkpoint_name_snapshot: 'Wipe machine bed',
              sequence_no_snapshot: 1,
              trigger_type: 'TIME_BASED',
              frequency_interval: 1,
              frequency_unit: 'DAY',
              is_required_snapshot: true,
              checklist_template_name_snapshot: 'Cleaning & Housekeeping',
              checklist_version_number_snapshot: 1,
            },
          ],
        },
      ],
      total: 1,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  usePmTodaySummaryQuery: () => ({
    data: { date: '2026-12-10', total_checkpoints: 0, machine_count: 0, machines: [] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  usePmBatchesQuery: () => ({ data: { items: [], total: 0 }, isLoading: false }),
  };
});

function renderWithProviders(ui: React.ReactElement, initialEntries = ['/work-orders']) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const sampleWoSummary = {
  id: 'wo-1',
  organization_id: 'org-1',
  work_order_number: 'WO-000001',
  title: 'PM Inspection — CNC Mill 01',
  description: null,
  work_type: 'PREVENTIVE',
  priority: 'MEDIUM',
  source_type: 'PM_OCCURRENCE',
  status: 'IN_PROGRESS',
  asset_id: 'asset-1',
  asset_code: 'AST-001',
  asset_name: 'CNC Mill 01',
  location_id: null,
  due_at: '2026-12-10T08:00:00Z',
  started_at: '2026-12-10T07:00:00Z',
  completed_at: null,
  verified_at: null,
  closed_at: null,
  cancelled_at: null,
  require_approval_snapshot: false,
  require_verification_snapshot: true,
  approved_at: null,
  active_assignee_type: 'USER',
  active_assignee_user_id: 'user-2',
  active_assignee_team_id: null,
  assignee_name: 'Alex Tech',
  created_at: '2026-12-10T06:00:00Z',
  updated_at: '2026-12-10T07:00:00Z',
};

const sampleWoDetail = {
  ...sampleWoSummary,
  completion_notes: null,
  verification_notes: null,
  closure_notes: null,
  cancellation_reason: null,
  origin: {
    id: 'orig-1',
    work_order_id: 'wo-1',
    origin_type: 'PM_OCCURRENCE',
    pm_assignment_batch_id: 'batch-1',
    pm_schedule_id: 'sched-1',
    pm_occurrence_id: 'occ-1',
    occurrence_code_snapshot: 'PMO-000001',
    occurrence_due_at_snapshot: '2026-12-10T08:00:00Z',
    source_event_id: 'evt-1',
    source_correlation_id: 'corr-1',
    created_at: '2026-12-10T06:00:00Z',
  },
  checklist: {
    id: 'chk-1',
    work_order_id: 'wo-1',
    checklist_template_id: null,
    checklist_template_version_id: null,
    checklist_template_code_snapshot: null,
    checklist_template_name_snapshot: null,
    checklist_version_number_snapshot: null,
    is_multi_checklist: true,
    checklist_sources_snapshot: [
      {
        checklist_template_id: 'tpl-1',
        checklist_template_version_id: 'ver-1',
        checklist_template_code: 'CHK-CLEAN',
        checklist_template_name: 'Cleaning & Housekeeping',
        checklist_version_number: 1,
      },
      {
        checklist_template_id: 'tpl-2',
        checklist_template_version_id: 'ver-2',
        checklist_template_code: 'CHK-LUB',
        checklist_template_name: 'Lubrication & Greasing',
        checklist_version_number: 2,
      },
    ],
    timezone_snapshot: 'UTC',
    checkpoint_rules_snapshot: [
      {
        schedule_checkpoint_rule_id: 'rule-1',
        template_checkpoint_id: 'cp-1',
        checkpoint_code: 'CP-001',
        prompt: 'Wipe machine bed',
        display_order: 1,
        response_type: 'BOOLEAN',
        unit: null,
        min_value: null,
        max_value: null,
        is_required: true,
        require_photo: true,
        require_video: false,
        require_document: false,
        frequency_interval: 1,
        frequency_unit: 'DAY',
        checklist_template_id: 'tpl-1',
        checklist_template_version_id: 'ver-1',
        checklist_template_code: 'CHK-CLEAN',
        checklist_template_name: 'Cleaning & Housekeeping',
        checklist_version_number: 1,
      },
    ],
    created_at: '2026-12-10T06:00:00Z',
  },
  assignments: [],
  status_history: [
    {
      id: 'hist-1',
      work_order_id: 'wo-1',
      from_status: null,
      to_status: 'ASSIGNED',
      reason: 'Generated from PM Occurrence PMO-000001',
      actor_user_id: null,
      actor_name: null,
      created_at: '2026-12-10T06:00:00Z',
    },
    {
      id: 'hist-2',
      work_order_id: 'wo-1',
      from_status: 'ASSIGNED',
      to_status: 'IN_PROGRESS',
      reason: null,
      actor_user_id: 'user-2',
      actor_name: 'Alex Tech',
      created_at: '2026-12-10T07:00:00Z',
    },
  ],
};

describe('Stage S6 — Work Orders Register & PM Planner Corrections', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPermissions = [
      'work_orders.read',
      'work_orders.start',
      'work_orders.complete',
      'work_orders.verify',
      'work_orders.close',
      'work_orders.cancel',
      'pm.assignments.view',
      'pm.occurrences.view',
    ];
    mockUseWorkOrdersListQuery.mockReturnValue({
      data: { items: [sampleWoSummary], total: 1, page: 1, page_size: 10 },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    mockUseWorkOrderDetailQuery.mockReturnValue({
      data: sampleWoDetail,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
  });

  it('renders WorkOrdersPage with tabs, row data, and switches statuses filter on Active/Completed/History tabs', () => {
    renderWithProviders(<WorkOrdersPage />);
    expect(screen.getByRole('tab', { name: 'All Work Orders' })).toBeInTheDocument();
    expect(screen.getByTestId('work-orders-list-view')).toBeInTheDocument();
    expect(screen.getByLabelText('Rows per page')).toHaveValue('10');
    expect(mockUseWorkOrdersListQuery).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, page_size: 10 }),
    );
    expect(screen.getByText('WO-000001')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Sort work orders'), {
      target: { value: 'due_at:asc' },
    });
    expect(mockUseWorkOrdersListQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort_by: 'due_at', sort_dir: 'asc', page: 1, page_size: 10 }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Grid' }));
    expect(screen.getByTestId('work-orders-grid-view')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    expect(screen.getByTestId('work-orders-list-view')).toBeInTheDocument();
    expect(screen.getAllByText(/CNC Mill 01/i).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('tab', { name: 'Active' }));
    expect(mockUseWorkOrdersListQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ statuses: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'] }),
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Completed' }));
    expect(mockUseWorkOrdersListQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ statuses: ['COMPLETED', 'VERIFIED'] }),
    );

    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    expect(mockUseWorkOrdersListQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ statuses: ['CLOSED', 'CANCELLED'] }),
    );
  });

  it('renders empty, loading, error, and permission-denied states on WorkOrdersPage', () => {
    mockUseWorkOrdersListQuery.mockReturnValueOnce({
      data: { items: [], total: 0, page: 1, page_size: 10 },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    const { rerender } = renderWithProviders(<WorkOrdersPage />);
    expect(screen.getByText('No Work Orders found')).toBeInTheDocument();

    mockUseWorkOrdersListQuery.mockReturnValueOnce({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { response: { status: 403 } },
      refetch: vi.fn(),
    });
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <WorkOrdersPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(
      screen.getByText('Access denied: you do not have permission to view Work Orders.'),
    ).toBeInTheDocument();
  });

  it('renders WorkOrderDetailPage with multi-Checklist sources, checkpoint rules, lifecycle timeline, and state-aware actions', () => {
    renderWithProviders(
      <Routes>
        <Route path="/work-orders/:workOrderId" element={<WorkOrderDetailPage />} />
      </Routes>,
      ['/work-orders/wo-1'],
    );

    expect(screen.getByText('WO-000001')).toBeInTheDocument();
    expect(screen.getByText(/Multi-Checklist/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Cleaning & Housekeeping/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Lubrication & Greasing/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Wipe machine bed')).toBeInTheDocument();
    expect(screen.getAllByText('Alex Tech').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Complete' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hold' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('renders PM Assignments Quick Detail Strip with multi-Checklist sources and direct Work Order link', () => {
    renderWithProviders(<PmAssignmentsPage />);
    // Click on the calendar item card in the calendar grid
    const card = screen.getByText('CNC Mill 01');
    fireEvent.click(card);

    expect(screen.getByText(/CHK-CLEAN · Cleaning & Housekeeping \(v1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/CHK-LUB · Lubrication & Greasing \(v2\)/i)).toBeInTheDocument();
    const woLink = screen.getByRole('link', { name: /WO-000001/i });
    expect(woLink).toHaveAttribute('href', '/work-orders/wo-1');
  });
});

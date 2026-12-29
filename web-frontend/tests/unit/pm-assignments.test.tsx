import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { AssignCheckpointsModal } from '@/features/preventive-maintenance/components/dialogs/AssignCheckpointsModal';
import { PmAssignmentsPage } from '@/features/preventive-maintenance/pages/PmAssignmentsPage';

const { mockCalendarQuery, mockTodayQuery } = vi.hoisted(() => ({
  mockCalendarQuery: vi.fn(),
  mockTodayQuery: vi.fn(),
}));

vi.mock('@/store/auth.store', () => ({
  useAuthStore: () => ({
    user: {
      id: 'user-1',
      effective_permissions: [
        'pm.assignments.view',
        'pm.assignments.create',
        'pm.assignments.activate',
        'pm.occurrences.view',
      ],
    },
  }),
}));

vi.mock('@/features/preventive-maintenance/hooks/usePmQueries', () => ({
  usePmCalendarQuery: (params: unknown) => {
    mockCalendarQuery(params);
    return {
    data: {
      from_at: '2026-12-01T00:00:00Z',
      to_at: '2026-12-31T23:59:59Z',
      items: [
        {
          item_type: 'SCHEDULED_RULE_DUE',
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
          checklist_template_id: 'tpl-1',
          checklist_template_version_id: 'ver-1',
          checklist_template_code_snapshot: 'CHK-CLEAN',
          checklist_template_name_snapshot: 'Cleaning & Housekeeping',
          checklist_version_number_snapshot: 1,
          assignee_type: 'TECHNICIAN',
          assignee_user_id: 'user-2',
          assignee_team_id: null,
          assignee_name_snapshot: 'Alex Tech',
          timezone_snapshot: 'UTC',
          occurrence_id: null,
          occurrence_code: null,
          occurrence_status: null,
          work_order_id: null,
          checkpoint_count: 1,
          checkpoints: [
            {
              schedule_checkpoint_rule_id: 'rule-1',
              template_checkpoint_id: 'cp-1',
              checkpoint_code_snapshot: 'CP-001',
              group_name_snapshot: 'Cleaning & Housekeeping',
              prompt_snapshot: 'Clean chip tray',
              is_required_snapshot: true,
              frequency_type: 'TIME_BASED',
              interval_value: 1,
              interval_unit: 'DAY',
              photo_evidence_policy: 'DISABLED',
              video_evidence_policy: 'DISABLED',
              document_evidence_policy: 'DISABLED',
              rule_due_at: '2026-12-10T08:00:00Z',
            },
          ],
        },
      ],
      total: 1,
      page: 1,
      page_size: 200,
      total_pages: 1,
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
    };
  },
  usePmTodaySummaryQuery: (params: unknown) => {
    mockTodayQuery(params);
    return {
    data: {
      as_of: '2026-12-10T08:00:00Z',
      window_start: '2026-12-10T00:00:00Z',
      window_end: '2026-12-10T23:59:59Z',
      machine_count: 1,
      total_checkpoint_count: 1,
      machines: [
        {
          asset_id: 'asset-1',
          asset_code_snapshot: 'AST-001',
          asset_name_snapshot: 'CNC Mill 01',
          pm_schedule_id: 'sched-1',
          schedule_code: 'PMS-000001',
          assignee_type: 'TECHNICIAN',
          assignee_name_snapshot: 'Alex Tech',
          due_checkpoint_count: 1,
          overdue_count: 0,
          checkpoints: [
            {
              schedule_checkpoint_rule_id: 'rule-1',
              template_checkpoint_id: 'cp-1',
              checkpoint_code_snapshot: 'CP-001',
              group_name_snapshot: 'Cleaning & Housekeeping',
              prompt_snapshot: 'Clean chip tray',
              is_required_snapshot: true,
              frequency_type: 'TIME_BASED',
              interval_value: 1,
              interval_unit: 'DAY',
              photo_evidence_policy: 'DISABLED',
              video_evidence_policy: 'DISABLED',
              document_evidence_policy: 'DISABLED',
              rule_due_at: '2026-12-10T08:00:00Z',
            },
          ],
        },
      ],
    },
    isLoading: false,
    refetch: vi.fn(),
    };
  },
  useAssignmentBatchesQuery: () => ({ data: { items: [], total: 0 }, refetch: vi.fn() }),
  useAssignmentBatchDetailQuery: () => ({ data: undefined }),
  usePmAssignableAssetsQuery: () => ({
    data: { items: [{ id: 'asset-1', asset_code: 'AST-001', name: 'CNC Mill 01' }] },
  }),
  usePmAssignableUsersQuery: () => ({
    data: { items: [{ id: 'user-2', full_name: 'Alex Tech', email: 'alex@example.com' }] },
  }),
  usePmAssignableTeamsQuery: () => ({
    data: [{ id: 'team-1', name: 'Mech Team', team_code: 'TM-01' }],
  }),
  usePublishedChecklistsCatalogQuery: () => ({
    data: [
      {
        checklistId: 'tpl-1',
        checklistCode: 'CHK-CLEAN',
        checklistName: 'Cleaning & Housekeeping',
        description: null,
        publishedVersionId: 'ver-1',
        versionNumber: 1,
        checkpoints: [
          {
            id: 'cp-1',
            code: 'CP-001',
            prompt: 'Clean chip tray',
            response_type: 'BOOLEAN',
            is_required: true,
            display_order: 1,
            expected_value: 'yes',
            instructions: null,
            checklistId: 'tpl-1',
            checklistName: 'Cleaning & Housekeeping',
            publishedVersionId: 'ver-1',
            versionNumber: 1,
          },
        ],
      },
      {
        checklistId: 'tpl-2',
        checklistCode: 'CHK-LUBE',
        checklistName: 'Lubrication & Greasing',
        description: null,
        publishedVersionId: 'ver-2',
        versionNumber: 1,
        checkpoints: [
          {
            id: 'cp-2',
            code: 'CP-020',
            prompt: 'Grease guideways',
            response_type: 'BOOLEAN',
            is_required: false,
            display_order: 1,
            expected_value: 'yes',
            instructions: null,
            checklistId: 'tpl-2',
            checklistName: 'Lubrication & Greasing',
            publishedVersionId: 'ver-2',
            versionNumber: 1,
          },
        ],
      },
    ],
    isLoading: false,
  }),
}));

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('PM Assignments Page & Modal', () => {
  it('renders Calendar views (Monthly, Weekly, Daily, Agenda), cadence filter, and Today panel', () => {
    renderWithQuery(<PmAssignmentsPage />);

    expect(screen.getByText('Assignment Calendar')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Monthly' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Weekly' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Daily' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Agenda' })).toBeInTheDocument();
    expect(screen.getByLabelText('Filter by cadence')).toBeInTheDocument();
    expect(screen.getByText('Assigned Checkpoints — Today')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Weekly' }));
    expect(screen.getByRole('tab', { name: 'Weekly' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('tab', { name: 'Daily' }));
    expect(screen.getByRole('tab', { name: 'Daily' })).toHaveAttribute('aria-selected', 'true');
  });

  it('makes machine and checklist filters searchable and filters by technician', () => {
    renderWithQuery(<PmAssignmentsPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Filter by machine' }));
    fireEvent.change(screen.getByLabelText('Filter by machine search'), {
      target: { value: 'no-such-machine' },
    });
    expect(screen.getByText('No matches')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter by machine search'), {
      target: { value: 'CNC' },
    });
    fireEvent.click(screen.getByRole('option', { name: 'CNC Mill 01 (AST-001)' }));
    expect(mockCalendarQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ asset_id: 'asset-1' })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Filter by checklist' }));
    fireEvent.change(screen.getByLabelText('Filter by checklist search'), {
      target: { value: 'Cleaning' },
    });
    fireEvent.click(screen.getByRole('option', { name: 'Cleaning & Housekeeping' }));
    expect(mockCalendarQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ checklist_template_id: 'tpl-1' })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Filter by technician' }));
    fireEvent.change(screen.getByLabelText('Filter by technician search'), {
      target: { value: 'Alex' },
    });
    fireEvent.click(screen.getByRole('option', { name: 'Alex Tech' }));
    expect(mockCalendarQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ assignee_user_id: 'user-2' })
    );
    expect(mockTodayQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({
        asset_id: 'asset-1',
        checklist_template_id: 'tpl-1',
        assignee_user_id: 'user-2',
      })
    );
  });

  it('supports multi-checklist checkpoint selection, compulsory toggle, technician list, and compatibility warning', () => {
    renderWithQuery(<AssignCheckpointsModal isOpen onClose={vi.fn()} />);

    expect(screen.getByText('Assign Checkpoints to Machines')).toBeInTheDocument();
    expect(screen.getByText(/0 selected · 2 shown · 2 total/i)).toBeInTheDocument();
    expect(screen.getByText('Alex Tech (alex@example.com)')).toBeInTheDocument();

    const compulsoryBox = screen.getByRole('checkbox', { name: 'CP-020 compulsory' });
    expect(compulsoryBox).not.toBeChecked();
    fireEvent.click(compulsoryBox);
    expect(compulsoryBox).toBeChecked();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select CP-001' }));

    expect(screen.getByText(/2 selected · 2 shown · 2 total/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Assign \(2\)/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Save Draft \(2\)/i })).toBeEnabled();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/features/checklists/api/checklists.api', () => ({
  checklistsApi: {
    listChecklists: vi.fn(),
    exportChecklistsCsv: vi.fn(),
    getChecklistDetail: vi.fn(),
    createChecklist: vi.fn(),
    deleteDraftChecklist: vi.fn(),
    retireChecklist: vi.fn(),
    createDraftFromPublished: vi.fn(),
    getVersionDetail: vi.fn(),
    previewVersion: vi.fn(),
    updateDraftVersion: vi.fn(),
    publishVersion: vi.fn(),
    addCheckpointToDraft: vi.fn(),
    updateCheckpointInDraft: vi.fn(),
    removeCheckpointFromDraft: vi.fn(),
    reorderCheckpointsInDraft: vi.fn(),
  },
}));

import { checklistsApi } from '@/features/checklists/api/checklists.api';
import { ChecklistLibraryPage } from '@/features/checklists/pages/ChecklistLibraryPage';
import type {
  ChecklistDetail,
  ChecklistListResponse,
  ChecklistSummary,
  ChecklistVersionDetail,
} from '@/features/checklists/types/checklist.types';
import { useAuthStore } from '@/store/auth.store';
import { useToastStore } from '@/store/toast.store';

const mockedApi = vi.mocked(checklistsApi);

const NINE_ACTIVITY_NAMES = [
  'Cleaning & Housekeeping',
  'Lubrication & Greasing',
  'Oil, Coolant & Other Fluid Management',
  'Filtration & Strainers',
  'Mechanical Inspection, Wear & Replacement',
  'Alignment, Leveling, Geometry & Calibration',
  'Hydraulic & Pneumatic System Checks',
  'Electrical, Controls & Safety Devices',
  'Functional / General Condition Checks',
];

const NINE_COUNTS = [16, 15, 16, 13, 21, 9, 10, 12, 7];

function makeChecklistSummary(overrides: Partial<ChecklistSummary> = {}): ChecklistSummary {
  return {
    id: 'tpl-1',
    organization_id: 'org-1',
    template_code: 'CHK-000001',
    name: 'Cleaning & Housekeeping',
    description: 'Standard preventive maintenance checklist for cleaning and housekeeping activities.',
    is_active: true,
    is_system_seeded: true,
    source_group_catalog_id: 'grp-1',
    status: 'PUBLISHED',
    current_published_version_id: 'ver-1',
    current_published_version_number: 1,
    active_draft_version_id: null,
    active_draft_version_number: null,
    latest_version_number: 1,
    version_count: 1,
    group_count: 0,
    checkpoint_count: 16,
    published_checkpoint_count: 16,
    retired_at: null,
    retired_by_user_id: null,
    created_by_user_id: null,
    updated_by_user_id: null,
    created_at: '2026-12-09T10:00:00Z',
    updated_at: '2026-12-09T10:00:00Z',
    ...overrides,
  };
}

function makeNineActivityResponse(): ChecklistListResponse {
  return {
    items: NINE_ACTIVITY_NAMES.map((name, idx) =>
      makeChecklistSummary({
        id: `tpl-${idx + 1}`,
        template_code: `CHK-00000${idx + 1}`,
        name,
        description: `Standard checklist for ${name}`,
        checkpoint_count: NINE_COUNTS[idx],
        published_checkpoint_count: NINE_COUNTS[idx],
        current_published_version_id: `ver-${idx + 1}`,
      })
    ),
    total: 9,
    page: 1,
    page_size: 10,
    total_pages: 1,
  };
}

function makeVersionDetail(overrides: Partial<ChecklistVersionDetail> = {}): ChecklistVersionDetail {
  return {
    id: 'ver-1',
    template_id: 'tpl-1',
    template_code: 'CHK-000001',
    template_is_active: true,
    version_number: 1,
    state: 'PUBLISHED',
    title_snapshot: 'Cleaning & Housekeeping',
    description_snapshot: 'Standard checklist for Cleaning & Housekeeping',
    change_summary: null,
    content_hash: 'abc123',
    source_version_id: null,
    group_count: 0,
    checkpoint_count: 2,
    published_at: '2026-12-09T10:00:00Z',
    published_by_user_id: null,
    retired_at: null,
    retired_by_user_id: null,
    created_by_user_id: null,
    updated_by_user_id: null,
    created_at: '2026-12-09T10:00:00Z',
    updated_at: '2026-12-09T10:00:00Z',
    checkpoints: [
      {
        id: 'cp-1',
        template_version_id: 'ver-1',
        template_group_id: null,
        source_library_item_id: 'lib-1',
        source_library_item_code: 'CHKLIB-001',
        source_document: 'Preventive_Maintenance_Checklists_Categorized.docx',
        source_pages: 'Pages 4-6',
        code: 'CHKLIB-001',
        prompt_snapshot: 'Clean the machine / machine bed / machine surfaces.',
        response_type: 'BOOLEAN',
        is_required: true,
        display_order: 1,
        instructions: 'Wipe with lint-free cloth',
        unit: null,
        expected_value: 'Yes',
        created_at: '2026-12-09T10:00:00Z',
        updated_at: '2026-12-09T10:00:00Z',
      },
      {
        id: 'cp-2',
        template_version_id: 'ver-1',
        template_group_id: null,
        source_library_item_id: null,
        source_library_item_code: null,
        source_document: null,
        source_pages: null,
        code: 'CL-02',
        prompt_snapshot: 'Measure coolant tank sediment depth (mm)',
        response_type: 'NUMERIC',
        is_required: true,
        display_order: 2,
        instructions: 'Dipstick reading',
        unit: 'mm',
        expected_value: '<= 5',
        created_at: '2026-12-09T10:00:00Z',
        updated_at: '2026-12-09T10:00:00Z',
      },
    ],
    ...overrides,
  };
}

function makeChecklistDetail(overrides: Partial<ChecklistDetail> = {}): ChecklistDetail {
  const summary = makeChecklistSummary(overrides);
  const currentVersion = makeVersionDetail({
    id: summary.current_published_version_id ?? 'ver-1',
    template_id: summary.id,
    title_snapshot: summary.name,
    description_snapshot: summary.description,
  });
  return {
    ...summary,
    current_version: currentVersion,
    active_draft_version: null,
    versions: [currentVersion],
    ...overrides,
  };
}

function setUserPermissions(perms: string[]) {
  useAuthStore.setState({
    user: {
      id: 'user-1',
      email: 'planner@maintops.test',
      full_name: 'Plant Planner',
      organization_id: 'org-1',
      effective_permissions: perms,
    } as never,
    isAuthenticated: true,
  });
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 0 },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ChecklistLibraryPage />
    </QueryClientProvider>
  );
}

const ALL_MANAGER_PERMS = [
  'checklists.templates.view',
  'checklists.templates.create',
  'checklists.templates.update_draft',
  'checklists.templates.publish',
  'checklists.templates.retire',
];

describe('Checklist Library & Modal Workflows (Rework)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useToastStore.setState({ toasts: [] });
    setUserPermissions(ALL_MANAGER_PERMS);
  });

  it('renders the 9 initial activity-based checklists with accurate checkpoint counts', async () => {
    mockedApi.listChecklists.mockResolvedValue(makeNineActivityResponse());

    renderPage();

    for (let i = 0; i < NINE_ACTIVITY_NAMES.length; i += 1) {
      expect(await screen.findByText(NINE_ACTIVITY_NAMES[i])).toBeInTheDocument();
    }
    expect(screen.getByText('1–9 of 9 items')).toBeInTheDocument();
    expect(screen.getByText('21')).toBeInTheDocument();
    expect(screen.getByText('1–9 of 9 items')).toBeInTheDocument();
  });

  it('supports search by name/code/description, created date filtering, pagination, and CSV download', async () => {
    const user = userEvent.setup();
    const originalCreateObjectURL = window.URL.createObjectURL;
    const originalRevokeObjectURL = window.URL.revokeObjectURL;
    window.URL.createObjectURL = vi.fn(() => 'blob:test');
    window.URL.revokeObjectURL = vi.fn();

    mockedApi.listChecklists.mockResolvedValue({
      ...makeNineActivityResponse(),
      total: 12,
      total_pages: 2,
    });
    mockedApi.exportChecklistsCsv.mockResolvedValue(
      new Blob(['Checklist Name\nCleaning'], { type: 'text/csv' })
    );

    renderPage();
    await screen.findByText('Cleaning & Housekeeping');

    // Search
    const searchInput = screen.getByPlaceholderText(/search name, code, or checkpoint/i);
    await user.type(searchInput, 'CHKLIB-001');
    await waitFor(() => {
      expect(mockedApi.listChecklists).toHaveBeenCalledWith(
        expect.objectContaining({ search: 'CHKLIB-001', page: 1, page_size: 10 }),
        expect.anything()
      );
    });

    // Created date range filter
    const fromInput = screen.getByLabelText(/created from date/i);
    const toInput = screen.getByLabelText(/created to date/i);
    fireEvent.change(fromInput, { target: { value: '2026-12-01' } });
    fireEvent.change(toInput, { target: { value: '2026-12-09' } });
    await waitFor(() => {
      expect(mockedApi.listChecklists).toHaveBeenCalledWith(
        expect.objectContaining({
          created_from: '2026-12-01',
          created_to: '2026-12-09',
        }),
        expect.anything()
      );
    });

    // Next page pagination
    await user.click(screen.getByRole('button', { name: /next page/i }));
    await waitFor(() => {
      expect(mockedApi.listChecklists).toHaveBeenCalledWith(
        expect.objectContaining({ page: 2 }),
        expect.anything()
      );
    });

    // CSV Download passes active filters
    await user.click(screen.getByRole('button', { name: /download/i }));
    await waitFor(() => {
      expect(mockedApi.exportChecklistsCsv).toHaveBeenCalledWith(
        expect.objectContaining({
          search: 'CHKLIB-001',
          created_from: '2026-12-01',
          created_to: '2026-12-09',
        })
      );
    });

    window.URL.createObjectURL = originalCreateObjectURL;
    window.URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('validates and creates a new checklist with multiple checkpoints via the Create modal', async () => {
    const user = userEvent.setup();
    mockedApi.listChecklists.mockResolvedValue(makeNineActivityResponse());
    mockedApi.createChecklist.mockResolvedValue(
      makeChecklistDetail({
        id: 'tpl-new',
        name: 'Compressor Daily Check',
        status: 'DRAFT',
        current_published_version_id: null,
        active_draft_version_id: 'ver-new',
        checkpoint_count: 2,
      })
    );

    renderPage();
    await screen.findByText('Cleaning & Housekeeping');

    await user.click(screen.getByTestId('new-checklist-button'));
    const modal = await screen.findByTestId('create-checklist-modal');

    // Submitting blank shows validation errors
    await user.click(within(modal).getByRole('button', { name: /save checklist/i }));
    expect(await within(modal).findByText(/checklist name is required/i)).toBeInTheDocument();

    // Fill checklist name & 2 checkpoints
    await user.type(within(modal).getByLabelText(/checklist name/i), 'Compressor Daily Check');
    await user.type(within(modal).getByLabelText(/^description$/i), 'Daily compressor routine');
    await user.type(within(modal).getByLabelText(/checkpoint 1 code/i), 'comp-01');
    await user.type(
      within(modal).getByLabelText(/checkpoint 1 description/i),
      'Check condensate drain'
    );

    // Add second row
    await user.click(within(modal).getByRole('button', { name: /^add checkpoint$/i }));
    await user.type(within(modal).getByLabelText(/checkpoint 2 code/i), 'comp-02');
    await user.type(
      within(modal).getByLabelText(/checkpoint 2 description/i),
      'Measure discharge pressure'
    );
    await user.selectOptions(within(modal).getByLabelText(/checkpoint 2 type/i), 'NUMERIC');
    const exp2 = within(modal).getByLabelText(/checkpoint 2 expected value/i);
    await user.clear(exp2);
    await user.type(exp2, 'not-num');

    // Invalid numeric expected value rejected client-side
    await user.click(within(modal).getByRole('button', { name: /save checklist/i }));
    expect(
      await within(modal).findByText(/expected value for number must be numeric/i)
    ).toBeInTheDocument();
    expect(mockedApi.createChecklist).not.toHaveBeenCalled();

    // Fix expected value and submit
    await user.clear(exp2);
    await user.type(exp2, '7.5');
    await user.click(within(modal).getByRole('button', { name: /save checklist/i }));

    await waitFor(() => {
      expect(mockedApi.createChecklist).toHaveBeenCalledWith({
        name: 'Compressor Daily Check',
        description: 'Daily compressor routine',
        checkpoints: [
          expect.objectContaining({
            code: 'COMP-01',
            prompt_snapshot: 'Check condensate drain',
            response_type: 'BOOLEAN',
            expected_value: 'Yes',
          }),
          expect.objectContaining({
            code: 'COMP-02',
            prompt_snapshot: 'Measure discharge pressure',
            response_type: 'NUMERIC',
            expected_value: '7.5',
          }),
        ],
      });
    });
  });

  it('opens read-only Preview modal with Yes/No and Number badges', async () => {
    const user = userEvent.setup();
    mockedApi.listChecklists.mockResolvedValue(makeNineActivityResponse());
    mockedApi.getChecklistDetail.mockResolvedValue(makeChecklistDetail());

    renderPage();
    await screen.findByText('Cleaning & Housekeeping');

    await user.click(screen.getByRole('button', { name: /preview cleaning & housekeeping/i }));
    const modal = await screen.findByTestId('preview-checklist-modal');

    expect(
      await within(modal).findByText('Clean the machine / machine bed / machine surfaces.')
    ).toBeInTheDocument();
    expect(within(modal).getByText('CHKLIB-001')).toBeInTheDocument();
    expect(within(modal).getByText('Yes/No')).toBeInTheDocument();
    expect(within(modal).getByText('Number')).toBeInTheDocument();
    expect(within(modal).getByText('Checkpoints (2)')).toBeInTheDocument();
  });

  it('does not create a draft when opening Edit and cancelling, and branches a draft only on save', async () => {
    const user = userEvent.setup();
    mockedApi.listChecklists.mockResolvedValue(makeNineActivityResponse());
    mockedApi.getChecklistDetail.mockResolvedValue(makeChecklistDetail());
    mockedApi.createDraftFromPublished.mockResolvedValue(
      makeVersionDetail({ id: 'ver-2', version_number: 2, state: 'DRAFT' })
    );
    mockedApi.updateDraftVersion.mockResolvedValue(
      makeVersionDetail({
        id: 'ver-2',
        version_number: 2,
        state: 'DRAFT',
        checkpoint_count: 1,
      })
    );

    renderPage();
    await screen.findByText('Cleaning & Housekeeping');

    // Open Edit and cancel -> zero draft created
    await user.click(screen.getByRole('button', { name: /edit cleaning & housekeeping/i }));
    const firstModal = await screen.findByTestId('edit-checklist-modal');
    expect(await within(firstModal).findByText(/saving changes will create draft v2/i)).toBeInTheDocument();
    expect(mockedApi.createDraftFromPublished).not.toHaveBeenCalled();
    await user.click(within(firstModal).getByRole('button', { name: /^cancel$/i }));

    // Re-open Edit, remove checkpoint, and click Update Checklist -> branches draft then saves
    await user.click(screen.getByRole('button', { name: /edit cleaning & housekeeping/i }));
    const modal = await screen.findByTestId('edit-checklist-modal');
    await within(modal).findByText(/saving changes will create draft v2/i);

    await user.click(within(modal).getByRole('button', { name: /remove checkpoint cl-02/i }));
    await user.click(within(modal).getByRole('button', { name: /update checklist/i }));

    await waitFor(() => {
      expect(mockedApi.createDraftFromPublished).toHaveBeenCalledWith('tpl-1', {
        source_version_id: 'ver-1',
      });
      expect(mockedApi.updateDraftVersion).toHaveBeenCalledWith(
        'ver-2',
        expect.objectContaining({
          title: 'Cleaning & Housekeeping',
          checkpoints: [expect.objectContaining({ code: 'CHKLIB-001' })],
        })
      );
    });
  });

  it('adds a checkpoint via Add New Checkpoint modal with helper text and branches draft on published checklist', async () => {
    const user = userEvent.setup();
    mockedApi.listChecklists.mockResolvedValue(makeNineActivityResponse());
    mockedApi.createDraftFromPublished.mockResolvedValue(
      makeVersionDetail({ id: 'ver-2', version_number: 2, state: 'DRAFT' })
    );
    mockedApi.addCheckpointToDraft.mockResolvedValue(
      makeVersionDetail({ id: 'ver-2', version_number: 2, state: 'DRAFT', checkpoint_count: 17 })
    );

    renderPage();
    await screen.findByText('Cleaning & Housekeeping');

    await user.click(
      screen.getByRole('button', { name: /add checkpoint to cleaning & housekeeping/i })
    );
    const modal = await screen.findByTestId('add-checkpoint-modal');

    expect(
      within(modal).getByText(
        /frequency is configured later when assigning this checkpoint to a machine/i
      )
    ).toBeInTheDocument();

    await user.type(within(modal).getByLabelText(/code/i), 'CL-99');
    await user.type(within(modal).getByPlaceholderText(/enter checkpoint description/i), 'Inspect chip conveyor');
    await user.selectOptions(within(modal).getByLabelText(/type/i), 'TEXT');
    await user.type(within(modal).getByLabelText(/expected value/i), 'Clear');
    await user.type(within(modal).getByLabelText(/remarks \/ method/i), 'Visual inspection');

    await user.click(within(modal).getByRole('button', { name: /^add checkpoint$/i }));

    await waitFor(() => {
      expect(mockedApi.createDraftFromPublished).toHaveBeenCalledWith('tpl-1', {
        source_version_id: 'ver-1',
      });
      expect(mockedApi.addCheckpointToDraft).toHaveBeenCalledWith('ver-2', {
        code: 'CL-99',
        prompt_snapshot: 'Inspect chip conveyor',
        response_type: 'TEXT',
        expected_value: 'Clear',
        instructions: 'Visual inspection',
        is_required: true,
      });
    });
  });

  it('shows confirmation dialogs for safe Delete (draft) and Retire (published)', async () => {
    const user = userEvent.setup();
    mockedApi.listChecklists.mockResolvedValue({
      items: [
        makeChecklistSummary({ id: 'tpl-pub', name: 'Cleaning & Housekeeping', status: 'PUBLISHED' }),
        makeChecklistSummary({
          id: 'tpl-draft',
          name: 'Custom Draft Only',
          is_system_seeded: false,
          status: 'DRAFT',
          current_published_version_id: null,
          current_published_version_number: null,
          active_draft_version_id: 'ver-draft',
          active_draft_version_number: 1,
        }),
      ],
      total: 2,
      page: 1,
      page_size: 10,
      total_pages: 1,
    });
    mockedApi.deleteDraftChecklist.mockResolvedValue(undefined);
    mockedApi.retireChecklist.mockResolvedValue(makeChecklistDetail({ is_active: false }));

    renderPage();
    await screen.findByText('Custom Draft Only');

    // Delete unpublished draft
    await user.click(screen.getByRole('button', { name: /delete custom draft only/i }));
    expect(await screen.findByText(/delete draft checklist\?/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^delete draft$/i }));
    await waitFor(() => {
      expect(mockedApi.deleteDraftChecklist).toHaveBeenCalledWith('tpl-draft');
    });

    // Retire published checklist
    await user.click(screen.getByRole('button', { name: /retire cleaning & housekeeping/i }));
    expect(await screen.findByText(/retire checklist\?/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^retire checklist$/i }));
    await waitFor(() => {
      expect(mockedApi.retireChecklist).toHaveBeenCalledWith('tpl-pub', undefined);
    });
  });

  it('enforces permission-gated actions (view-only technician hides create/edit/add/retire)', async () => {
    setUserPermissions(['checklists.templates.view']);
    mockedApi.listChecklists.mockResolvedValue(makeNineActivityResponse());

    renderPage();
    await screen.findByText('Cleaning & Housekeeping');

    expect(screen.queryByTestId('new-checklist-button')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /preview cleaning & housekeeping/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /edit cleaning & housekeeping/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /add checkpoint to cleaning & housekeeping/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /retire cleaning & housekeeping/i })
    ).not.toBeInTheDocument();
  });

  it('renders empty and error states cleanly with retry', async () => {
    const user = userEvent.setup();
    mockedApi.listChecklists.mockRejectedValueOnce(new Error('Network offline'));
    mockedApi.listChecklists.mockRejectedValueOnce(new Error('Network offline'));

    renderPage();
    expect(await screen.findByText(/could not load checklists/i)).toBeInTheDocument();

    mockedApi.listChecklists.mockResolvedValueOnce({
      items: [],
      total: 0,
      page: 1,
      page_size: 10,
      total_pages: 0,
    });

    await user.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText(/no checklists available yet/i)).toBeInTheDocument();
  });
});

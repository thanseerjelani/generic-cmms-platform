import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DashboardPage } from '@/features/dashboard/pages/DashboardPage';

const mockGetAssetSummary = vi.fn();
const mockListAssets = vi.fn();
const mockListWorkOrders = vi.fn();
const mockPmTodaySummary = vi.fn();
const mockPmCalendar = vi.fn();
const mockPmBatches = vi.fn();
const mockListChecklists = vi.fn();
const mockGetInventorySummary = vi.fn();
const mockListStockRequests = vi.fn();
const mockListUsers = vi.fn();
const mockListInvitations = vi.fn();
const mockListTeams = vi.fn();
const mockListShifts = vi.fn();
const mockListLocations = vi.fn();
const mockListLocationTypes = vi.fn();
const mockListRoles = vi.fn();
const mockListVendors = vi.fn();
const mockGetDocumentsSummary = vi.fn();

let mockAuthState: {
  user: {
    id: string;
    full_name: string;
    user_code: string;
    roles: string[];
  };
  permissions: string[];
};

vi.mock('@/store/auth.store', () => ({
  useAuthStore: (selector?: (s: Record<string, unknown>) => unknown) => {
    const state = {
      user: mockAuthState.user,
      permissions: mockAuthState.permissions,
      hasPermission: (perm: string) => mockAuthState.permissions.includes(perm),
    };
    return selector ? selector(state) : state;
  },
}));

vi.mock('@/lib/api/assets.api', () => ({
  assetsApi: {
    getSummary: (...args: unknown[]) => mockGetAssetSummary(...args),
    listAssets: (...args: unknown[]) => mockListAssets(...args),
  },
}));

vi.mock('@/features/work-orders/api/workOrders.api', () => ({
  workOrdersApi: {
    list: (...args: unknown[]) => mockListWorkOrders(...args),
  },
}));

vi.mock('@/features/preventive-maintenance/api/pm.api', () => ({
  pmApi: {
    getTodaySummary: (...args: unknown[]) => mockPmTodaySummary(...args),
    getCalendar: (...args: unknown[]) => mockPmCalendar(...args),
    listAssignmentBatches: (...args: unknown[]) => mockPmBatches(...args),
  },
}));

vi.mock('@/features/checklists/api/checklists.api', () => ({
  checklistsApi: {
    listChecklists: (...args: unknown[]) => mockListChecklists(...args),
  },
}));

vi.mock('@/lib/api/inventory.api', () => ({
  inventoryApi: {
    getSummary: (...args: unknown[]) => mockGetInventorySummary(...args),
    listStockRequests: (...args: unknown[]) => mockListStockRequests(...args),
  },
}));

vi.mock('@/lib/api/users.api', () => ({
  usersApi: {
    listUsers: (...args: unknown[]) => mockListUsers(...args),
    listInvitations: (...args: unknown[]) => mockListInvitations(...args),
  },
}));

vi.mock('@/lib/api/teams.api', () => ({
  teamsApi: {
    listTeams: (...args: unknown[]) => mockListTeams(...args),
  },
}));

vi.mock('@/lib/api/shifts.api', () => ({
  shiftsApi: {
    listShifts: (...args: unknown[]) => mockListShifts(...args),
  },
}));

vi.mock('@/lib/api/locations.api', () => ({
  locationsApi: {
    listLocations: (...args: unknown[]) => mockListLocations(...args),
    listLocationTypes: (...args: unknown[]) => mockListLocationTypes(...args),
  },
}));

vi.mock('@/lib/api/roles.api', () => ({
  rolesApi: {
    listRoles: (...args: unknown[]) => mockListRoles(...args),
  },
}));

vi.mock('@/lib/api/vendors.api', () => ({
  vendorsApi: {
    listVendors: (...args: unknown[]) => mockListVendors(...args),
  },
}));

vi.mock('@/lib/api/documents.api', () => ({
  documentsApi: {
    getSummary: (...args: unknown[]) => mockGetDocumentsSummary(...args),
  },
}));

function renderDashboard() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const ALL_PERMS = [
  'assets.read',
  'work_orders.read',
  'pm.occurrences.view',
  'pm.assignments.view',
  'checklists.templates.view',
  'inventory.materials.view',
  'inventory.requests.review',
  'users.read',
  'users.invite',
  'teams.read',
  'shifts.read',
  'locations.read',
  'rbac.roles.manage',
  'vendors.read',
  'documents.read',
];

describe('DashboardPage — Clean MaintOps Visual Hierarchy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();

    mockGetAssetSummary.mockResolvedValue({
      total_assets: 20,
      active_assets: 16,
      inactive_assets: 1,
      under_maintenance_assets: 2,
      decommissioned_assets: 1,
      archived_assets: 0,
      unassigned_category_assets: 0,
      criticality_distribution: {
        LOW: 4,
        MEDIUM: 7,
        HIGH: 6,
        CRITICAL: 3,
        UNASSIGNED: 0,
      },
    });

    mockListAssets.mockImplementation(async (params: { status?: string }) => {
      if (params?.status === 'UNDER_MAINTENANCE') {
        return {
          items: [
            {
              id: 'asset-1',
              organization_id: 'org-1',
              asset_code: 'CNC-01',
              name: '5-Axis Milling Center',
              category: { id: 'cat-1', name: 'Machining' },
              asset_level: 'EQUIPMENT',
              status: 'UNDER_MAINTENANCE',
              criticality_rating: 'CRITICAL',
              location: { id: 'loc-1', location_code: 'BAY-A', name: 'Aerospace Bay A' },
              parent: null,
              manufacturer: null,
              model: null,
              serial_number: null,
              is_archived: false,
              created_at: '2026-12-01T00:00:00Z',
              updated_at: '2026-12-10T08:00:00Z',
            },
          ],
          total: 2,
          page: 1,
          page_size: 5,
        };
      }
      return { items: [], total: 1, page: 1, page_size: 5 };
    });

    mockListWorkOrders.mockImplementation(
      async (params: {
        statuses?: string[];
        priority?: string;
        source_type?: string;
        due_to?: string;
        page_size?: number;
      }) => {
        if (params.page_size === 5 && params.statuses?.includes('COMPLETED')) {
          return {
            items: [
              {
                id: 'wo-verify-1',
                work_order_number: 'WO-00210',
                organization_id: 'org-1',
                title: 'Verify spindle calibration',
                description: null,
                work_type: 'PM',
                priority: 'HIGH',
                source_type: 'PM_OCCURRENCE',
                asset_id: 'asset-1',
                asset_code: 'CNC-01',
                asset_name: '5-Axis Milling Center',
                location_id: null,
                assignee_name: 'Alex Tech',
                status: 'COMPLETED',
                requires_verification: true,
                requires_approval: false,
                approved_at: null,
                scheduled_start_at: null,
                due_at: '2026-12-15T10:00:00Z',
                started_at: null,
                completed_at: '2026-12-14T09:00:00Z',
                verified_at: null,
                closed_at: null,
                cancelled_at: null,
                cancellation_reason: null,
                active_assignment: null,
                pm_occurrence_id: null,
                pm_schedule_id: null,
                pm_assignment_batch_id: null,
                created_at: '2026-12-12T08:00:00Z',
                updated_at: '2026-12-14T09:00:00Z',
              },
            ],
            total: 3,
            page: 1,
            page_size: 5,
          };
        }

        if (params.page_size && params.page_size >= 5 && !params.statuses?.includes('COMPLETED')) {
          return {
            items: [
              {
                id: 'wo-1',
                work_order_number: 'WO-00101',
                organization_id: 'org-1',
                title: 'Replace coolant pump seal',
                description: null,
                work_type: 'CORRECTIVE',
                priority: 'CRITICAL',
                source_type: 'MANUAL',
                asset_id: 'asset-1',
                asset_code: 'CNC-01',
                asset_name: '5-Axis Milling Center',
                location_id: null,
                assignee_name: 'Alex Tech',
                status: 'IN_PROGRESS',
                requires_verification: true,
                requires_approval: false,
                approved_at: null,
                scheduled_start_at: null,
                due_at: '2026-12-10T10:00:00Z',
                started_at: null,
                completed_at: null,
                verified_at: null,
                closed_at: null,
                cancelled_at: null,
                cancellation_reason: null,
                active_assignment: null,
                pm_occurrence_id: null,
                pm_schedule_id: null,
                pm_assignment_batch_id: null,
                created_at: '2026-12-09T08:00:00Z',
                updated_at: '2026-12-10T08:00:00Z',
              },
            ],
            total: 9,
            page: 1,
            page_size: params.page_size,
          };
        }

        if (params.due_to) return { items: [], total: 2, page: 1, page_size: 1 };
        if (params.source_type === 'PM_OCCURRENCE') return { items: [], total: 4, page: 1, page_size: 1 };
        if (params.priority === 'CRITICAL') return { items: [], total: 2, page: 1, page_size: 1 };
        if (params.priority === 'HIGH') return { items: [], total: 3, page: 1, page_size: 1 };
        if (params.priority === 'MEDIUM') return { items: [], total: 2, page: 1, page_size: 1 };
        if (params.statuses?.length === 1 && params.statuses[0] === 'COMPLETED') {
          return { items: [], total: 3, page: 1, page_size: 1 };
        }
        if (params.statuses?.length === 1 && params.statuses[0] === 'IN_PROGRESS') {
          return { items: [], total: 4, page: 1, page_size: 1 };
        }
        if (params.statuses?.length === 1 && params.statuses[0] === 'ON_HOLD') {
          return { items: [], total: 1, page: 1, page_size: 1 };
        }
        return { items: [], total: 4, page: 1, page_size: 1 };
      }
    );

    mockPmTodaySummary.mockResolvedValue({
      as_of: '2026-12-14T08:00:00Z',
      window_start: '2026-12-14T00:00:00Z',
      window_end: '2026-12-14T23:59:59Z',
      machine_count: 2,
      total_checkpoint_count: 7,
      machines: [],
    });

    mockPmCalendar.mockResolvedValue({
      from_at: '2026-12-14T00:00:00Z',
      to_at: '2026-12-21T23:59:59Z',
      items: [
        { due_state: 'DUE', is_overdue: false },
        { due_state: 'DUE', is_overdue: false },
        { due_state: 'UPCOMING', is_overdue: false },
        { due_state: 'COMPLETED', is_overdue: false },
        { due_state: 'OVERDUE', is_overdue: true },
      ],
      total: 5,
      page: 1,
      page_size: 200,
      total_pages: 1,
    });

    mockPmBatches.mockResolvedValue({
      items: [],
      total: 6,
      page: 1,
      page_size: 1,
      total_pages: 6,
    });

    mockListChecklists.mockResolvedValue({
      items: [],
      total: 8,
      page: 1,
      page_size: 1,
      total_pages: 8,
    });

    mockGetInventorySummary.mockResolvedValue({
      total_materials: 50,
      active_materials: 48,
      inactive_materials: 2,
      critical_materials: 8,
      hazardous_materials: 3,
      total_categories: 6,
      active_categories: 6,
      inactive_categories: 0,
      out_of_stock_materials: 2,
      low_stock_materials: 5,
      below_minimum_materials: 7,
      over_maximum_materials: 3,
      healthy_materials: 40,
    });

    mockListStockRequests.mockResolvedValue({
      items: [],
      total: 3,
      page: 1,
      page_size: 1,
    });

    mockListUsers.mockResolvedValue({ items: [], total: 23, limit: 1, offset: 0 });
    mockListInvitations.mockResolvedValue([
      { id: 'inv-1', email: 'suzi@example.com', full_name: 'Suzi', status: 'PENDING' },
      { id: 'inv-2', email: 'pooja@example.com', full_name: 'Pooja', status: 'PENDING' },
    ]);
    mockListTeams.mockResolvedValue([
      { id: 't1', name: 'Mechanical', team_code: 'MECH', status: 'ACTIVE' },
      { id: 't2', name: 'Electrical', team_code: 'ELEC', status: 'ACTIVE' },
    ]);
    mockListShifts.mockResolvedValue([{ id: 's1', name: 'Day Shift', shift_code: 'DAY', status: 'ACTIVE' }]);
    mockListLocations.mockResolvedValue({
      items: [],
      total: 18,
      page: 1,
      page_size: 1,
      total_pages: 18,
    });
    mockListLocationTypes.mockResolvedValue([
      {
        id: 'lt-1',
        code: 'PLANT',
        name: 'Plant',
        is_root_type: true,
        is_site_level: true,
        is_active: true,
        sort_order: 1,
        allowed_child_type_ids: [],
      },
    ]);
    mockListRoles.mockResolvedValue([{ id: 'r1', code: 'ADMIN', name: 'Admin' }]);
    mockListVendors.mockResolvedValue([{ id: 'v1' }, { id: 'v2' }, { id: 'v3' }, { id: 'v4' }]);
    mockGetDocumentsSummary.mockResolvedValue({
      total_documents: 31,
      asset_specific_count: 20,
      team_specific_count: 5,
      vendor_specific_count: 6,
      total_storage_bytes: 102400,
    });
  });

  it('renders Admin Dashboard with overall highlights, grouped overview grid, distinct SVG donut cards, and interactive Operational Stats', async () => {
    mockAuthState = {
      user: {
        id: 'admin-1',
        full_name: 'Harshith',
        user_code: 'USR-000001',
        roles: ['ADMIN'],
      },
      permissions: ALL_PERMS,
    };

    renderDashboard();

    expect(screen.getByText('Welcome back, Harshith')).toBeInTheDocument();
    expect(screen.queryByText('Online')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();

    await waitFor(() => {
      // Top overall summary highlight cards
      expect(screen.getByText('Total Users')).toBeInTheDocument();
      expect(screen.getByText('2 teams · 1 shifts · 1 roles')).toBeInTheDocument();
      expect(screen.getByText('16 running · 2 under maintenance · 18 locations')).toBeInTheDocument();
      expect(screen.getByText('Work Orders & PM')).toBeInTheDocument();
      expect(screen.getByText('9 active · 3 to verify · 6 PM plans')).toBeInTheDocument();
      expect(screen.getAllByText('Needs Verification').length).toBeGreaterThanOrEqual(1);
      // Grouped overview headings + Donut cards (Work & PM is active by default)
      expect(screen.getByText('Maintenance & System Overview')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Work & PM' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByText('Work Orders & Preventive Maintenance')).toBeInTheDocument();
      expect(screen.queryByText('Assets, Inventory & Resources')).not.toBeInTheDocument();
      expect(screen.queryByText('Organization & Access')).not.toBeInTheDocument();
      expect(screen.getByText('Asset Health')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Work Orders' })).toBeInTheDocument();
      expect(screen.getByText('PM Schedules (7d)')).toBeInTheDocument();
      expect(screen.getByText('Due Today')).toBeInTheDocument();
      expect(screen.getByText('Inventory Stock')).toBeInTheDocument();
      expect(screen.getByText('PM: 4 · Corrective: 5')).toBeInTheDocument();
    });

    // Hover over a donut legend item and verify interactive tooltip displays
    fireEvent.mouseEnter(screen.getByText('Open / Assigned'));
    expect(screen.getByRole('tooltip')).toHaveTextContent(/Open \/ Assigned:\s*4 \(33%\)/);
    fireEvent.mouseLeave(screen.getByText('Open / Assigned'));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    // Tap/click on a donut legend item toggles tooltip for mobile/tablet touchscreens
    fireEvent.click(screen.getByText('Open / Assigned'));
    expect(screen.getByRole('tooltip')).toHaveTextContent(/Open \/ Assigned:\s*4 \(33%\)/);
    fireEvent.click(screen.getByText('Open / Assigned'));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    // Switch Overview metric group filter to Organization
    fireEvent.click(screen.getByRole('tab', { name: 'Organization' }));
    expect(screen.getByText('User Accounts')).toBeInTheDocument();
    expect(screen.queryByText('Assets, Inventory & Resources')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'All Groups' }));
    expect(screen.getByText('Assets, Inventory & Resources')).toBeInTheDocument();
    expect(screen.getByText('Organization & Access')).toBeInTheDocument();
    expect(screen.getByText('31')).toBeInTheDocument();

    // Customize & add an extra KPI card from the Work Orders & PM group selector
    const selectorBtn = screen.getByTestId('overview-metrics-selector-btn-work-pm');
    expect(selectorBtn).toHaveTextContent('Customize');
    fireEvent.click(selectorBtn);
    const popover = screen.getByTestId('overview-metrics-selector-popover-work-pm');
    expect(popover).toHaveTextContent('Select KPI cards (5/10)');

    fireEvent.click(screen.getByTestId('toggle-overview-card-work-pm-wo-in-progress'));
    expect(screen.getAllByText('In Progress WOs')).toHaveLength(2);
    expect(popover).toHaveTextContent('Select KPI cards (6/10)');

    // Reset back to default 5 metrics and close popover
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(popover).toHaveTextContent('Select KPI cards (5/10)');
    fireEvent.click(selectorBtn);
    expect(screen.queryByTestId('overview-metrics-selector-popover-work-pm')).not.toBeInTheDocument();
    expect(screen.queryByText('In Progress WOs')).not.toBeInTheDocument();

    // Switch bottom Operational Stats tabs
    fireEvent.click(screen.getByRole('tab', { name: 'Urgent Work Orders' }));
    expect(screen.getByText('WO-00101')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Assets Attention' }));
    expect(screen.getByText('CNC-01')).toBeInTheDocument();

    expect(screen.queryByText(/Customer Revenue/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Next Milestone/i)).not.toBeInTheDocument();
  });

  it('renders Manager Dashboard focused on plant operations without calling Admin governance endpoints', async () => {
    mockAuthState = {
      user: {
        id: 'mgr-1',
        full_name: 'Priya Nair',
        user_code: 'USR-000010',
        roles: ['MANAGER'],
      },
      permissions: [
        'assets.read',
        'work_orders.read',
        'pm.occurrences.view',
        'checklists.templates.view',
        'inventory.materials.view',
      ],
    };

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByLabelText('Manager Operations Overview')).toBeInTheDocument();
      expect(screen.getByText('Operations & Maintenance Overview')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Work & PM' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByText('Asset Health')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Assets & Inventory' }));
    expect(screen.getByText('Stock Alerts')).toBeInTheDocument();

    expect(mockListInvitations).not.toHaveBeenCalled();
    expect(mockListRoles).not.toHaveBeenCalled();
    expect(screen.queryByText(/Roadmap M11\+/i)).not.toBeInTheDocument();
  });

  it('renders Supervisor Dashboard with Needs Verification default tab, Assets Attention if permitted, and live KPIs', async () => {
    mockAuthState = {
      user: {
        id: 'sup-1',
        full_name: 'Vikram Rao',
        user_code: 'USR-000015',
        roles: ['SUPERVISOR'],
      },
      permissions: ['assets.read', 'work_orders.read', 'pm.occurrences.view', 'teams.read'],
    };

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByLabelText('Supervisor Operations Overview')).toBeInTheDocument();
      expect(screen.getByText('WO-00210')).toBeInTheDocument();
      expect(screen.getByText('Asset Health')).toBeInTheDocument();
    });

    expect(screen.queryByText(/Planned \(M13\)/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Planned \(M11\)/i)).not.toBeInTheDocument();
  });

  it('renders Technician execution queue with Workbench KPI summary directly inside DashboardPage', async () => {
    mockAuthState = {
      user: {
        id: 'tech-1',
        full_name: 'Abhishek',
        user_code: 'USR-000022',
        roles: ['TECHNICIAN'],
      },
      permissions: ['work_orders.read', 'work_orders.start'],
    };

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByText('Technician Execution Queue')).toBeInTheDocument();
      expect(screen.getByText('WO-00101')).toBeInTheDocument();
    });

    // Click Overdue KPI card
    fireEvent.click(screen.getByRole('button', { name: /Overdue/i }));
    await waitFor(() => {
      expect(mockListWorkOrders).toHaveBeenCalledWith(
        expect.objectContaining({ due_to: expect.any(String) }),
        expect.anything()
      );
    });

    expect(mockGetAssetSummary).not.toHaveBeenCalled();
    expect(mockListInvitations).not.toHaveBeenCalled();
  });
});

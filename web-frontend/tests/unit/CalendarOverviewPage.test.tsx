import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getVisibleNavigation } from '@/config/navigation';
import { CalendarOverviewPage } from '@/features/calendar';
import { resolvePageTitle } from '@/lib/pageTitle';
import { useAuthStore } from '@/store/auth.store';

function renderCalendarPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CalendarOverviewPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('CalendarOverviewPage & Navigation Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    useAuthStore.getState().clearSession();
    useAuthStore.getState().setSession(
      {
        id: 'usr-admin-1',
        user_code: 'USR-000001',
        email: 'admin@plant.com',
        full_name: 'Harshith Admin',
        roles: ['ADMIN'],
        organization_id: 'org-1',
        status: 'ACTIVE',
      },
      'test-token',
      ['organization.profile.read'],
    );
  });

  it('registers active Calendar menu item under DASHBOARD and resolves page title', () => {
    const groups = getVisibleNavigation(['ADMIN'], () => false);
    const dashboardGroup = groups.find((g) => g.group === 'DASHBOARD');
    const calendarItem = dashboardGroup?.items.find((i) => i.path === '/calendar');

    expect(calendarItem).toBeDefined();
    expect(calendarItem?.title).toBe('Calendar');
    expect(calendarItem?.status).toBe('active');
    expect(resolvePageTitle('/calendar')).toBe('Calendar Overview');
  });

  it('renders header, legend, Up Next strip, and switches between Month, Week, Day, and Agenda views', async () => {
    renderCalendarPage();

    expect(await screen.findByText('Calendar Overview')).toBeInTheDocument();
    expect(screen.getByTestId('calendar-up-next-strip')).toBeInTheDocument();
    expect(screen.getByTestId('calendar-month-view')).toBeInTheDocument();
    expect(screen.getByTestId('legend-filter-WORK_ORDER')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('calendar-view-week'));
    expect(screen.getByTestId('calendar-week-view')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('calendar-view-day'));
    expect(screen.getByTestId('calendar-day-view')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('calendar-view-agenda'));
    expect(screen.getByTestId('calendar-agenda-view')).toBeInTheDocument();
  });

  it('creates, inspects, completes, and deletes a calendar event with ConfirmDialog', async () => {
    const user = userEvent.setup();
    renderCalendarPage();

    await screen.findByTestId('calendar-month-view');

    // Open Create modal
    await user.click(screen.getByTestId('calendar-new-event-btn'));
    const formModal = screen.getByTestId('calendar-event-form-modal');
    expect(formModal).toBeInTheDocument();

    const titleInput = within(formModal).getByLabelText(/event title/i);
    await user.type(titleInput, 'Hydraulic Valve Calibration');
    await user.click(screen.getByTestId('calendar-event-submit-btn'));

    // Event appears on calendar
    await waitFor(() => {
      expect(screen.queryByTestId('calendar-event-form-modal')).not.toBeInTheDocument();
    });
    const createdChips = await screen.findAllByText('Hydraulic Valve Calibration');
    expect(createdChips.length).toBeGreaterThan(0);

    // Inspect event details
    await user.click(createdChips[0]);
    const detailModal = screen.getByTestId('calendar-event-detail-modal');
    expect(within(detailModal).getByText('Hydraulic Valve Calibration')).toBeInTheDocument();

    // Mark completed
    await user.click(within(detailModal).getByRole('button', { name: /complete/i }));
    await waitFor(() => {
      expect(within(detailModal).getByText('Completed')).toBeInTheDocument();
    });

    // Delete via ConfirmDialog
    await user.click(screen.getByTestId('calendar-detail-delete-btn'));
    const confirmDialog = screen.getByTestId('calendar-delete-confirm-dialog');
    expect(confirmDialog).toBeInTheDocument();
    await user.click(within(confirmDialog).getByRole('button', { name: /delete event/i }));

    await waitFor(() => {
      expect(screen.queryByText('Hydraulic Valve Calibration')).not.toBeInTheDocument();
    });
  });

  it('opens each category separately and enforces single-select on Legend, Status, and Priority filters', async () => {
    const user = userEvent.setup();
    renderCalendarPage();

    await screen.findByTestId('calendar-month-view');

    // Legend single-select: clicking WORK_ORDER opens Work Orders Only box with Work Order cards inside
    await user.click(screen.getByTestId('legend-filter-WORK_ORDER'));
    expect(screen.getByTestId('legend-filter-WORK_ORDER')).toHaveAttribute('aria-pressed', 'true');
    const woBox = screen.getByTestId('calendar-active-category-banner');
    expect(woBox).toHaveTextContent('Work Orders Only');
    expect(within(woBox).getByText('Production Line A — Spindle Bearing Inspection')).toBeInTheDocument();
    expect(screen.queryByText('HVAC Chiller Filter & Coolant Preventive Service')).not.toBeInTheDocument();

    // Clicking PM_SCHEDULE switches separately to PM Schedules Only box with PM cards inside
    await user.click(screen.getByTestId('legend-filter-PM_SCHEDULE'));
    expect(screen.getByTestId('legend-filter-WORK_ORDER')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('legend-filter-PM_SCHEDULE')).toHaveAttribute('aria-pressed', 'true');
    const pmBox = screen.getByTestId('calendar-active-category-banner');
    expect(pmBox).toHaveTextContent('PM Schedules Only');
    expect(within(pmBox).getByText('HVAC Chiller Filter & Coolant Preventive Service')).toBeInTheDocument();
    expect(screen.queryByText('Production Line A — Spindle Bearing Inspection')).not.toBeInTheDocument();

    // Clicking All Events returns to full overview
    await user.click(screen.getByTestId('legend-filter-ALL'));
    expect(screen.getByTestId('legend-filter-ALL')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('calendar-active-category-banner')).not.toBeInTheDocument();

    // Open Filter Panel for Status & Priority single-select
    await user.click(screen.getByTestId('calendar-toggle-filters-btn'));

    // Priority single-select: clicking LOW shows only LOW-priority events
    await user.click(screen.getByTestId('priority-filter-LOW'));
    expect(screen.getByTestId('priority-filter-LOW')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('priority-filter-ALL')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText('Production Line A — Spindle Bearing Inspection')).not.toBeInTheDocument();
    expect(screen.getAllByText('Compressor Pressure Relief Valve Calibration Due').length).toBeGreaterThan(0);

    // Clicking HIGH switches exclusively to HIGH (LOW is deselected)
    await user.click(screen.getByTestId('priority-filter-HIGH'));
    expect(screen.getByTestId('priority-filter-LOW')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('priority-filter-HIGH')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Compressor Pressure Relief Valve Calibration Due')).not.toBeInTheDocument();
    expect(screen.getAllByText('Production Line A — Spindle Bearing Inspection').length).toBeGreaterThan(0);

    // Status single-select: clicking COMPLETED deselects SCHEDULED
    await user.click(screen.getByTestId('status-filter-SCHEDULED'));
    expect(screen.getByTestId('status-filter-SCHEDULED')).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByTestId('status-filter-COMPLETED'));
    expect(screen.getByTestId('status-filter-SCHEDULED')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('status-filter-COMPLETED')).toHaveAttribute('aria-pressed', 'true');
  });

  it('filters events via search input and interactive legend categories', async () => {
    const user = userEvent.setup();
    renderCalendarPage();

    await screen.findByTestId('calendar-month-view');

    // Filter to Work Orders only
    await user.click(screen.getByTestId('legend-filter-WORK_ORDER'));
    await waitFor(() => {
      expect(
        screen.queryByText('HVAC Chiller Filter & Coolant Preventive Service'),
      ).not.toBeInTheDocument();
    });

    // Search filter
    const searchInput = screen.getByTestId('calendar-search-input');
    await user.type(searchInput, 'non-existent-match-xyz');
    await waitFor(() => {
      expect(
        screen.queryByText('Production Line A — Spindle Bearing Inspection'),
      ).not.toBeInTheDocument();
    });
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OrgShiftsAndWorkingDaysSection } from '@/features/settings/components/OrgShiftsAndWorkingDaysSection';
import { organizationApi } from '@/lib/api/organization.api';
import { shiftsApi } from '@/lib/api/shifts.api';
import { useAuthStore } from '@/store/auth.store';
import type { OrganizationSettings, Shift } from '@/types/api';

vi.mock('@/lib/api/organization.api', () => ({
  organizationApi: {
    updateSettings: vi.fn(),
  },
}));

vi.mock('@/lib/api/shifts.api', () => ({
  shiftsApi: {
    listShifts: vi.fn(),
    createShift: vi.fn(),
    updateShift: vi.fn(),
    deleteShift: vi.fn(),
  },
}));

const baseSettings: OrganizationSettings = {
  organization_id: 'org-1',
  mandatory_site_for_assets: false,
  only_allow_leaf_locations: false,
  allow_unassigned_members_to_contribute_to_work_order: true,
  working_days: [1, 2, 3, 4, 5],
  default_work_order_priority: 'MEDIUM',
  require_work_order_approval: false,
  settings_json: {},
  updated_at: '2026-01-01T00:00:00Z',
};

const sampleShifts: Shift[] = [
  {
    id: 'shift-1',
    organization_id: 'org-1',
    shift_code: 'DAY-A',
    name: 'Day Shift',
    start_time: '08:00:00',
    end_time: '17:00:00',
    crosses_midnight: false,
    working_days: [1, 2, 3, 4, 5],
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

describe('OrgShiftsAndWorkingDaysSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().setSession(
      {
        id: 'usr-admin',
        user_code: 'USR-001',
        organization_id: 'org-1',
        email: 'admin@plant.com',
        full_name: 'Admin User',
        status: 'ACTIVE',
        roles: ['ADMIN'],
        effective_permissions: [
          'organization.settings.manage',
          'shifts.read',
          'shifts.manage',
        ],
      },
      'token-123',
      ['organization.settings.manage', 'shifts.read', 'shifts.manage']
    );
    vi.mocked(shiftsApi.listShifts).mockResolvedValue(sampleShifts);
  });

  it('renders working days summary and saves updated working days', async () => {
    const onSettingsUpdated = vi.fn();
    const updatedSettings: OrganizationSettings = {
      ...baseSettings,
      working_days: [1, 2, 3, 4, 5, 6],
    };
    vi.mocked(organizationApi.updateSettings).mockResolvedValue(updatedSettings);

    render(
      <OrgShiftsAndWorkingDaysSection
        settings={baseSettings}
        onSettingsUpdated={onSettingsUpdated}
      />
    );

    expect(screen.getByTestId('org-working-week-summary')).toHaveTextContent(
      'Working week: Monday, Tuesday, Wednesday, Thursday, Friday.'
    );

    fireEvent.click(screen.getByTestId('org-working-day-sat'));
    expect(screen.getByTestId('org-working-week-summary')).toHaveTextContent(
      'Working week: Monday, Tuesday, Wednesday, Thursday, Friday, Saturday.'
    );

    fireEvent.click(screen.getByTestId('save-working-days-btn'));

    await waitFor(() => {
      expect(organizationApi.updateSettings).toHaveBeenCalledWith({
        working_days: [1, 2, 3, 4, 5, 6],
      });
      expect(onSettingsUpdated).toHaveBeenCalledWith(updatedSettings);
    });
  });

  it('shows unticked reminder note when all working days are cleared', () => {
    render(
      <OrgShiftsAndWorkingDaysSection
        settings={{ ...baseSettings, working_days: [] }}
        onSettingsUpdated={vi.fn()}
      />
    );

    expect(screen.getByTestId('org-working-week-summary')).toHaveTextContent(
      'No working days selected — reminders stay on their exact day.'
    );
  });

  it('lists global shifts and creates a new global shift', async () => {
    vi.mocked(shiftsApi.createShift).mockResolvedValue({
      ...sampleShifts[0],
      id: 'shift-2',
      shift_code: 'NIGHT-B',
      name: 'Night Shift',
      start_time: '22:00:00',
      end_time: '06:00:00',
      crosses_midnight: true,
    });

    render(
      <OrgShiftsAndWorkingDaysSection
        settings={baseSettings}
        onSettingsUpdated={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Day Shift')).toBeInTheDocument();
      expect(screen.getByText('DAY-A')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('add-global-shift-btn'));
    expect(screen.getByTestId('global-shift-modal')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('e.g. SHIFT-A'), {
      target: { value: 'night-b' },
    });
    fireEvent.change(screen.getByPlaceholderText('e.g. Morning Shift'), {
      target: { value: 'Night Shift' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create shift/i }));

    await waitFor(() => {
      expect(shiftsApi.createShift).toHaveBeenCalledWith(
        expect.objectContaining({
          shift_code: 'NIGHT-B',
          name: 'Night Shift',
          status: 'ACTIVE',
        })
      );
    });
  });
});

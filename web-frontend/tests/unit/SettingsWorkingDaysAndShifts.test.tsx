import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OrgShiftsAndWorkingDaysSection } from '@/features/settings/components/OrgShiftsAndWorkingDaysSection';
import { SettingsPage } from '@/features/settings/pages/SettingsPage';
import { organizationApi } from '@/lib/api/organization.api';
import { shiftsApi } from '@/lib/api/shifts.api';
import { useAuthStore } from '@/store/auth.store';
import type { OrganizationProfile, OrganizationSettings, Shift } from '@/types/api';

vi.mock('@/lib/api/organization.api', () => ({
  organizationApi: {
    getProfile: vi.fn(),
    updateProfile: vi.fn(),
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    listPermissions: vi.fn(),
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

const baseProfile: OrganizationProfile = {
  id: 'org-1',
  organization_code: 'ORG01',
  name: 'Acme Plant',
  industry: 'Manufacturing',
  country_code: 'IN',
  timezone: 'Asia/Kolkata',
  currency_code: 'INR',
  organization_type: 'PRIVATE',
  estimated_team_size_range: '11-50',
  organization_age_years: null,
  website: 'https://acme.example.com',
  address: 'Plot 12, Industrial Estate',
  status: 'ACTIVE',
  created_at: '2026-01-01T00:00:00Z',
};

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

describe('SettingsPage Organization Profile Working Days & Global Shifts', () => {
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
          'organization.profile.read',
          'organization.profile.manage',
          'organization.settings.manage',
          'shifts.read',
          'shifts.manage',
        ],
      },
      'token-123',
      [
        'organization.profile.read',
        'organization.profile.manage',
        'organization.settings.manage',
        'shifts.read',
        'shifts.manage',
      ]
    );
    vi.mocked(organizationApi.getProfile).mockResolvedValue(baseProfile);
    vi.mocked(organizationApi.getSettings).mockResolvedValue(baseSettings);
    vi.mocked(shiftsApi.listShifts).mockResolvedValue(sampleShifts);
  });

  it('keeps working days read-only until Edit is clicked and saves changes with Organization Profile', async () => {
    const updatedSettings: OrganizationSettings = {
      ...baseSettings,
      working_days: [1, 2, 3, 4, 5, 6],
    };
    vi.mocked(organizationApi.updateProfile).mockResolvedValue(baseProfile);
    vi.mocked(organizationApi.updateSettings).mockResolvedValue(updatedSettings);

    render(
      <MemoryRouter initialEntries={['/settings?tab=profile']}>
        <SettingsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('org-working-days-card')).toBeInTheDocument();
    });

    const satCheckbox = screen.getByTestId('org-working-day-sat');
    expect(satCheckbox).toBeDisabled();
    expect(satCheckbox).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(screen.getByRole('button', { name: /edit/i }));

    expect(satCheckbox).not.toBeDisabled();
    fireEvent.click(satCheckbox);
    expect(satCheckbox).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(organizationApi.updateProfile).toHaveBeenCalled();
      expect(organizationApi.updateSettings).toHaveBeenCalledWith({
        working_days: [1, 2, 3, 4, 5, 6],
      });
    });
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

    render(<OrgShiftsAndWorkingDaysSection settings={baseSettings} />);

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

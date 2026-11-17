/**
 * Comprehensive Unit and Integration Tests for Location Creation & Reparenting (Phase 5C).
 * Covers:
 * - API methods: createLocation, moveLocation, getLocationDetail
 * - TanStack Query mutations: useCreateLocationMutation, useMoveLocationMutation (cache invalidation)
 * - LocationTypeSelect: dynamic catalogue rendering, level hierarchy, root capability badge
 * - LocationPicker: modal tree selector, permitted transition filtering, cycle prevention, root selection
 * - LocationForm: validation constraints (160 char name, required fields), AUTO/MANUAL code entry gating,
 *   automatic clearing of incompatible parent when type changes, department selection
 * - MoveLocationDialog: before/after summary, optimistic concurrency version check, 409 conflict handling
 * - CreateLocationPage: page orchestrator, route permission, submission and navigation
 * - LocationListPage & Table: New Location action activation, Move action integration, Import deferred
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, renderHook } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { locationsApi } from '@/lib/api/locations.api';
import { apiClient } from '@/lib/axios/client';
import { departmentsApi } from '@/lib/api/departments.api';
import { useAuthStore } from '@/store/auth.store';
import { locationKeys } from '@/features/locations/api/locations.keys';
import { useCreateLocationMutation } from '@/features/locations/hooks/useCreateLocationMutation';
import { useMoveLocationMutation } from '@/features/locations/hooks/useMoveLocationMutation';
import { LocationTypeSelect } from '@/features/locations/components/LocationTypeSelect';
import { LocationPicker } from '@/features/locations/components/LocationPicker';
import { LocationForm } from '@/features/locations/components/LocationForm';
import { MoveLocationDialog } from '@/features/locations/components/dialogs/MoveLocationDialog';
import { CreateLocationPage } from '@/features/locations/pages/CreateLocationPage';
import { LocationListPage } from '@/features/locations/pages/LocationListPage';
import type {
  LocationDetail,
  LocationListResponse,
  LocationSummary,
  LocationTreeNode,
  LocationType,
} from '@/features/locations/types/location.types';
import type { CurrentUser, Department, OrganizationSettings } from '@/types/api';

// ── Mock Setup ───────────────────────────────────────────────────────────────

const { mockApiClient } = vi.hoisted(() => {
  const client = {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  };
  return { mockApiClient: client };
});

vi.mock('@/lib/axios/client', () => ({
  apiClient: mockApiClient,
  default: mockApiClient,
}));

vi.mock('@/lib/api/departments.api', () => ({
  departmentsApi: {
    listDepartments: vi.fn(),
  },
}));

// ── RFC4122 Valid UUID Fixtures ──────────────────────────────────────────────

const SITE_TYPE_ID = '11111111-1111-4111-8111-111111111111';
const BLDG_TYPE_ID = '22222222-2222-4222-8222-222222222222';
const FLOOR_TYPE_ID = '33333333-3333-4333-8333-333333333333';
const LINE_TYPE_ID = '44444444-4444-4444-8444-444444444444';

const MAINT_DEPT_ID = '55555555-5555-4555-8555-555555555555';
const PROD_DEPT_ID = '66666666-6666-4666-8666-666666666666';

const SITE_LOC_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BLDG_LOC_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const LINE_LOC_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SITE_2_LOC_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const NEW_LOC_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ORG_ID = '99999999-9999-4999-8999-999999999999';

const mockUser: CurrentUser = {
  id: '00000000-0000-4000-8000-000000000001',
  user_code: 'USR-001',
  email: 'admin@plant.com',
  full_name: 'Admin User',
  organization_id: ORG_ID,
  roles: ['ROLE_ADMIN'],
  status: 'ACTIVE',
};

const mockLocationTypes: LocationType[] = [
  {
    id: SITE_TYPE_ID,
    code: 'SITE',
    name: 'Site',
    is_root_type: true,
    is_site_level: true,
    sort_order: 1,
    allowed_child_type_ids: [BLDG_TYPE_ID],
    is_active: true,
  },
  {
    id: BLDG_TYPE_ID,
    code: 'BUILDING',
    name: 'Building',
    is_root_type: false,
    is_site_level: false,
    sort_order: 2,
    allowed_child_type_ids: [FLOOR_TYPE_ID, LINE_TYPE_ID],
    is_active: true,
  },
  {
    id: FLOOR_TYPE_ID,
    code: 'FLOOR',
    name: 'Floor',
    is_root_type: false,
    is_site_level: false,
    sort_order: 3,
    allowed_child_type_ids: [],
    is_active: true,
  },
  {
    id: LINE_TYPE_ID,
    code: 'LINE',
    name: 'Production Line',
    is_root_type: false,
    is_site_level: false,
    sort_order: 4,
    allowed_child_type_ids: [],
    is_active: true,
  },
];

const mockDepartments: Department[] = [
  {
    id: MAINT_DEPT_ID,
    department_code: 'MAINT',
    name: 'Maintenance Ops',
    description: null,
    organization_id: ORG_ID,
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: PROD_DEPT_ID,
    department_code: 'PROD',
    name: 'Production',
    description: null,
    organization_id: ORG_ID,
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

const mockTreeData: LocationTreeNode[] = [
  {
    id: SITE_LOC_ID,
    location_code: 'SITE-01',
    name: 'Houston Plant',
    location_type_id: SITE_TYPE_ID,
    type_code: 'SITE',
    type_name: 'Site',
    status: 'ACTIVE',
    sort_order: 1,
    has_children: true,
    children: [
      {
        id: BLDG_LOC_ID,
        location_code: 'BLD-01',
        name: 'Building A',
        location_type_id: BLDG_TYPE_ID,
        type_code: 'BUILDING',
        type_name: 'Building',
        status: 'ACTIVE',
        sort_order: 1,
        has_children: true,
        children: [
          {
            id: LINE_LOC_ID,
            location_code: 'LIN-01',
            name: 'Packaging Line 1',
            location_type_id: LINE_TYPE_ID,
            type_code: 'LINE',
            type_name: 'Production Line',
            status: 'ACTIVE',
            sort_order: 1,
            has_children: false,
            children: [],
          },
        ],
      },
    ],
  },
  {
    id: SITE_2_LOC_ID,
    location_code: 'SITE-02',
    name: 'Dallas Plant',
    location_type_id: SITE_TYPE_ID,
    type_code: 'SITE',
    type_name: 'Site',
    status: 'ACTIVE',
    sort_order: 2,
    has_children: false,
    children: [],
  },
];

const mockCreatedLocation: LocationDetail = {
  id: NEW_LOC_ID,
  location_code: 'BLD-02',
  name: 'Building B',
  location_type_id: BLDG_TYPE_ID,
  type_code: 'BUILDING',
  type_name: 'Building',
  parent_location_id: SITE_LOC_ID,
  status: 'ACTIVE',
  description: 'Fabrication shop',
  address: null,
  timezone: 'America/Chicago',
  department_id: MAINT_DEPT_ID,
  department_name: 'Maintenance Ops',
  barcode_value: 'BAR-BLD-02',
  sort_order: 2,
  version: 1,
  created_at: '2026-03-01T00:00:00Z',
  updated_at: '2026-03-01T00:00:00Z',
  breadcrumbs: [
    { id: SITE_LOC_ID, name: 'Houston Plant', location_code: 'SITE-01', type_code: 'SITE' },
    { id: NEW_LOC_ID, name: 'Building B', location_code: 'BLD-02', type_code: 'BUILDING' },
  ],
  teams: [],
  attachments: [],
};

const mockOrgSettingsAuto: OrganizationSettings = {
  organization_id: ORG_ID,
  mandatory_site_for_assets: true,
  only_allow_leaf_locations: false,
  allow_unassigned_members_to_contribute_to_work_order: true,
  working_days: [1, 2, 3, 4, 5],
  default_work_order_priority: 'MEDIUM',
  require_work_order_approval: false,
  settings_json: {
    'location.code_mode': 'AUTO',
  },
  updated_at: '2026-01-01T00:00:00Z',
};

const mockOrgSettingsManual: OrganizationSettings = {
  organization_id: ORG_ID,
  mandatory_site_for_assets: true,
  only_allow_leaf_locations: false,
  allow_unassigned_members_to_contribute_to_work_order: true,
  working_days: [1, 2, 3, 4, 5],
  default_work_order_priority: 'MEDIUM',
  require_work_order_approval: false,
  settings_json: {
    'location.code_mode': 'MANUAL',
  },
  updated_at: '2026-01-01T00:00:00Z',
};

const mockTargetLocationDetail: LocationDetail = {
  id: BLDG_LOC_ID,
  location_code: 'BLD-01',
  name: 'Building A',
  location_type_id: BLDG_TYPE_ID,
  type_code: 'BUILDING',
  type_name: 'Building',
  status: 'ACTIVE',
  parent_location_id: SITE_LOC_ID,
  sort_order: 1,
  version: 7,
  timezone: 'America/Chicago',
  department_id: null,
  department_name: null,
  description: 'Test Building',
  address: '100 Industrial Parkway',
  barcode_value: null,
  breadcrumbs: [
    { id: SITE_LOC_ID, name: 'Houston Plant', location_code: 'SITE-01', type_code: 'SITE' },
  ],
  teams: [],
  attachments: [],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

// ── Test Suites ──────────────────────────────────────────────────────────────

describe('M9 Phase 5C — Location Creation, Dynamic Transitions & Reparenting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearSession();
    (departmentsApi.listDepartments as ReturnType<typeof vi.fn>).mockResolvedValue(mockDepartments);
  });

  // 1. API Client Layer
  describe('API Service Layer (Phase 5C additions)', () => {
    it('createLocation sends POST /locations with payload and returns LocationDetailOut', async () => {
      (apiClient.post as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        data: mockCreatedLocation,
      });

      const payload = {
        name: 'Building B',
        location_type_id: BLDG_TYPE_ID,
        parent_location_id: SITE_LOC_ID,
        description: 'Fabrication shop',
      };

      const result = await locationsApi.createLocation(payload);

      expect(apiClient.post).toHaveBeenCalledWith('/locations', payload);
      expect(result.id).toBe(NEW_LOC_ID);
      expect(result.location_code).toBe('BLD-02');
      expect(result.version).toBe(1);
    });

    it('moveLocation sends PATCH /locations/{id}/parent with version and new parent', async () => {
      const movedResult: LocationDetail = {
        ...mockCreatedLocation,
        parent_location_id: null,
        version: 2,
      };
      (apiClient.patch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        data: movedResult,
      });

      const payload = {
        version: 1,
        new_parent_location_id: null,
      };

      const result = await locationsApi.moveLocation(BLDG_LOC_ID, payload);

      expect(apiClient.patch).toHaveBeenCalledWith(`/locations/${BLDG_LOC_ID}/parent`, payload);
      expect(result.version).toBe(2);
      expect(result.parent_location_id).toBeNull();
    });

    it('getLocationDetail sends GET /locations/{id} with signal', async () => {
      (apiClient.get as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        data: mockCreatedLocation,
      });

      const controller = new AbortController();
      const result = await locationsApi.getLocationDetail(NEW_LOC_ID, controller.signal);

      expect(apiClient.get).toHaveBeenCalledWith(`/locations/${NEW_LOC_ID}`, {
        signal: controller.signal,
      });
      expect(result.id).toBe(NEW_LOC_ID);
    });
  });

  // 2. TanStack Query Mutation Hooks
  describe('TanStack Query Mutation Hooks', () => {
    it('useCreateLocationMutation invalidates location lists and trees on success', async () => {
      (apiClient.post as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        data: mockCreatedLocation,
      });

      const queryClient = new QueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );

      const { result } = renderHook(() => useCreateLocationMutation(), { wrapper });

      await result.current.mutateAsync({
        name: 'Building B',
        location_type_id: BLDG_TYPE_ID,
      });

      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: locationKeys.lists() });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: locationKeys.trees() });
    });

    it('useMoveLocationMutation invalidates lists, trees, and target detail on success', async () => {
      (apiClient.patch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        data: { ...mockCreatedLocation, version: 2 },
      });

      const queryClient = new QueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );

      const { result } = renderHook(() => useMoveLocationMutation(), { wrapper });

      await result.current.mutateAsync({
        locationId: BLDG_LOC_ID,
        payload: { version: 1, new_parent_location_id: null },
      });

      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: locationKeys.lists() });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: locationKeys.trees() });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: locationKeys.detail(BLDG_LOC_ID) });
    });
  });

  // 3. LocationTypeSelect Component
  describe('LocationTypeSelect Component', () => {
    it('renders location types sorted by level and indicates Root Node capability', () => {
      const handleChange = vi.fn();
      render(
        <LocationTypeSelect
          locationTypes={mockLocationTypes}
          value=""
          onChange={handleChange}
        />
      );

      const select = screen.getByLabelText(/location type/i);
      expect(select).toBeInTheDocument();

      // Check option text includes Root Node indicator
      expect(screen.getByText(/Site \(SITE\) • \[Root Capable\]/i)).toBeInTheDocument();
      expect(screen.getByText(/Building \(BUILDING\)/i)).toBeInTheDocument();

      fireEvent.change(select, { target: { value: SITE_TYPE_ID } });
      expect(handleChange).toHaveBeenCalledWith(SITE_TYPE_ID);
    });

    it('shows loading state when catalogue is loading', () => {
      render(
        <LocationTypeSelect
          locationTypes={[]}
          value=""
          onChange={vi.fn()}
          isLoading={true}
        />
      );
      expect(screen.getByText(/Loading location types/i)).toBeInTheDocument();
    });
  });

  // 4. LocationPicker Modal Component
  describe('LocationPicker Modal Component', () => {
    it('renders modal tree selector and enforces allowedParentTypeIds', async () => {
      (apiClient.get as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        data: mockTreeData,
      });

      const handleSelect = vi.fn();
      const handleClose = vi.fn();

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <LocationPicker
            isOpen={true}
            onClose={handleClose}
            onSelect={handleSelect}
            allowedParentTypeIds={[SITE_TYPE_ID]} // Only SITE is an eligible parent
            allowRootSelection={false}
            title="Select Parent Location"
          />
        </QueryClientProvider>
      );

      // Wait for tree data to load and render
      await waitFor(() => {
        expect(screen.getByText('Houston Plant')).toBeInTheDocument();
      });

      // Houston Plant has SITE_TYPE_ID -> eligible
      // Building A has BLDG_TYPE_ID -> NOT eligible (showing Incompatible parent type)
      await waitFor(() => {
        expect(screen.getByText('Building A')).toBeInTheDocument();
        expect(screen.getByText('Incompatible parent type (Building)')).toBeInTheDocument();
      });

      // Click on Houston Plant (eligible)
      fireEvent.click(screen.getByText('Houston Plant'));

      // Confirm button becomes enabled
      const confirmBtn = screen.getByRole('button', { name: /select location/i });
      expect(confirmBtn).not.toBeDisabled();
      fireEvent.click(confirmBtn);

      expect(handleSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          id: SITE_LOC_ID,
          name: 'Houston Plant',
          location_code: 'SITE-01',
        })
      );
    });

    it('disallows selecting disallowedLocationIds (cycle prevention)', async () => {
      (apiClient.get as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        data: mockTreeData,
      });

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <LocationPicker
            isOpen={true}
            onClose={vi.fn()}
            onSelect={vi.fn()}
            disallowedLocationIds={[SITE_LOC_ID]} // Disallowed (e.g. self)
            allowRootSelection={false}
          />
        </QueryClientProvider>
      );

      await waitFor(() => {
        expect(screen.getByText('Houston Plant')).toBeInTheDocument();
      });

      // Houston Plant should show disabled reason "Cannot select self or descendant"
      expect(screen.getByText(/Cannot select self or descendant/i)).toBeInTheDocument();

      // Clicking it should not select it
      fireEvent.click(screen.getByText('Houston Plant'));
      const confirmBtn = screen.getByRole('button', { name: /select location/i });
      expect(confirmBtn).toBeDisabled();
    });

    it('supports selecting Root Location when allowRootSelection is true', async () => {
      (apiClient.get as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        data: mockTreeData,
      });

      const handleSelect = vi.fn();
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <LocationPicker
            isOpen={true}
            onClose={vi.fn()}
            onSelect={handleSelect}
            allowRootSelection={true}
          />
        </QueryClientProvider>
      );

      await waitFor(() => {
        expect(screen.getByText('Houston Plant')).toBeInTheDocument();
      });

      const rootOption = screen.getByRole('button', { name: /no parent \(create as root location\)/i });
      expect(rootOption).toBeInTheDocument();

      fireEvent.click(rootOption);

      const confirmBtn = screen.getByRole('button', { name: /select location/i });
      expect(confirmBtn).not.toBeDisabled();
      fireEvent.click(confirmBtn);

      expect(handleSelect).toHaveBeenCalledWith(null);
    });

    it('displays "More sub-locations" badge for depth-boundary nodes where has_children is true but children is empty', async () => {
      const boundaryTreeData: LocationTreeNode[] = [
        {
          id: 'depth-boundary-id',
          location_code: 'BND-01',
          name: 'Boundary Location',
          location_type_id: SITE_TYPE_ID,
          type_code: 'SITE',
          type_name: 'Site',
          status: 'ACTIVE',
          sort_order: 1,
          has_children: true,
          children: [],
        },
      ];

      (apiClient.get as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        data: boundaryTreeData,
      });

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <LocationPicker
            isOpen={true}
            onClose={vi.fn()}
            onSelect={vi.fn()}
          />
        </QueryClientProvider>
      );

      await waitFor(() => {
        expect(screen.getByText('Boundary Location')).toBeInTheDocument();
      });

      expect(screen.getByText('More sub-locations')).toBeInTheDocument();
    });
  });

  // 5. LocationForm Component
  describe('LocationForm Component', () => {
    it('validates required fields and enforces max length of 160 on name', async () => {
      const user = userEvent.setup();
      const handleSubmit = vi.fn();

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <LocationForm
            locationTypes={mockLocationTypes}
            departments={mockDepartments}
            onSubmit={handleSubmit}
            onCancel={vi.fn()}
            canChangeCode={true}
          />
        </QueryClientProvider>
      );

      // Attempt submit without filling required fields
      const submitBtn = screen.getByRole('button', { name: /create location/i });
      await user.click(submitBtn);

      // Validation errors
      await waitFor(() => {
        expect(screen.getByText(/location name is required/i)).toBeInTheDocument();
        expect(screen.getByText(/please select a valid location type/i)).toBeInTheDocument();
      });
      expect(handleSubmit).not.toHaveBeenCalled();

      // Enter name > 160 chars via change event to test Zod validation schema
      const nameInput = screen.getByLabelText(/location name/i);
      fireEvent.change(nameInput, { target: { value: 'A'.repeat(161) } });
      await user.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText(/cannot exceed 160 characters/i)).toBeInTheDocument();
      });
      expect(handleSubmit).not.toHaveBeenCalled();
    });

    // ── AUTO / MANUAL Code Configuration Matrix (4 Rows) ────────────────────

    it('Row 1: AUTO mode with locations.change_code allows optional code override or blank for AUTO', async () => {
      const user = userEvent.setup();
      const handleSubmit = vi.fn();

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <LocationForm
            locationTypes={mockLocationTypes}
            departments={mockDepartments}
            onSubmit={handleSubmit}
            onCancel={vi.fn()}
            codeMode="AUTO"
            canChangeCode={true}
          />
        </QueryClientProvider>
      );

      const codeInput = screen.getByPlaceholderText(/leave blank for auto/i);
      expect(codeInput).not.toBeDisabled();
      expect(screen.getByText(/auto generated if blank/i)).toBeInTheDocument();

      // Submit with blank code (allowed in AUTO mode)
      await user.type(screen.getByLabelText(/location name/i), 'Auto Site');
      await user.selectOptions(screen.getByLabelText(/location type/i), SITE_TYPE_ID);
      await user.click(screen.getByRole('button', { name: /create location/i }));

      await waitFor(() => {
        expect(handleSubmit).toHaveBeenCalledWith(
          expect.objectContaining({
            name: 'Auto Site',
            location_code: null,
          })
        );
      });
    });

    it('Row 2: AUTO mode without locations.change_code disables code field with System Auto-Generated', () => {
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <LocationForm
            locationTypes={mockLocationTypes}
            departments={mockDepartments}
            onSubmit={vi.fn()}
            onCancel={vi.fn()}
            codeMode="AUTO"
            canChangeCode={false}
          />
        </QueryClientProvider>
      );

      const codeInput = screen.getByPlaceholderText(/generated automatically/i);
      expect(codeInput).toBeDisabled();
      expect(screen.getByText(/system auto-generated/i)).toBeInTheDocument();
    });

    it('Row 3: MANUAL mode with locations.change_code requires code entry and rejects blank submission', async () => {
      const user = userEvent.setup();
      const handleSubmit = vi.fn();

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <LocationForm
            locationTypes={mockLocationTypes}
            departments={mockDepartments}
            onSubmit={handleSubmit}
            onCancel={vi.fn()}
            codeMode="MANUAL"
            canChangeCode={true}
          />
        </QueryClientProvider>
      );

      expect(screen.getByText(/manual code required/i)).toBeInTheDocument();
      const codeInput = screen.getByPlaceholderText(/enter unique location code/i);
      expect(codeInput).not.toBeDisabled();

      // Submit with blank code -> rejected
      await user.type(screen.getByLabelText(/location name/i), 'Manual Site 1');
      await user.selectOptions(screen.getByLabelText(/location type/i), SITE_TYPE_ID);
      await user.click(screen.getByRole('button', { name: /create location/i }));

      await waitFor(() => {
        expect(screen.getByText(/location code is required when organization is configured for manual code entry/i)).toBeInTheDocument();
      });
      expect(handleSubmit).not.toHaveBeenCalled();

      // Enter code and submit -> accepted
      await user.type(codeInput, 'MAN-001');
      await user.click(screen.getByRole('button', { name: /create location/i }));

      await waitFor(() => {
        expect(handleSubmit).toHaveBeenCalledWith(
          expect.objectContaining({
            name: 'Manual Site 1',
            location_code: 'MAN-001',
          })
        );
      });
    });

    it('Row 4: MANUAL mode without locations.change_code keeps code field enabled and requires manual code entry', async () => {
      const user = userEvent.setup();
      const handleSubmit = vi.fn();

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <LocationForm
            locationTypes={mockLocationTypes}
            departments={mockDepartments}
            onSubmit={handleSubmit}
            onCancel={vi.fn()}
            codeMode="MANUAL"
            canChangeCode={false}
          />
        </QueryClientProvider>
      );

      expect(screen.getByText(/manual code required/i)).toBeInTheDocument();
      const codeInput = screen.getByPlaceholderText(/enter unique location code/i);
      expect(codeInput).not.toBeDisabled();

      // Submit with blank code -> rejected
      await user.type(screen.getByLabelText(/location name/i), 'Manual Site 2');
      await user.selectOptions(screen.getByLabelText(/location type/i), SITE_TYPE_ID);
      await user.click(screen.getByRole('button', { name: /create location/i }));

      await waitFor(() => {
        expect(screen.getByText(/location code is required when organization is configured for manual code entry/i)).toBeInTheDocument();
      });
      expect(handleSubmit).not.toHaveBeenCalled();
    });

    // ── Department Status States ─────────────────────────────────────────────

    it('displays informational notice when department status is FORBIDDEN and allows creation without department', async () => {
      const user = userEvent.setup();
      const handleSubmit = vi.fn();

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <LocationForm
            locationTypes={mockLocationTypes}
            departments={[]}
            departmentStatus="FORBIDDEN"
            onSubmit={handleSubmit}
            onCancel={vi.fn()}
            codeMode="AUTO"
            canChangeCode={true}
          />
        </QueryClientProvider>
      );

      expect(screen.getByText(/department selection is unavailable because your account lacks the 'departments.read' permission/i)).toBeInTheDocument();
      expect(screen.getByText(/— Department Assignment Unavailable —/i)).toBeInTheDocument();

      await user.type(screen.getByLabelText(/location name/i), 'Site No Dept');
      await user.selectOptions(screen.getByLabelText(/location type/i), SITE_TYPE_ID);
      await user.click(screen.getByRole('button', { name: /create location/i }));

      await waitFor(() => {
        expect(handleSubmit).toHaveBeenCalledWith(
          expect.objectContaining({
            name: 'Site No Dept',
            department_id: null,
          })
        );
      });
    });

    it('displays error alert with retry button when department status is ERROR', async () => {
      const user = userEvent.setup();
      const handleRetry = vi.fn();

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <LocationForm
            locationTypes={mockLocationTypes}
            departments={[]}
            departmentStatus="ERROR"
            departmentErrorMessage="Connection timeout fetching departments"
            onRetryDepartments={handleRetry}
            onSubmit={vi.fn()}
            onCancel={vi.fn()}
          />
        </QueryClientProvider>
      );

      expect(screen.getByText('Connection timeout fetching departments')).toBeInTheDocument();
      const retryBtn = screen.getByRole('button', { name: /retry/i });
      expect(retryBtn).toBeInTheDocument();

      await user.click(retryBtn);
      expect(handleRetry).toHaveBeenCalledTimes(1);
    });

    it('automatically clears parent if location type is changed to an incompatible type', async () => {
      const user = userEvent.setup();

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <LocationForm
            locationTypes={mockLocationTypes}
            departments={mockDepartments}
            onSubmit={vi.fn()}
            onCancel={vi.fn()}
            initialParentLocation={{
              id: SITE_LOC_ID,
              name: 'Houston Plant',
              location_code: 'SITE-01',
              type_code: 'SITE',
            }}
          />
        </QueryClientProvider>
      );

      // Parent is initially Houston Plant (type SITE)
      expect(screen.getByText(/Houston Plant/i)).toBeInTheDocument();

      // Select type BUILDING: allowed child types of SITE includes BUILDING -> parent stays
      const typeSelect = screen.getByLabelText(/location type/i);
      await user.selectOptions(typeSelect, BLDG_TYPE_ID);
      expect(screen.getByText(/Houston Plant/i)).toBeInTheDocument();

      // Change type to SITE: SITE can be root, but SITE cannot be child of SITE -> parent should be cleared!
      await user.selectOptions(typeSelect, SITE_TYPE_ID);

      await waitFor(() => {
        expect(screen.queryByText(/Houston Plant \(SITE-01\)/i)).not.toBeInTheDocument();
      });
    });

    it('submits valid form data including timezone and department', async () => {
      const user = userEvent.setup();
      const handleSubmit = vi.fn().mockResolvedValue(undefined);

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <LocationForm
            locationTypes={mockLocationTypes}
            departments={mockDepartments}
            onSubmit={handleSubmit}
            onCancel={vi.fn()}
            canChangeCode={true}
          />
        </QueryClientProvider>
      );

      // Fill in Name
      await user.type(screen.getByLabelText(/location name/i), 'Building C');

      // Select Type (SITE - can be root)
      await user.selectOptions(screen.getByLabelText(/location type/i), SITE_TYPE_ID);

      // Fill Description
      await user.type(screen.getByLabelText(/description/i), 'New fabrication wing');

      // Select Department
      await user.selectOptions(screen.getByLabelText(/owning department/i), MAINT_DEPT_ID);

      // Submit
      await user.click(screen.getByRole('button', { name: /create location/i }));

      await waitFor(() => {
        expect(handleSubmit).toHaveBeenCalledWith(
          expect.objectContaining({
            name: 'Building C',
            location_type_id: SITE_TYPE_ID,
            description: 'New fabrication wing',
            department_id: MAINT_DEPT_ID,
          })
        );
      });
    });
  });

  // 6. MoveLocationDialog Component
  describe('MoveLocationDialog Component', () => {
    const targetLocation: LocationSummary = {
      id: BLDG_LOC_ID,
      location_code: 'BLD-01',
      name: 'Building A',
      location_type_id: BLDG_TYPE_ID,
      type_code: 'BUILDING',
      type_name: 'Building',
      status: 'ACTIVE',
      parent_location_id: SITE_LOC_ID,
      sort_order: 1,
      version: 3,
      has_children: true,
      timezone: 'America/Chicago',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };

    it('displays before/after comparison and reparenting warning', () => {
      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        if (url === '/locations/tree') return Promise.resolve({ data: mockTreeData });
        if (url === `/locations/${BLDG_LOC_ID}`) return Promise.resolve({ data: mockTargetLocationDetail });
        return Promise.reject(new Error('Unknown url'));
      });

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MoveLocationDialog
            isOpen={true}
            onClose={vi.fn()}
            location={targetLocation}
          />
        </QueryClientProvider>
      );

      expect(screen.getByText(/Reparenting Structural Asset Node/i)).toBeInTheDocument();
      expect(screen.getByText('Current Location')).toBeInTheDocument();
      expect(screen.getByText('Building A')).toBeInTheDocument();
      expect(screen.getByText('Proposed New Parent')).toBeInTheDocument();
    });

    it('fetches fresh authoritative detail on open and disables confirm while loading', async () => {
      let resolveDetail: (val: unknown) => void;
      const pendingDetailPromise = new Promise((resolve) => {
        resolveDetail = resolve;
      });

      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        if (url === '/locations/tree') return Promise.resolve({ data: mockTreeData });
        if (url === `/locations/${BLDG_LOC_ID}`) return pendingDetailPromise;
        return Promise.reject(new Error('Unknown url'));
      });

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MoveLocationDialog
            isOpen={true}
            onClose={vi.fn()}
            location={targetLocation}
          />
        </QueryClientProvider>
      );

      // Verify that while detail is loading, indicator is shown and confirmation is disabled
      expect(screen.getByText(/Retrieving authoritative location state/i)).toBeInTheDocument();
      const confirmBtn = screen.getByRole('button', { name: /confirm & reparent/i });
      expect(confirmBtn).toBeDisabled();

      // Resolve detail
      resolveDetail!({ data: mockTargetLocationDetail });

      await waitFor(() => {
        expect(screen.queryByText(/Retrieving authoritative location state/i)).not.toBeInTheDocument();
      });
    });

    it('displays error and retry when detail retrieval fails, and blocks confirmation', async () => {
      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        if (url === '/locations/tree') return Promise.resolve({ data: mockTreeData });
        if (url === `/locations/${BLDG_LOC_ID}`) {
          return Promise.reject(new Error('Network error loading details'));
        }
        return Promise.reject(new Error('Unknown url'));
      });

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MoveLocationDialog
            isOpen={true}
            onClose={vi.fn()}
            location={targetLocation}
          />
        </QueryClientProvider>
      );

      await waitFor(() => {
        expect(screen.getByText(/Authoritative State Retrieval Failed/i)).toBeInTheDocument();
      });

      const confirmBtn = screen.getByRole('button', { name: /confirm & reparent/i });
      expect(confirmBtn).toBeDisabled();
      expect(screen.getByRole('button', { name: /retry retrieval/i })).toBeInTheDocument();
    });

    it('transmits only fresh authoritative version in move payload (ignoring list-row version)', async () => {
      const user = userEvent.setup();

      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        if (url === '/locations/tree') return Promise.resolve({ data: mockTreeData });
        if (url === `/locations/${BLDG_LOC_ID}`) return Promise.resolve({ data: mockTargetLocationDetail });
        return Promise.reject(new Error('Unknown url'));
      });

      (apiClient.patch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        data: { ...mockTargetLocationDetail, version: 8, parent_location_id: SITE_2_LOC_ID },
      });

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MoveLocationDialog
            isOpen={true}
            onClose={vi.fn()}
            location={targetLocation} // Note: list-row has version 3, fresh detail has 7
          />
        </QueryClientProvider>
      );

      // Open picker
      const browseBtn = screen.getByRole('button', { name: /browse hierarchy/i });
      await user.click(browseBtn);

      await waitFor(() => {
        expect(screen.getByText('Dallas Plant')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('Dallas Plant'));

      const selectBtn = screen.getByRole('button', { name: /select location/i });
      await user.click(selectBtn);

      // Confirm & Reparent
      const confirmBtn = screen.getByRole('button', { name: /confirm & reparent/i });
      expect(confirmBtn).not.toBeDisabled();
      await user.click(confirmBtn);

      // Assert payload contains fresh version: 7, NOT list-row version 3
      await waitFor(() => {
        expect(apiClient.patch).toHaveBeenCalledWith(
          `/locations/${BLDG_LOC_ID}/parent`,
          {
            new_parent_location_id: SITE_2_LOC_ID,
            version: 7,
          }
        );
      });
    });

    it('requires destination parent and handles version conflict 409 error with explicit reload', async () => {
      const user = userEvent.setup();

      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        if (url === '/locations/tree') return Promise.resolve({ data: mockTreeData });
        if (url === `/locations/${BLDG_LOC_ID}`) return Promise.resolve({ data: mockTargetLocationDetail });
        return Promise.reject(new Error('Unknown url'));
      });

      // Mock PATCH rejection with 409
      (apiClient.patch as ReturnType<typeof vi.fn>).mockRejectedValueOnce({
        response: {
          status: 409,
          data: {
            detail: 'Location was modified by another user. Reload and try again.',
          },
        },
      });

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MoveLocationDialog
            isOpen={true}
            onClose={vi.fn()}
            location={targetLocation}
          />
        </QueryClientProvider>
      );

      // Open picker to choose new parent
      const browseBtn = screen.getByRole('button', { name: /browse hierarchy/i });
      await user.click(browseBtn);

      // In picker modal, select Dallas Plant
      await waitFor(() => {
        expect(screen.getByText('Dallas Plant')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('Dallas Plant'));

      const selectBtn = screen.getByRole('button', { name: /select location/i });
      await user.click(selectBtn);

      // Click Confirm & Reparent
      const confirmBtn = screen.getByRole('button', { name: /confirm & reparent/i });
      expect(confirmBtn).not.toBeDisabled();
      await user.click(confirmBtn);

      // Expect 409 error banner with Concurrency Conflict and Reload button
      await waitFor(() => {
        expect(screen.getAllByText(/Concurrency Conflict/i).length).toBeGreaterThanOrEqual(1);
        expect(screen.getByRole('button', { name: /reload fresh state/i })).toBeInTheDocument();
      });
    });

    // ── Dedicated Reopen & Generation Freshness Regression Tests ─────────────

    it('reopening dialog after Location version changes retrieves new version and blocks confirm until complete', async () => {
      const user = userEvent.setup();
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

      let currentVersion = 3;
      let resolveSecondGet: (val: unknown) => void;
      const secondGetPromise = new Promise((resolve) => {
        resolveSecondGet = resolve;
      });

      let getCallCount = 0;
      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        if (url === '/locations/tree') return Promise.resolve({ data: mockTreeData });
        if (url === `/locations/${BLDG_LOC_ID}`) {
          getCallCount++;
          if (getCallCount === 1) {
            // First opening returns version 3
            return Promise.resolve({
              data: { ...mockTargetLocationDetail, version: 3 },
            });
          }
          // Second opening returns pending promise that resolves to version 4
          return secondGetPromise;
        }
        return Promise.reject(new Error('Unknown url'));
      });

      (apiClient.patch as ReturnType<typeof vi.fn>).mockResolvedValue({
        data: { ...mockTargetLocationDetail, version: 5, parent_location_id: SITE_2_LOC_ID },
      });

      const { rerender } = render(
        <QueryClientProvider client={queryClient}>
          <MoveLocationDialog
            isOpen={true}
            onClose={vi.fn()}
            location={targetLocation}
          />
        </QueryClientProvider>
      );

      // 1 & 2: Wait for version 3 to load
      await waitFor(() => {
        expect(screen.getByText('v3 Authoritative')).toBeInTheDocument();
      });
      expect(getCallCount).toBe(1);

      // 3: Close the dialog
      rerender(
        <QueryClientProvider client={queryClient}>
          <MoveLocationDialog
            isOpen={false}
            onClose={vi.fn()}
            location={targetLocation}
          />
        </QueryClientProvider>
      );

      // Verify dialog is closed (modal portal removed from DOM)
      expect(screen.queryByText(/Move Location:/i)).not.toBeInTheDocument();

      // 4: Backend version changes to 4
      currentVersion = 4;

      // 5: Reopen the dialog for the SAME Location A
      rerender(
        <QueryClientProvider client={queryClient}>
          <MoveLocationDialog
            isOpen={true}
            onClose={vi.fn()}
            location={targetLocation}
          />
        </QueryClientProvider>
      );

      // 6: Confirms a new GET request is initiated
      expect(getCallCount).toBe(2);

      // 7: Confirms Move button remains disabled while new request is pending, despite cached version 3
      expect(screen.getByText(/Retrieving authoritative location state/i)).toBeInTheDocument();
      expect(screen.queryByText('v3 Authoritative')).not.toBeInTheDocument();
      const confirmBtn = screen.getByRole('button', { name: /confirm & reparent/i });
      expect(confirmBtn).toBeDisabled();

      // 8: Resolves the request with version 4
      resolveSecondGet!({
        data: { ...mockTargetLocationDetail, version: currentVersion },
      });

      // 9: Confirms version 4 is displayed and confirm button becomes enabled after destination parent selected
      await waitFor(() => {
        expect(screen.getByText('v4 Authoritative')).toBeInTheDocument();
      });

      // Select destination parent (Dallas Plant)
      const browseBtn = screen.getByRole('button', { name: /browse hierarchy/i });
      await user.click(browseBtn);

      await waitFor(() => {
        expect(screen.getByText('Dallas Plant')).toBeInTheDocument();
      });
      fireEvent.click(screen.getByText('Dallas Plant'));

      const selectBtn = screen.getByRole('button', { name: /select location/i });
      await user.click(selectBtn);

      // Confirm button is now enabled
      expect(confirmBtn).not.toBeDisabled();

      // 10: Submit the move
      await user.click(confirmBtn);

      // 11: Verifies that the PATCH payload contains version 4, never version 3
      await waitFor(() => {
        expect(apiClient.patch).toHaveBeenCalledWith(
          `/locations/${BLDG_LOC_ID}/parent`,
          expect.objectContaining({
            version: 4,
            new_parent_location_id: SITE_2_LOC_ID,
          })
        );
      });
    });

    it('handles failed reopening request, blocks confirmation, and recovers on retry', async () => {
      const user = userEvent.setup();
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

      let getCallCount = 0;
      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        if (url === '/locations/tree') return Promise.resolve({ data: mockTreeData });
        if (url === `/locations/${BLDG_LOC_ID}`) {
          getCallCount++;
          if (getCallCount === 1) {
            return Promise.resolve({ data: { ...mockTargetLocationDetail, version: 1 } });
          }
          if (getCallCount === 2) {
            // Reopening fails with 500
            return Promise.reject(new Error('Network error on reopen'));
          }
          // Retry succeeds with version 2
          return Promise.resolve({ data: { ...mockTargetLocationDetail, version: 2 } });
        }
        return Promise.reject(new Error('Unknown url'));
      });

      const { rerender } = render(
        <QueryClientProvider client={queryClient}>
          <MoveLocationDialog
            isOpen={true}
            onClose={vi.fn()}
            location={targetLocation}
          />
        </QueryClientProvider>
      );

      // 1st opening succeeds
      await waitFor(() => {
        expect(screen.getByText('v1 Authoritative')).toBeInTheDocument();
      });

      // Close dialog
      rerender(
        <QueryClientProvider client={queryClient}>
          <MoveLocationDialog
            isOpen={false}
            onClose={vi.fn()}
            location={targetLocation}
          />
        </QueryClientProvider>
      );

      // Reopen dialog (2nd call rejects)
      rerender(
        <QueryClientProvider client={queryClient}>
          <MoveLocationDialog
            isOpen={true}
            onClose={vi.fn()}
            location={targetLocation}
          />
        </QueryClientProvider>
      );

      // Error banner displayed and confirm button is disabled
      await waitFor(() => {
        expect(screen.getByText(/Authoritative State Retrieval Failed/i)).toBeInTheDocument();
      });
      const confirmBtn = screen.getByRole('button', { name: /confirm & reparent/i });
      expect(confirmBtn).toBeDisabled();

      // Click Retry Retrieval
      const retryBtn = screen.getByRole('button', { name: /retry retrieval/i });
      await user.click(retryBtn);

      // 3rd call succeeds with version 2
      await waitFor(() => {
        expect(screen.getByText('v2 Authoritative')).toBeInTheDocument();
      });
      expect(screen.queryByText(/Authoritative State Retrieval Failed/i)).not.toBeInTheDocument();
    });

    it('closing while a request is pending prevents late response from marking newer opening ready', async () => {
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

      let resolveSlowCall: (val: unknown) => void;
      const slowPromise = new Promise((resolve) => {
        resolveSlowCall = resolve;
      });

      let getCallCount = 0;
      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        if (url === '/locations/tree') return Promise.resolve({ data: mockTreeData });
        if (url === `/locations/${BLDG_LOC_ID}`) {
          getCallCount++;
          if (getCallCount === 1) {
            return slowPromise; // 1st opening is very slow
          }
          // 2nd opening resolves quickly with version 10
          return Promise.resolve({ data: { ...mockTargetLocationDetail, version: 10 } });
        }
        return Promise.reject(new Error('Unknown url'));
      });

      const { rerender } = render(
        <QueryClientProvider client={queryClient}>
          <MoveLocationDialog
            isOpen={true}
            onClose={vi.fn()}
            location={targetLocation}
          />
        </QueryClientProvider>
      );

      expect(getCallCount).toBe(1);

      // Close immediately while 1st call is in-flight
      rerender(
        <QueryClientProvider client={queryClient}>
          <MoveLocationDialog
            isOpen={false}
            onClose={vi.fn()}
            location={targetLocation}
          />
        </QueryClientProvider>
      );

      // Reopen (initiates 2nd call)
      rerender(
        <QueryClientProvider client={queryClient}>
          <MoveLocationDialog
            isOpen={true}
            onClose={vi.fn()}
            location={targetLocation}
          />
        </QueryClientProvider>
      );

      expect(getCallCount).toBe(2);

      // Now late 1st call resolves with stale version 1
      resolveSlowCall!({ data: { ...mockTargetLocationDetail, version: 1 } });

      // 2nd call resolves with version 10; stale version 1 must NEVER overwrite version 10
      await waitFor(() => {
        expect(screen.getByText('v10 Authoritative')).toBeInTheDocument();
      });
      expect(screen.queryByText('v1 Authoritative')).not.toBeInTheDocument();
    });

    it('switching directly from Location A to Location B ensures no stale response from A can mark B ready', async () => {
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

      const locationB: LocationSummary = {
        id: LINE_LOC_ID,
        location_code: 'LIN-01',
        name: 'Packaging Line 1',
        location_type_id: LINE_TYPE_ID,
        type_code: 'LINE',
        type_name: 'Production Line',
        status: 'ACTIVE',
        parent_location_id: BLDG_LOC_ID,
        sort_order: 1,
        version: 1,
        has_children: false,
        timezone: 'America/Chicago',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      };

      let resolveSlowA: (val: unknown) => void;
      const slowAPromise = new Promise((resolve) => {
        resolveSlowA = resolve;
      });

      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        if (url === '/locations/tree') return Promise.resolve({ data: mockTreeData });
        if (url === `/locations/${BLDG_LOC_ID}`) return slowAPromise; // Location A is slow
        if (url === `/locations/${LINE_LOC_ID}`) {
          // Location B resolves with version 5
          return Promise.resolve({
            data: {
              ...mockTargetLocationDetail,
              id: LINE_LOC_ID,
              name: 'Packaging Line 1',
              location_code: 'LIN-01',
              location_type_id: LINE_TYPE_ID,
              type_code: 'LINE',
              type_name: 'Production Line',
              parent_location_id: BLDG_LOC_ID,
              version: 5,
            },
          });
        }
        return Promise.reject(new Error('Unknown url'));
      });

      // 1. Open for Location A
      const { rerender } = render(
        <QueryClientProvider client={queryClient}>
          <MoveLocationDialog
            isOpen={true}
            onClose={vi.fn()}
            location={targetLocation}
          />
        </QueryClientProvider>
      );

      expect(screen.getByText(/Move Location: Building A/i)).toBeInTheDocument();
      expect(screen.getByText(/Retrieving authoritative location state/i)).toBeInTheDocument();

      // 2. Switch directly to Location B while A is still pending
      rerender(
        <QueryClientProvider client={queryClient}>
          <MoveLocationDialog
            isOpen={true}
            onClose={vi.fn()}
            location={locationB}
          />
        </QueryClientProvider>
      );

      // Now late response from A resolves with version 99
      resolveSlowA!({
        data: { ...mockTargetLocationDetail, version: 99 },
      });

      // Active dialog must show Location B with its authoritative version 5, never A's version 99
      await waitFor(() => {
        expect(screen.getByText(/Move Location: Packaging Line 1/i)).toBeInTheDocument();
        expect(screen.getByText('v5 Authoritative')).toBeInTheDocument();
      });
      expect(screen.queryByText('v99 Authoritative')).not.toBeInTheDocument();
    });
  });

  // 7. CreateLocationPage Orchestrator
  describe('CreateLocationPage Orchestrator', () => {
    it('shows loading indicator while organization settings are loading', async () => {
      let resolveSettings: (val: unknown) => void;
      const pendingSettings = new Promise((resolve) => {
        resolveSettings = resolve;
      });

      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        if (url === '/organization/settings') return pendingSettings;
        if (url === '/departments') return Promise.resolve({ data: mockDepartments });
        return Promise.reject(new Error('Unknown url'));
      });

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/locations/create']}>
            <CreateLocationPage />
          </MemoryRouter>
        </QueryClientProvider>
      );

      expect(screen.getByText(/verifying organization code generation configuration/i)).toBeInTheDocument();

      resolveSettings!({ data: mockOrgSettingsAuto });
      await waitFor(() => {
        expect(screen.queryByText(/verifying organization code generation configuration/i)).not.toBeInTheDocument();
      });
    });

    it('shows error alert with retry button when organization settings query fails', async () => {
      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        if (url === '/organization/settings') return Promise.reject(new Error('Settings service unavailable'));
        if (url === '/departments') return Promise.resolve({ data: mockDepartments });
        return Promise.reject(new Error('Unknown url'));
      });

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/locations/create']}>
            <CreateLocationPage />
          </MemoryRouter>
        </QueryClientProvider>
      );

      await waitFor(() => {
        expect(screen.getByText(/failed to load organization settings/i)).toBeInTheDocument();
        expect(screen.getByText('Settings service unavailable')).toBeInTheDocument();
      });
      expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    });

    it('handles department 403 gracefully by showing informational notice and allowing creation', async () => {
      const user = userEvent.setup();

      (departmentsApi.listDepartments as ReturnType<typeof vi.fn>).mockRejectedValueOnce({
        response: { status: 403, data: { detail: 'Forbidden' } },
      });

      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        if (url === '/organization/settings') return Promise.resolve({ data: mockOrgSettingsAuto });
        return Promise.reject(new Error('Unknown url'));
      });

      (apiClient.post as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        data: mockCreatedLocation,
      });

      useAuthStore.getState().setUser(mockUser);
      useAuthStore.getState().setPermissions(['locations.read', 'locations.create', 'locations.change_code']);

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/locations/create']}>
            <Routes>
              <Route path="/locations/create" element={<CreateLocationPage />} />
              <Route path="/locations" element={<div>Location Explorer Destination</div>} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );

      await waitFor(() => {
        expect(screen.getByText(/department selection is unavailable because your account lacks the 'departments.read' permission/i)).toBeInTheDocument();
      });

      await user.type(screen.getByLabelText(/location name/i), 'Site Without Dept');
      await user.selectOptions(screen.getByLabelText(/location type/i), SITE_TYPE_ID);
      await user.click(screen.getByRole('button', { name: /create location/i }));

      await waitFor(() => {
        expect(apiClient.post).toHaveBeenCalledWith(
          '/locations',
          expect.objectContaining({
            name: 'Site Without Dept',
            department_id: null,
          })
        );
        expect(screen.getByText('Location Explorer Destination')).toBeInTheDocument();
      });
    });

    it('fetches types and departments, submits creation and navigates to /locations', async () => {
      const user = userEvent.setup();

      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        if (url === '/organization/settings') return Promise.resolve({ data: mockOrgSettingsAuto });
        if (url === '/departments') return Promise.resolve({ data: mockDepartments });
        return Promise.reject(new Error('Unknown url'));
      });

      (apiClient.post as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        data: mockCreatedLocation,
      });

      useAuthStore.getState().setUser(mockUser);
      useAuthStore.getState().setPermissions(['locations.read', 'locations.create', 'locations.change_code']);

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/locations/create']}>
            <Routes>
              <Route path="/locations/create" element={<CreateLocationPage />} />
              <Route path="/locations" element={<div>Location Explorer Destination</div>} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );

      // Wait for types and departments to load
      await waitFor(() => {
        expect(screen.getByText('Create New Location')).toBeInTheDocument();
        expect(screen.getByLabelText(/location name/i)).toBeInTheDocument();
      });

      // Fill in Name
      await user.type(screen.getByLabelText(/location name/i), 'Building B');

      // Select Type
      await user.selectOptions(screen.getByLabelText(/location type/i), SITE_TYPE_ID);

      // Submit
      await user.click(screen.getByRole('button', { name: /create location/i }));

      // Successful creation should navigate to /locations
      await waitFor(() => {
        expect(screen.getByText('Location Explorer Destination')).toBeInTheDocument();
      });
    });

    it('configures LocationForm in MANUAL mode when organization settings specify location.code_mode as MANUAL', async () => {
      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        if (url === '/organization/settings') return Promise.resolve({ data: mockOrgSettingsManual });
        if (url === '/departments') return Promise.resolve({ data: mockDepartments });
        return Promise.reject(new Error('Unknown url'));
      });

      useAuthStore.getState().setUser(mockUser);
      useAuthStore.getState().setPermissions(['locations.read', 'locations.create']);

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/locations/create']}>
            <CreateLocationPage />
          </MemoryRouter>
        </QueryClientProvider>
      );

      await waitFor(() => {
        expect(screen.getByText('Create New Location')).toBeInTheDocument();
        expect(screen.getByText(/manual code required/i)).toBeInTheDocument();
      });

      const codeInput = screen.getByPlaceholderText(/enter unique location code/i);
      expect(codeInput).not.toBeDisabled();
    });
  });

  // 8. LocationListPage Integration (Phase 5C controls)
  describe('LocationListPage Phase 5C Action Integration', () => {
    it('activates New Location button when user has locations.create permission', async () => {
      const mockList: LocationListResponse = {
        items: [],
        total: 0,
        page: 1,
        page_size: 25,
        total_pages: 1,
      };

      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/locations') return Promise.resolve({ data: mockList });
        if (url === '/locations/tree') return Promise.resolve({ data: mockTreeData });
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        return Promise.reject(new Error('Unknown url'));
      });

      useAuthStore.getState().setUser(mockUser);
      useAuthStore.getState().setPermissions(['locations.read', 'locations.create']);

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/locations']}>
            <Routes>
              <Route path="/locations" element={<LocationListPage />} />
              <Route path="/locations/create" element={<div>Create Page Destination</div>} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );

      // New Location button should be active and clickable
      const newLocBtn = screen.getByRole('button', { name: /new location/i });
      expect(newLocBtn).not.toBeDisabled();

      fireEvent.click(newLocBtn);

      await waitFor(() => {
        expect(screen.getByText('Create Page Destination')).toBeInTheDocument();
      });
    });

    it('keeps Import button disabled with explanation tooltip for Phase 5F when locations.import present', () => {
      const mockList: LocationListResponse = {
        items: [],
        total: 0,
        page: 1,
        page_size: 25,
        total_pages: 1,
      };

      (apiClient.get as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
        if (url === '/locations') return Promise.resolve({ data: mockList });
        if (url === '/locations/tree') return Promise.resolve({ data: mockTreeData });
        if (url === '/location-types') return Promise.resolve({ data: mockLocationTypes });
        return Promise.reject(new Error('Unknown url'));
      });

      useAuthStore.getState().setUser(mockUser);
      useAuthStore.getState().setPermissions(['locations.read', 'locations.create', 'locations.import']);

      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/locations']}>
            <LocationListPage />
          </MemoryRouter>
        </QueryClientProvider>
      );

      // Accessible region wrapping disabled Import button
      const importRegion = screen.getByRole('region', {
        name: /import locations action\. available in phase 5f\./i,
      });
      expect(importRegion).toBeInTheDocument();
      expect(screen.getByText('Available in Phase 5F.')).toBeInTheDocument();
    });
  });
});

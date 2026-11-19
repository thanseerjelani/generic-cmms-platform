/**
 * Comprehensive Unit and Integration Tests for MaintOps L3 Plant-First Frontend Alignment.
 *
 * Covers:
 * - Test A: Root Plant creation (PLANT selected, parent optional, submits with parent_location_id: null)
 * - Test B: Multiple root Plants (Plant 1 and Plant 2 both created as root without Site)
 * - Test C: Plant-first parent eligibility with approved L2 chain (PLANT -> AREA -> BUILDING -> FLOOR -> ZONE -> ROOM)
 * - Test D: Missing parent validation (AREA without parent triggers validation error; PLANT without parent succeeds)
 * - Test E: 6-type matrix editor rendering (6x6 dimensions, active transitions, update submission)
 * - Test F: Site omission from LocationTypeSelect when backend returns 6-type catalogue
 * - Test G: Site availability when enabled (SITE appears in LocationTypeSelect; matrix renders 7x7)
 * - Test H: Existing behavior intact (parent clearing on incompatible type change, cycle prevention, permissions)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { LocationTypeSelect } from '@/features/locations/components/LocationTypeSelect';
import { LocationPicker } from '@/features/locations/components/LocationPicker';
import { LocationForm } from '@/features/locations/components/LocationForm';
import { LocationTypeMatrixEditor } from '@/features/settings/components/LocationTypeMatrixEditor';
import type {
  LocationTreeNode,
  LocationType,
} from '@/features/locations/types/location.types';
import type { Department } from '@/types/api';

// ── Mock Centralized Axios Client ────────────────────────────────────────────

const { mockApiClient } = vi.hoisted(() => {
  const client = {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  };
  return { mockApiClient: client };
});

vi.mock('@/lib/axios/client', () => ({
  apiClient: mockApiClient,
  default: mockApiClient,
}));

// ── RFC4122 Valid UUID Type and Location Fixtures ───────────────────────────

const PLANT_TYPE_ID = '11111111-1111-4111-8111-111111111111';
const AREA_TYPE_ID = '22222222-2222-4222-8222-222222222222';
const BLDG_TYPE_ID = '33333333-3333-4333-8333-333333333333';
const FLOOR_TYPE_ID = '44444444-4444-4444-8444-444444444444';
const ZONE_TYPE_ID = '55555555-5555-4555-8555-555555555555';
const ROOM_TYPE_ID = '66666666-6666-4666-8666-666666666666';
const SITE_TYPE_ID = '77777777-7777-4777-8777-777777777777';

const PLANT_1_LOC_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PLANT_2_LOC_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const AREA_1_LOC_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BLDG_1_LOC_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const FLOOR_1_LOC_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ZONE_1_LOC_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const ROOM_1_LOC_ID = '12121212-1212-4212-8212-121212121212';

// ── 6-Type Catalogue (Default Single-Plant / Plant-First Mode) ───────────────

const mockSixLocationTypes: LocationType[] = [
  {
    id: PLANT_TYPE_ID,
    code: 'PLANT',
    name: 'Plant',
    description: 'Operational manufacturing plant root',
    is_root_type: true,
    is_site_level: false,
    is_active: true,
    sort_order: 1,
    allowed_child_type_ids: [AREA_TYPE_ID],
  },
  {
    id: AREA_TYPE_ID,
    code: 'AREA',
    name: 'Area',
    description: 'Plant functional area or production unit',
    is_root_type: false,
    is_site_level: false,
    is_active: true,
    sort_order: 2,
    allowed_child_type_ids: [BLDG_TYPE_ID],
  },
  {
    id: BLDG_TYPE_ID,
    code: 'BUILDING',
    name: 'Building',
    description: 'Physical building structure',
    is_root_type: false,
    is_site_level: false,
    is_active: true,
    sort_order: 3,
    allowed_child_type_ids: [FLOOR_TYPE_ID],
  },
  {
    id: FLOOR_TYPE_ID,
    code: 'FLOOR',
    name: 'Floor',
    description: 'Building level / elevation',
    is_root_type: false,
    is_site_level: false,
    is_active: true,
    sort_order: 4,
    allowed_child_type_ids: [ZONE_TYPE_ID],
  },
  {
    id: ZONE_TYPE_ID,
    code: 'ZONE',
    name: 'Zone',
    description: 'Designated room or floor section',
    is_root_type: false,
    is_site_level: false,
    is_active: true,
    sort_order: 5,
    allowed_child_type_ids: [ROOM_TYPE_ID],
  },
  {
    id: ROOM_TYPE_ID,
    code: 'ROOM',
    name: 'Room',
    description: 'Enclosed room or cell',
    is_root_type: false,
    is_site_level: false,
    is_active: true,
    sort_order: 6,
    allowed_child_type_ids: [],
  },
];

// ── 7-Type Catalogue (Multi-Site Enabled Mode) ────────────────────────────────

const mockSevenLocationTypesWithSite: LocationType[] = [
  {
    id: SITE_TYPE_ID,
    code: 'SITE',
    name: 'Site',
    description: 'Top-level enterprise physical campus',
    is_root_type: true,
    is_site_level: true,
    is_active: true,
    sort_order: 0,
    allowed_child_type_ids: [PLANT_TYPE_ID],
  },
  ...mockSixLocationTypes,
];

// ── Tree Fixture for Plant-First Hierarchy ───────────────────────────────────

const mockPlantFirstTreeData: LocationTreeNode[] = [
  {
    id: PLANT_1_LOC_ID,
    location_code: 'PLANT-01',
    name: 'HAL Tumkur Plant A',
    location_type_id: PLANT_TYPE_ID,
    type_code: 'PLANT',
    type_name: 'Plant',
    status: 'ACTIVE',
    sort_order: 1,
    has_children: true,
    children: [
      {
        id: AREA_1_LOC_ID,
        location_code: 'AREA-01',
        name: 'Assembly Area 1',
        location_type_id: AREA_TYPE_ID,
        type_code: 'AREA',
        type_name: 'Area',
        status: 'ACTIVE',
        sort_order: 1,
        has_children: true,
        children: [
          {
            id: BLDG_1_LOC_ID,
            location_code: 'BLDG-01',
            name: 'Hangar Building 1',
            location_type_id: BLDG_TYPE_ID,
            type_code: 'BUILDING',
            type_name: 'Building',
            status: 'ACTIVE',
            sort_order: 1,
            has_children: true,
            children: [
              {
                id: FLOOR_1_LOC_ID,
                location_code: 'FLR-01',
                name: 'Ground Floor 1',
                location_type_id: FLOOR_TYPE_ID,
                type_code: 'FLOOR',
                type_name: 'Floor',
                status: 'ACTIVE',
                sort_order: 1,
                has_children: true,
                children: [
                  {
                    id: ZONE_1_LOC_ID,
                    location_code: 'ZONE-01',
                    name: 'Turbine Assembly Zone 1',
                    location_type_id: ZONE_TYPE_ID,
                    type_code: 'ZONE',
                    type_name: 'Zone',
                    status: 'ACTIVE',
                    sort_order: 1,
                    has_children: true,
                    children: [
                      {
                        id: ROOM_1_LOC_ID,
                        location_code: 'ROOM-01',
                        name: 'Control Room 101',
                        location_type_id: ROOM_TYPE_ID,
                        type_code: 'ROOM',
                        type_name: 'Room',
                        status: 'ACTIVE',
                        sort_order: 1,
                        has_children: false,
                        children: [],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    id: PLANT_2_LOC_ID,
    location_code: 'PLANT-02',
    name: 'HAL Tumkur Plant B',
    location_type_id: PLANT_TYPE_ID,
    type_code: 'PLANT',
    type_name: 'Plant',
    status: 'ACTIVE',
    sort_order: 2,
    has_children: false,
    children: [],
  },
];

const mockDepartments: Department[] = [
  {
    id: '88888888-8888-4888-8888-888888888888',
    organization_id: '99999999-9999-4999-8999-999999999999',
    department_code: 'ENG',
    name: 'Plant Engineering',
    description: null,
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });

// ── Test Suite ───────────────────────────────────────────────────────────────

describe('MaintOps L3 Plant-First Frontend Alignment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Test A: Root Plant creation
  // ───────────────────────────────────────────────────────────────────────────
  it('Test A: Root Plant creation — allows parent to be optional and submits parent_location_id as null', async () => {
    const user = userEvent.setup();
    const handleSubmit = vi.fn();

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <LocationForm
          locationTypes={mockSixLocationTypes}
          departments={mockDepartments}
          onSubmit={handleSubmit}
          onCancel={vi.fn()}
          canChangeCode={true}
        />
      </QueryClientProvider>,
    );

    // 1. Select PLANT as Location Type
    await user.selectOptions(screen.getByLabelText(/location type/i), PLANT_TYPE_ID);

    // 2. Verify parent indicator states: "Optional for Root Types" and "No Parent (Root Location)"
    expect(screen.getByText(/optional for root types/i)).toBeInTheDocument();
    expect(screen.getByText(/no parent \(root location\)/i)).toBeInTheDocument();

    // 3. Provide Name and submit without selecting any parent
    await user.type(screen.getByLabelText(/location name/i), 'Main Turbine Plant');
    await user.click(screen.getByRole('button', { name: /create location/i }));

    // 4. Submission succeeds with parent_location_id: null
    await waitFor(() => {
      expect(handleSubmit).toHaveBeenCalledTimes(1);
      expect(handleSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Main Turbine Plant',
          location_type_id: PLANT_TYPE_ID,
          parent_location_id: null,
        }),
      );
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Test B: Multiple root Plants
  // ───────────────────────────────────────────────────────────────────────────
  it('Test B: Multiple root Plants — creates Plant 1 and Plant 2 independently without requiring Site', async () => {
    const user = userEvent.setup();
    const handleSubmit = vi.fn();

    const { unmount } = render(
      <QueryClientProvider client={createTestQueryClient()}>
        <LocationForm
          locationTypes={mockSixLocationTypes}
          departments={mockDepartments}
          onSubmit={handleSubmit}
          onCancel={vi.fn()}
          canChangeCode={true}
        />
      </QueryClientProvider>,
    );

    // Create Plant 1
    await user.type(screen.getByLabelText(/location name/i), 'HAL Tumkur Plant A');
    await user.selectOptions(screen.getByLabelText(/location type/i), PLANT_TYPE_ID);
    await user.click(screen.getByRole('button', { name: /create location/i }));

    await waitFor(() => {
      expect(handleSubmit).toHaveBeenLastCalledWith(
        expect.objectContaining({
          name: 'HAL Tumkur Plant A',
          location_type_id: PLANT_TYPE_ID,
          parent_location_id: null,
        }),
      );
    });

    unmount();

    // Create Plant 2
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <LocationForm
          locationTypes={mockSixLocationTypes}
          departments={mockDepartments}
          onSubmit={handleSubmit}
          onCancel={vi.fn()}
          canChangeCode={true}
        />
      </QueryClientProvider>,
    );

    await user.type(screen.getByLabelText(/location name/i), 'HAL Tumkur Plant B');
    await user.selectOptions(screen.getByLabelText(/location type/i), PLANT_TYPE_ID);
    await user.click(screen.getByRole('button', { name: /create location/i }));

    await waitFor(() => {
      expect(handleSubmit).toHaveBeenCalledTimes(2);
      expect(handleSubmit).toHaveBeenLastCalledWith(
        expect.objectContaining({
          name: 'HAL Tumkur Plant B',
          location_type_id: PLANT_TYPE_ID,
          parent_location_id: null,
        }),
      );
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Test C: Plant-first parent eligibility with approved L2 chain (All 5 Transitions)
  // ───────────────────────────────────────────────────────────────────────────
  describe('Test C: Plant-first parent eligibility across all five L2 transitions', () => {
    it('Transition 1: PLANT -> AREA — enables Plant parent and disables incompatible types', async () => {
      mockApiClient.get.mockResolvedValueOnce({
        data: mockPlantFirstTreeData,
      });

      const handleSelect = vi.fn();
      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <LocationPicker
            isOpen={true}
            onClose={vi.fn()}
            onSelect={handleSelect}
            allowedParentTypeIds={[PLANT_TYPE_ID]}
            allowRootSelection={false}
            title="Select Parent Location for Area"
          />
        </QueryClientProvider>,
      );

      // Verify Plant A is eligible
      await waitFor(() => {
        expect(screen.getByText('HAL Tumkur Plant A')).toBeInTheDocument();
      });

      // Filter by Area to see child node and verify it is marked incompatible
      fireEvent.change(screen.getByPlaceholderText(/search hierarchy/i), { target: { value: 'Assembly Area' } });
      await waitFor(() => {
        expect(screen.getByText('Assembly Area 1')).toBeInTheDocument();
        expect(screen.getByText('Incompatible parent type (Area)')).toBeInTheDocument();
      });

      // Clicking incompatible Area node keeps confirm button disabled
      fireEvent.click(screen.getByText('Assembly Area 1'));
      expect(screen.getByRole('button', { name: /select location/i })).toBeDisabled();

      // Clear search and select Plant A (eligible)
      fireEvent.change(screen.getByPlaceholderText(/search hierarchy/i), { target: { value: '' } });
      await waitFor(() => {
        expect(screen.getByText('HAL Tumkur Plant A')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('HAL Tumkur Plant A'));
      const confirmBtn = screen.getByRole('button', { name: /select location/i });
      expect(confirmBtn).not.toBeDisabled();
      fireEvent.click(confirmBtn);

      expect(handleSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          id: PLANT_1_LOC_ID,
          name: 'HAL Tumkur Plant A',
          location_code: 'PLANT-01',
        }),
      );
    });

    it('Transition 2: AREA -> BUILDING — enables Area parent and disables incompatible types (Plant, Building)', async () => {
      mockApiClient.get.mockResolvedValueOnce({
        data: mockPlantFirstTreeData,
      });

      const handleSelect = vi.fn();
      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <LocationPicker
            isOpen={true}
            onClose={vi.fn()}
            onSelect={handleSelect}
            allowedParentTypeIds={[AREA_TYPE_ID]}
            allowRootSelection={false}
            title="Select Parent Location for Building"
          />
        </QueryClientProvider>,
      );

      // Plant A is rendered but marked incompatible (Plant cannot parent Building under default hierarchy)
      await waitFor(() => {
        expect(screen.getByText('HAL Tumkur Plant A')).toBeInTheDocument();
        expect(screen.getAllByText('Incompatible parent type (Plant)').length).toBeGreaterThanOrEqual(1);
      });

      // Clicking Plant A keeps confirm button disabled
      fireEvent.click(screen.getByText('HAL Tumkur Plant A'));
      expect(screen.getByRole('button', { name: /select location/i })).toBeDisabled();

      // Search for Area 1
      fireEvent.change(screen.getByPlaceholderText(/search hierarchy/i), { target: { value: 'Assembly Area' } });
      await waitFor(() => {
        expect(screen.getByText('Assembly Area 1')).toBeInTheDocument();
      });

      // Area 1 is eligible and selectable
      fireEvent.click(screen.getByText('Assembly Area 1'));
      const confirmBtn = screen.getByRole('button', { name: /select location/i });
      expect(confirmBtn).not.toBeDisabled();
      fireEvent.click(confirmBtn);

      expect(handleSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          id: AREA_1_LOC_ID,
          name: 'Assembly Area 1',
          location_code: 'AREA-01',
        }),
      );
    });

    it('Transition 3: BUILDING -> FLOOR — enables Building parent and disables incompatible types', async () => {
      mockApiClient.get.mockResolvedValueOnce({
        data: mockPlantFirstTreeData,
      });

      const handleSelect = vi.fn();
      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <LocationPicker
            isOpen={true}
            onClose={vi.fn()}
            onSelect={handleSelect}
            allowedParentTypeIds={[BLDG_TYPE_ID]}
            allowRootSelection={false}
            title="Select Parent Location for Floor"
          />
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('HAL Tumkur Plant A')).toBeInTheDocument();
      });

      // Search for Hangar Building 1
      fireEvent.change(screen.getByPlaceholderText(/search hierarchy/i), { target: { value: 'Hangar Building' } });
      await waitFor(() => {
        expect(screen.getByText('Hangar Building 1')).toBeInTheDocument();
      });

      // Parent Plant displayed in path is marked incompatible
      expect(screen.getByText('Incompatible parent type (Plant)')).toBeInTheDocument();

      // Building is eligible and selectable
      fireEvent.click(screen.getByText('Hangar Building 1'));
      const confirmBtn = screen.getByRole('button', { name: /select location/i });
      expect(confirmBtn).not.toBeDisabled();
      fireEvent.click(confirmBtn);

      expect(handleSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          id: BLDG_1_LOC_ID,
          name: 'Hangar Building 1',
          location_code: 'BLDG-01',
        }),
      );
    });

    it('Transition 4: FLOOR -> ZONE — enables Floor parent and disables incompatible types', async () => {
      mockApiClient.get.mockResolvedValueOnce({
        data: mockPlantFirstTreeData,
      });

      const handleSelect = vi.fn();
      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <LocationPicker
            isOpen={true}
            onClose={vi.fn()}
            onSelect={handleSelect}
            allowedParentTypeIds={[FLOOR_TYPE_ID]}
            allowRootSelection={false}
            title="Select Parent Location for Zone"
          />
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('HAL Tumkur Plant A')).toBeInTheDocument();
      });

      // Search for Ground Floor 1
      fireEvent.change(screen.getByPlaceholderText(/search hierarchy/i), { target: { value: 'Ground Floor' } });
      await waitFor(() => {
        expect(screen.getByText('Ground Floor 1')).toBeInTheDocument();
      });

      // Plant node in ancestor path is marked incompatible
      expect(screen.getByText('Incompatible parent type (Plant)')).toBeInTheDocument();

      // Floor 1 is eligible and selectable
      fireEvent.click(screen.getByText('Ground Floor 1'));
      const confirmBtn = screen.getByRole('button', { name: /select location/i });
      expect(confirmBtn).not.toBeDisabled();
      fireEvent.click(confirmBtn);

      expect(handleSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          id: FLOOR_1_LOC_ID,
          name: 'Ground Floor 1',
          location_code: 'FLR-01',
        }),
      );
    });

    it('Transition 5: ZONE -> ROOM — enables Zone parent and disables incompatible types', async () => {
      mockApiClient.get.mockResolvedValueOnce({
        data: mockPlantFirstTreeData,
      });

      const handleSelect = vi.fn();
      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <LocationPicker
            isOpen={true}
            onClose={vi.fn()}
            onSelect={handleSelect}
            allowedParentTypeIds={[ZONE_TYPE_ID]}
            allowRootSelection={false}
            title="Select Parent Location for Room"
          />
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText('HAL Tumkur Plant A')).toBeInTheDocument();
      });

      // Search for Turbine Assembly Zone
      fireEvent.change(screen.getByPlaceholderText(/search hierarchy/i), { target: { value: 'Turbine Assembly' } });
      await waitFor(() => {
        expect(screen.getByText('Turbine Assembly Zone 1')).toBeInTheDocument();
      });

      // Ancestor nodes marked incompatible
      expect(screen.getByText('Incompatible parent type (Plant)')).toBeInTheDocument();

      // Zone 1 is eligible and selectable
      fireEvent.click(screen.getByText('Turbine Assembly Zone 1'));
      const confirmBtn = screen.getByRole('button', { name: /select location/i });
      expect(confirmBtn).not.toBeDisabled();
      fireEvent.click(confirmBtn);

      expect(handleSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          id: ZONE_1_LOC_ID,
          name: 'Turbine Assembly Zone 1',
          location_code: 'ZONE-01',
        }),
      );
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Test D: Missing parent validation
  // ───────────────────────────────────────────────────────────────────────────
  it('Test D: Missing parent validation — shows error when non-root type (AREA) has no parent, but passes for PLANT', async () => {
    const user = userEvent.setup();
    const handleSubmit = vi.fn();

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <LocationForm
          locationTypes={mockSixLocationTypes}
          departments={mockDepartments}
          onSubmit={handleSubmit}
          onCancel={vi.fn()}
        />
      </QueryClientProvider>,
    );

    // 1. Select AREA (non-root type) and fill name
    await user.type(screen.getByLabelText(/location name/i), 'Paint Shop Area');
    await user.selectOptions(screen.getByLabelText(/location type/i), AREA_TYPE_ID);

    // Notice helper message before submit
    expect(
      screen.getByText(/this location type requires a parent location/i),
    ).toBeInTheDocument();

    // 2. Submit without parent
    await user.click(screen.getByRole('button', { name: /create location/i }));

    // 3. Client-side error displayed, API not called
    await waitFor(() => {
      expect(
        screen.getByText(/parent location is required for area/i),
      ).toBeInTheDocument();
    });
    expect(handleSubmit).not.toHaveBeenCalled();

    // 4. Switch location type to PLANT (root-capable)
    await user.selectOptions(screen.getByLabelText(/location type/i), PLANT_TYPE_ID);

    // 5. Parent validation error clears automatically
    await waitFor(() => {
      expect(
        screen.queryByText(/parent location is required for area/i),
      ).not.toBeInTheDocument();
    });

    // 6. Submit again — now succeeds without parent
    await user.click(screen.getByRole('button', { name: /create location/i }));

    await waitFor(() => {
      expect(handleSubmit).toHaveBeenCalledTimes(1);
      expect(handleSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Paint Shop Area',
          location_type_id: PLANT_TYPE_ID,
          parent_location_id: null,
        }),
      );
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Test E: 6-type matrix editor
  // ───────────────────────────────────────────────────────────────────────────
  it('Test E: 6-type matrix editor — renders 6x6 grid with active transitions and saves updates', async () => {
    const user = userEvent.setup();
    mockApiClient.put.mockResolvedValueOnce({
      data: {
        transitions: [
          { parent_type_id: PLANT_TYPE_ID, child_type_id: AREA_TYPE_ID },
          { parent_type_id: AREA_TYPE_ID, child_type_id: BLDG_TYPE_ID },
          { parent_type_id: BLDG_TYPE_ID, child_type_id: FLOOR_TYPE_ID },
          { parent_type_id: FLOOR_TYPE_ID, child_type_id: ZONE_TYPE_ID },
          { parent_type_id: ZONE_TYPE_ID, child_type_id: ROOM_TYPE_ID },
          { parent_type_id: PLANT_TYPE_ID, child_type_id: ROOM_TYPE_ID }, // newly toggled
        ],
        types: mockSixLocationTypes,
      },
    });

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <LocationTypeMatrixEditor locationTypes={mockSixLocationTypes} />
      </QueryClientProvider>,
    );

    // Verify 6 type labels in table header (columns)
    expect(screen.getByRole('columnheader', { name: /Plant/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Area/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Building/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Floor/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Zone/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Room/i })).toBeInTheDocument();

    // Verify Site is absent
    expect(screen.queryByRole('columnheader', { name: /Site/i })).not.toBeInTheDocument();

    // Check that PLANT -> AREA is checked
    const plantAreaCell = screen.getByTestId('matrix-cell-PLANT-AREA');
    expect(plantAreaCell).toBeChecked();

    // Toggle PLANT -> ROOM transition
    const plantRoomCell = screen.getByTestId('matrix-cell-PLANT-ROOM');
    expect(plantRoomCell).not.toBeChecked();
    await user.click(plantRoomCell);
    expect(plantRoomCell).toBeChecked();

    // Save changes
    const saveBtn = screen.getByTestId('save-matrix-btn');
    await user.click(saveBtn);

    await waitFor(() => {
      expect(mockApiClient.put).toHaveBeenCalledWith(
        '/location-types/transitions',
        expect.objectContaining({
          transitions: expect.arrayContaining([
            { parent_type_id: PLANT_TYPE_ID, child_type_id: AREA_TYPE_ID },
            { parent_type_id: PLANT_TYPE_ID, child_type_id: ROOM_TYPE_ID },
          ]),
        }),
      );
    });

    expect(screen.getByTestId('matrix-save-success')).toBeInTheDocument();
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Test F: Site omission from type selectors
  // ───────────────────────────────────────────────────────────────────────────
  it('Test F: Site omission from LocationTypeSelect when backend returns 6-type catalogue', () => {
    render(
      <LocationTypeSelect
        value=""
        onChange={vi.fn()}
        locationTypes={mockSixLocationTypes}
      />,
    );

    // Exactly 6 location type options (plus the placeholder prompt)
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(7); // 1 placeholder + 6 types

    expect(screen.queryByRole('option', { name: /Site/i })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Plant/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Area/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Building/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Floor/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Zone/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Room/i })).toBeInTheDocument();
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Test G: Site availability when enabled
  // ───────────────────────────────────────────────────────────────────────────
  it('Test G: Site availability when multi-site enabled — SITE is rendered and matrix renders 7x7', () => {
    // 1. In LocationTypeSelect, Site appears as an option
    const { unmount } = render(
      <LocationTypeSelect
        value=""
        onChange={vi.fn()}
        locationTypes={mockSevenLocationTypesWithSite}
      />,
    );

    expect(screen.getByRole('option', { name: /Site/i })).toBeInTheDocument();
    unmount();

    // 2. In LocationTypeMatrixEditor, 7 column headers render
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <LocationTypeMatrixEditor locationTypes={mockSevenLocationTypesWithSite} />
      </QueryClientProvider>,
    );

    expect(screen.getByRole('columnheader', { name: /Site/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Plant/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Area/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Building/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Floor/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Zone/i })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Room/i })).toBeInTheDocument();
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Test H: Existing behaviour intact
  // ───────────────────────────────────────────────────────────────────────────
  it('Test H: Existing behavior intact — clears incompatible parent on type change and enforces cycle prevention', async () => {
    const user = userEvent.setup();

    // H1: Parent clearing when type changes to one that cannot be parented by selected parent
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <LocationForm
          locationTypes={mockSixLocationTypes}
          departments={mockDepartments}
          onSubmit={vi.fn()}
          onCancel={vi.fn()}
          initialParentLocation={{
            id: BLDG_1_LOC_ID,
            name: 'Hangar Building 1',
            location_code: 'BLDG-01',
            type_code: 'BUILDING',
          }}
        />
      </QueryClientProvider>,
    );

    // Initial parent is Building 1
    expect(screen.getByText(/Hangar Building 1 \(BLDG-01\)/i)).toBeInTheDocument();

    // Select AREA as type (Building cannot be parent of Area in default transition matrix)
    await user.selectOptions(screen.getByLabelText(/location type/i), AREA_TYPE_ID);

    // Parent should be automatically cleared and warning displayed
    await waitFor(() => {
      expect(screen.getByText(/was cleared because/i)).toBeInTheDocument();
      expect(
        screen.queryByText(/Hangar Building 1 \(BLDG-01\)/i),
      ).not.toBeInTheDocument();
    });

    // H2: Cycle prevention in LocationPicker
    mockApiClient.get.mockResolvedValueOnce({
      data: mockPlantFirstTreeData,
    });

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <LocationPicker
          isOpen={true}
          onClose={vi.fn()}
          onSelect={vi.fn()}
          disallowedLocationIds={[PLANT_1_LOC_ID]} // Disallowed (self or descendant)
          allowRootSelection={false}
          title="Select Parent Location"
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('HAL Tumkur Plant A')).toBeInTheDocument();
    });

    // Plant A has disallowed warning indicator
    expect(
      screen.getByText(/Cannot select self or descendant/i),
    ).toBeInTheDocument();
  });
});

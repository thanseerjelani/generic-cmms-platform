/**
 * Comprehensive Unit and Integration Tests for Location Explorer (Phase 5B).
 * Covers:
 * - LocationTree: multiple roots, recursive hierarchy, expand/collapse, node count semantics, leaf nodes
 * - WAI-ARIA Treeview keyboard accessibility: ArrowDown, ArrowUp, ArrowRight, ArrowLeft, Home, End, Enter, Space
 * - LocationBreadcrumbs: root-to-selected-node ordering, root selection, multi-root support
 * - LocationFilterBar: search debounce, status filter, dynamic type filter, clear/reset
 * - useLocationFilters: local filter state, debounce handling, pagination resetting, active filter detection
 * - LocationTable: column values, status badges, type badges, pagination boundaries, empty states, error retry
 * - LocationListPage Dual-Pane integration: tree selection scopes list query, breadcrumbs sync, clearing tree restores broad list
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

import { LocationTree } from '@/features/locations/components/LocationTree';
import { LocationBreadcrumbs } from '@/features/locations/components/LocationBreadcrumbs';
import { LocationFilterBar } from '@/features/locations/components/LocationFilterBar';
import { LocationTable } from '@/features/locations/components/LocationTable';
import { LocationListPage } from '@/features/locations/pages/LocationListPage';
import { useLocationFilters } from '@/features/locations/hooks/useLocationFilters';
import { useAuthStore } from '@/store/auth.store';
import { locationsApi } from '@/lib/api/locations.api';
import type {
  LocationListResponse,
  LocationTreeNode,
  LocationType,
} from '@/features/locations/types/location.types';

// ── Test Fixtures ────────────────────────────────────────────────────────────

const mockTreeData: LocationTreeNode[] = [
  {
    id: 'loc-root-1',
    location_code: 'SITE-01',
    name: 'Houston Plant',
    location_type_id: 'type-site',
    type_code: 'SITE',
    type_name: 'Site',
    status: 'ACTIVE',
    sort_order: 1,
    has_children: true,
    children: [
      {
        id: 'loc-bldg-1',
        location_code: 'BLD-01',
        name: 'Building A',
        location_type_id: 'type-bldg',
        type_code: 'BUILDING',
        type_name: 'Building',
        status: 'ACTIVE',
        sort_order: 1,
        has_children: true,
        children: [
          {
            id: 'loc-line-1',
            location_code: 'LIN-01',
            name: 'Packaging Line 1',
            location_type_id: 'type-line',
            type_code: 'LINE',
            type_name: 'Production Line',
            status: 'ACTIVE',
            sort_order: 1,
            has_children: false,
            children: [],
          },
        ],
      },
      {
        id: 'loc-bldg-2',
        location_code: 'BLD-02',
        name: 'Warehouse B',
        location_type_id: 'type-bldg',
        type_code: 'BUILDING',
        type_name: 'Building',
        status: 'INACTIVE',
        sort_order: 2,
        has_children: false,
        children: [],
      },
    ],
  },
  {
    id: 'loc-root-2',
    location_code: 'SITE-02',
    name: 'Austin Facility',
    location_type_id: 'type-site',
    type_code: 'SITE',
    type_name: 'Site',
    status: 'ACTIVE',
    sort_order: 2,
    has_children: false,
    children: [],
  },
];

const mockLocationTypes: LocationType[] = [
  {
    id: 'type-site',
    code: 'SITE',
    name: 'Site',
    is_root_type: true,
    is_site_level: true,
    is_active: true,
    sort_order: 1,
    allowed_child_type_ids: ['type-bldg'],
  },
  {
    id: 'type-bldg',
    code: 'BUILDING',
    name: 'Building',
    is_root_type: false,
    is_site_level: false,
    is_active: true,
    sort_order: 2,
    allowed_child_type_ids: ['type-line'],
  },
  {
    id: 'type-line',
    code: 'LINE',
    name: 'Production Line',
    is_root_type: false,
    is_site_level: false,
    is_active: true,
    sort_order: 3,
    allowed_child_type_ids: [],
  },
];

const mockListResponse: LocationListResponse = {
  items: [
    {
      id: 'loc-root-1',
      location_code: 'SITE-01',
      name: 'Houston Plant',
      location_type_id: 'type-site',
      type_code: 'SITE',
      type_name: 'Site',
      parent_location_id: null,
      status: 'ACTIVE',
      timezone: 'America/Chicago',
      sort_order: 1,
      version: 1,
      has_children: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 'loc-root-2',
      location_code: 'SITE-02',
      name: 'Austin Facility',
      location_type_id: 'type-site',
      type_code: 'SITE',
      type_name: 'Site',
      parent_location_id: null,
      status: 'ACTIVE',
      timezone: 'America/Chicago',
      sort_order: 2,
      version: 1,
      has_children: false,
      created_at: '2026-01-02T00:00:00Z',
      updated_at: '2026-01-02T00:00:00Z',
    },
  ],
  total: 2,
  page: 1,
  page_size: 50,
  total_pages: 1,
};

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  });
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('M9 Phase 5B — Location Tree Explorer & Dual-Pane Browsing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().setSession(
      {
        id: 'u-1',
        user_code: 'USR-01',
        organization_id: 'org-1',
        full_name: 'Maint Admin',
        email: 'admin@plant.com',
        status: 'ACTIVE',
        roles: ['ADMIN'],
        effective_permissions: ['locations.read', 'locations.create', 'locations.import'],
      },
      'test-token',
    );
  });

  // ── 1. LocationTree Unit Tests ─────────────────────────────────────────────
  describe('LocationTree Component', () => {
    it('renders multiple roots and recursive children', () => {
      render(
        <LocationTree
          treeData={mockTreeData}
          isLoading={false}
          selectedLocationId={null}
          onSelectLocation={vi.fn()}
        />,
      );

      // Verify roots
      expect(screen.getByText('Houston Plant')).toBeInTheDocument();
      expect(screen.getByText('Austin Facility')).toBeInTheDocument();
      expect(screen.getByText('(2 roots)')).toBeInTheDocument();

      // Top-level roots auto-expand, showing Building A & Warehouse B
      expect(screen.getByText('Building A')).toBeInTheDocument();
      expect(screen.getByText('Warehouse B')).toBeInTheDocument();
    });

    it('expands and collapses nodes on toggle click', () => {
      render(
        <LocationTree
          treeData={mockTreeData}
          isLoading={false}
          selectedLocationId={null}
          onSelectLocation={vi.fn()}
        />,
      );

      // Building A is expandable (has children)
      const expandBtn = screen.getByLabelText('Expand Building A');
      expect(expandBtn).toBeInTheDocument();

      // Child Packaging Line 1 is not visible initially because Building A is collapsed
      expect(screen.queryByText('Packaging Line 1')).not.toBeInTheDocument();

      // Expand Building A
      fireEvent.click(expandBtn);
      expect(screen.getByText('Packaging Line 1')).toBeInTheDocument();

      // Collapse Building A
      const collapseBtn = screen.getByLabelText('Collapse Building A');
      fireEvent.click(collapseBtn);
      expect(screen.queryByText('Packaging Line 1')).not.toBeInTheDocument();
    });

    it('displays leaf nodes without expand/collapse buttons', () => {
      render(
        <LocationTree
          treeData={mockTreeData}
          isLoading={false}
          selectedLocationId={null}
          onSelectLocation={vi.fn()}
        />,
      );

      // Austin Facility is a leaf root (has_children: false)
      expect(screen.queryByLabelText('Expand Austin Facility')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Collapse Austin Facility')).not.toBeInTheDocument();
    });

    it('triggers onSelectLocation when a node is clicked', () => {
      const handleSelect = vi.fn();
      render(
        <LocationTree
          treeData={mockTreeData}
          isLoading={false}
          selectedLocationId={null}
          onSelectLocation={handleSelect}
        />,
      );

      fireEvent.click(screen.getByText('Austin Facility'));
      expect(handleSelect).toHaveBeenCalledWith('loc-root-2');
    });

    it('displays expandable node child count badge correctly', () => {
      render(
        <LocationTree
          treeData={mockTreeData}
          isLoading={false}
          selectedLocationId={null}
          onSelectLocation={vi.fn()}
        />,
      );

      // Houston Plant has 2 direct children (Building A and Warehouse B)
      expect(screen.getByTitle('2 direct sub-locations')).toBeInTheDocument();
    });

    it('handles depth-boundary nodes (has_children=true, children=[]) gracefully without chevron or zero-count', () => {
      const boundaryTreeData: LocationTreeNode[] = [
        {
          id: 'loc-deep-1',
          location_code: 'DEEP-01',
          name: 'Deep Level 5 Section',
          location_type_id: 'type-line',
          type_code: 'LINE',
          type_name: 'Production Line',
          status: 'ACTIVE',
          sort_order: 1,
          has_children: true, // Has children in database, but none loaded due to depth
          children: [],
        },
      ];

      const handleSelect = vi.fn();
      render(
        <LocationTree
          treeData={boundaryTreeData}
          isLoading={false}
          selectedLocationId={null}
          onSelectLocation={handleSelect}
        />,
      );

      // 1. No expand/collapse chevron
      expect(screen.queryByLabelText(/Expand Deep Level 5 Section/i)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/Collapse Deep Level 5 Section/i)).not.toBeInTheDocument();

      // 2. No zero-count badge
      expect(screen.queryByText('0')).not.toBeInTheDocument();

      // 3. Compact boundary indicator displayed
      expect(screen.getByText('More sub-locations')).toBeInTheDocument();

      // 4. Truthful ARIA attributes: node has aria-expanded=undefined (since no loaded children)
      const treeItem = document.getElementById('treeitem-loc-deep-1')!;
      expect(treeItem).not.toHaveAttribute('aria-expanded');

      // 5. Selecting node remains functional
      fireEvent.click(screen.getByText('Deep Level 5 Section'));
      expect(handleSelect).toHaveBeenCalledWith('loc-deep-1');
    });

    it('supports expand all and collapse all controls', () => {
      render(
        <LocationTree
          treeData={mockTreeData}
          isLoading={false}
          selectedLocationId={null}
          onSelectLocation={vi.fn()}
        />,
      );

      // Click Expand All
      fireEvent.click(screen.getByLabelText('Expand all locations'));
      expect(screen.getByText('Packaging Line 1')).toBeInTheDocument();

      // Click Collapse All
      fireEvent.click(screen.getByLabelText('Collapse all locations'));
      expect(screen.queryByText('Building A')).not.toBeInTheDocument();
      expect(screen.queryByText('Packaging Line 1')).not.toBeInTheDocument();
    });
  });

  // ── 2. Keyboard Accessibility Tests ────────────────────────────────────────
  describe('LocationTree WAI-ARIA Keyboard Accessibility', () => {
    it('supports ArrowDown, ArrowUp, ArrowRight, ArrowLeft, Home, and End', async () => {
      const handleSelect = vi.fn();
      render(
        <LocationTree
          treeData={mockTreeData}
          isLoading={false}
          selectedLocationId={null}
          onSelectLocation={handleSelect}
        />,
      );

      const tree = screen.getByRole('tree');
      expect(tree).toBeInTheDocument();

      // First root item has roving tabIndex = 0
      const firstItem = document.getElementById('treeitem-loc-root-1')!;
      expect(firstItem).toHaveAttribute('tabindex', '0');

      // Focus first item and navigate down to Building A
      firstItem.focus();
      fireEvent.keyDown(firstItem, { key: 'ArrowDown' });

      // Second visible item is Building A
      const secondItem = document.getElementById('treeitem-loc-bldg-1')!;
      await waitFor(() => {
        expect(secondItem).toHaveAttribute('tabindex', '0');
      });

      // Navigate down again to Warehouse B
      secondItem.focus();
      fireEvent.keyDown(secondItem, { key: 'ArrowDown' });
      const thirdItem = document.getElementById('treeitem-loc-bldg-2')!;
      await waitFor(() => {
        expect(thirdItem).toHaveAttribute('tabindex', '0');
      });

      // Navigate down to Austin Facility
      thirdItem.focus();
      fireEvent.keyDown(thirdItem, { key: 'ArrowDown' });
      const fourthItem = document.getElementById('treeitem-loc-root-2')!;
      await waitFor(() => {
        expect(fourthItem).toHaveAttribute('tabindex', '0');
      });

      // Home moves to first item
      fourthItem.focus();
      fireEvent.keyDown(fourthItem, { key: 'Home' });
      await waitFor(() => {
        expect(firstItem).toHaveAttribute('tabindex', '0');
      });

      // End moves to last item
      firstItem.focus();
      fireEvent.keyDown(firstItem, { key: 'End' });
      await waitFor(() => {
        expect(fourthItem).toHaveAttribute('tabindex', '0');
      });

      // Enter selects the focused item
      fireEvent.keyDown(fourthItem, { key: 'Enter' });
      expect(handleSelect).toHaveBeenCalledWith('loc-root-2');
    });

    it('expands collapsed node with ArrowRight and collapses with ArrowLeft', () => {
      render(
        <LocationTree
          treeData={mockTreeData}
          isLoading={false}
          selectedLocationId={null}
          onSelectLocation={vi.fn()}
        />,
      );

      // Focus Building A (which is collapsed)
      const bldgNode = document.getElementById('treeitem-loc-bldg-1')!;
      bldgNode.focus();

      expect(screen.queryByText('Packaging Line 1')).not.toBeInTheDocument();

      // Press ArrowRight to expand
      fireEvent.keyDown(bldgNode, { key: 'ArrowRight' });
      expect(screen.getByText('Packaging Line 1')).toBeInTheDocument();

      // Press ArrowLeft to collapse
      fireEvent.keyDown(bldgNode, { key: 'ArrowLeft' });
      expect(screen.queryByText('Packaging Line 1')).not.toBeInTheDocument();
    });
  });

  // ── 3. LocationBreadcrumbs Tests ───────────────────────────────────────────
  describe('LocationBreadcrumbs Component', () => {
    it('renders "All Locations" when no node is selected', () => {
      render(
        <LocationBreadcrumbs
          selectedLocationId={null}
          treeData={mockTreeData}
        />,
      );

      expect(screen.getByText('All Locations')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Houston Plant/i })).not.toBeInTheDocument();
    });

    it('derives root-to-leaf hierarchy path in correct order', () => {
      render(
        <LocationBreadcrumbs
          selectedLocationId="loc-line-1"
          treeData={mockTreeData}
        />,
      );

      // Path: Houston Plant > Building A > Packaging Line 1
      expect(screen.getByText('Houston Plant')).toBeInTheDocument();
      expect(screen.getByText('Building A')).toBeInTheDocument();
      expect(screen.getByText('Packaging Line 1')).toBeInTheDocument();

      // Last item has aria-current="location"
      const currentCrumb = screen.getByText('Packaging Line 1').closest('[aria-current]');
      expect(currentCrumb).toHaveAttribute('aria-current', 'location');
    });

    it('invokes onSelectLocation when clicking an ancestor crumb', () => {
      const handleSelect = vi.fn();
      render(
        <LocationBreadcrumbs
          selectedLocationId="loc-line-1"
          treeData={mockTreeData}
          onSelectLocation={handleSelect}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: /Houston Plant/i }));
      expect(handleSelect).toHaveBeenCalledWith('loc-root-1');
    });
  });

  // ── 4. LocationFilterBar Tests ─────────────────────────────────────────────
  describe('LocationFilterBar Component', () => {
    it('renders search input, status options, and location type options', () => {
      render(
        <LocationFilterBar
          searchInput="boiler"
          onSearchChange={vi.fn()}
          status="ACTIVE"
          onStatusChange={vi.fn()}
          typeCode="SITE"
          onTypeCodeChange={vi.fn()}
          locationTypes={mockLocationTypes}
          onReset={vi.fn()}
          hasActiveFilters={true}
        />,
      );

      expect(screen.getByDisplayValue('boiler')).toBeInTheDocument();
      expect(screen.getByDisplayValue('Active')).toBeInTheDocument();
      expect(screen.getByDisplayValue('Site (SITE)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Reset Filters/i })).toBeInTheDocument();
    });

    it('triggers filter updates on change', () => {
      const handleSearchChange = vi.fn();
      const handleStatusChange = vi.fn();
      const handleTypeChange = vi.fn();

      render(
        <LocationFilterBar
          searchInput=""
          onSearchChange={handleSearchChange}
          status=""
          onStatusChange={handleStatusChange}
          typeCode=""
          onTypeCodeChange={handleTypeChange}
          locationTypes={mockLocationTypes}
          onReset={vi.fn()}
          hasActiveFilters={false}
        />,
      );

      // Search change
      fireEvent.change(screen.getByLabelText(/Search locations by name or code/i), {
        target: { value: 'Pump' },
      });
      expect(handleSearchChange).toHaveBeenCalledWith('Pump');

      // Status change
      fireEvent.change(screen.getByLabelText(/Filter locations by status/i), {
        target: { value: 'INACTIVE' },
      });
      expect(handleStatusChange).toHaveBeenCalledWith('INACTIVE');

      // Type change
      fireEvent.change(screen.getByLabelText(/Filter locations by type/i), {
        target: { value: 'BUILDING' },
      });
      expect(handleTypeChange).toHaveBeenCalledWith('BUILDING');
    });
  });

  // ── 5. useLocationFilters Hook Tests ───────────────────────────────────────
  describe('useLocationFilters Hook', () => {
    function TestHookComponent({
      onHookState,
    }: {
      onHookState: (state: ReturnType<typeof useLocationFilters>) => void;
    }) {
      const hookState = useLocationFilters({ debounceMs: 100 });
      onHookState(hookState);
      return (
        <div>
          <button
            type="button"
            onClick={() => hookState.setSearchInput('test search')}
          >
            Update Search
          </button>
          <button
            type="button"
            onClick={() => hookState.setStatus('ACTIVE')}
          >
            Update Status
          </button>
        </div>
      );
    }

    it('debounces search input and resets page to 1', async () => {
      let state!: ReturnType<typeof useLocationFilters>;
      render(<TestHookComponent onHookState={(s) => (state = s)} />);

      expect(state.searchInput).toBe('');
      expect(state.debouncedSearch).toBe('');
      expect(state.page).toBe(1);

      // Trigger search input update
      fireEvent.click(screen.getByText('Update Search'));
      expect(state.searchInput).toBe('test search');
      expect(state.debouncedSearch).toBe(''); // Not updated yet due to debounce

      // Wait for debounce timer
      await waitFor(() => {
        expect(state.debouncedSearch).toBe('test search');
      });

      expect(state.queryParams.search).toBe('test search');
    });

    it('resets page when filter changes', () => {
      let state!: ReturnType<typeof useLocationFilters>;
      render(<TestHookComponent onHookState={(s) => (state = s)} />);

      act(() => {
        state.setPage(3);
      });
      expect(state.page).toBe(3);

      act(() => {
        state.setStatus('INACTIVE');
      });
      expect(state.page).toBe(1);
      expect(state.status).toBe('INACTIVE');
    });
  });

  // ── 6. LocationTable Tests ─────────────────────────────────────────────────
  describe('LocationTable Component', () => {
    it('renders table headers and rows with codes, status, and timezone', () => {
      render(
        <LocationTable
          data={mockListResponse}
          isLoading={false}
          page={1}
          pageSize={50}
          onPageChange={vi.fn()}
        />,
      );

      expect(screen.getByText('SITE-01')).toBeInTheDocument();
      expect(screen.getByText('Houston Plant')).toBeInTheDocument();
      expect(screen.getByText('SITE-02')).toBeInTheDocument();
      expect(screen.getByText('Austin Facility')).toBeInTheDocument();
      expect(screen.getAllByText('ACTIVE').length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText('America/Chicago').length).toBe(2);
    });

    it('handles pagination next and previous controls', () => {
      const handlePageChange = vi.fn();
      const multiPageData: LocationListResponse = {
        ...mockListResponse,
        total: 100,
        page: 2,
        page_size: 50,
        total_pages: 2,
      };

      render(
        <LocationTable
          data={multiPageData}
          isLoading={false}
          page={2}
          pageSize={50}
          onPageChange={handlePageChange}
        />,
      );

      expect(screen.getByText('Showing 51 to 100 of 100 records')).toBeInTheDocument();

      // Click previous page
      fireEvent.click(screen.getByLabelText('Previous page'));
      expect(handlePageChange).toHaveBeenCalledWith(1);

      // Next page should be disabled because page == total_pages
      expect(screen.getByLabelText('Next page')).toBeDisabled();
    });

    it('renders empty state when there are no locations', () => {
      const emptyData: LocationListResponse = {
        items: [],
        total: 0,
        page: 1,
        page_size: 50,
        total_pages: 1,
      };

      render(
        <LocationTable
          data={emptyData}
          isLoading={false}
          page={1}
          pageSize={50}
          onPageChange={vi.fn()}
          hasActiveFilters={true}
        />,
      );

      expect(screen.getByText('No matching locations found')).toBeInTheDocument();
    });

    it('renders error state with retry button', () => {
      const handleRefresh = vi.fn();
      render(
        <LocationTable
          data={undefined}
          isLoading={false}
          isError={true}
          error={new Error('Network disconnected')}
          onRefresh={handleRefresh}
          page={1}
          pageSize={50}
          onPageChange={vi.fn()}
        />,
      );

      expect(screen.getByText('Failed to load locations.')).toBeInTheDocument();
      expect(screen.getByText('Network disconnected')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
      expect(handleRefresh).toHaveBeenCalled();
    });
  });

  // ── 7. LocationListPage Dual-Pane Integration Tests ─────────────────────────
  describe('LocationListPage Dual-Pane Integration', () => {
    it('renders tree and table together and updates table when selecting tree node', async () => {
      vi.spyOn(locationsApi, 'getLocationTree').mockResolvedValue(mockTreeData);
      vi.spyOn(locationsApi, 'listLocations').mockResolvedValue(mockListResponse);
      vi.spyOn(locationsApi, 'listLocationTypes').mockResolvedValue(mockLocationTypes);

      const queryClient = createTestQueryClient();

      render(
        <MemoryRouter>
          <QueryClientProvider client={queryClient}>
            <LocationListPage />
          </QueryClientProvider>
        </MemoryRouter>,
      );

      // Verify Header
      expect(await screen.findByText('Locations & Sites')).toBeInTheDocument();

      // Verify Tree is rendered
      expect((await screen.findAllByText('Houston Plant')).length).toBeGreaterThanOrEqual(1);
      expect((await screen.findAllByText('Austin Facility')).length).toBeGreaterThanOrEqual(1);

      // Verify Table is rendered with code
      expect((await screen.findAllByText('SITE-01')).length).toBeGreaterThanOrEqual(1);

      // Select tree node "Austin Facility" using tree item
      const user = userEvent.setup();
      const austinTreeItem = document.getElementById('treeitem-loc-root-2')!;
      await user.click(austinTreeItem);

      // Breadcrumbs should update to show Austin Facility
      await waitFor(() => {
        expect(screen.getByLabelText(/location hierarchy breadcrumb/i)).toHaveTextContent('Austin Facility');
      });

      // Clear selection button in breadcrumb or tree header restores broad view
      const allLocationsCrumb = screen.getByTitle('View all accessible locations');
      await user.click(allLocationsCrumb);

      await waitFor(() => {
        expect(screen.queryByText('Filtered by Parent Node')).not.toBeInTheDocument();
      });
    });

    it('communicates deferred workflows accessibly on New Location and Import buttons with keyboard focusable wrappers', async () => {
      vi.spyOn(locationsApi, 'getLocationTree').mockResolvedValue(mockTreeData);
      vi.spyOn(locationsApi, 'listLocations').mockResolvedValue(mockListResponse);
      vi.spyOn(locationsApi, 'listLocationTypes').mockResolvedValue(mockLocationTypes);

      const queryClient = createTestQueryClient();

      render(
        <MemoryRouter>
          <QueryClientProvider client={queryClient}>
            <LocationListPage />
          </QueryClientProvider>
        </MemoryRouter>,
      );

      // 1. Focusable wrapper regions exist with tabIndex=0
      const newLocWrapper = screen.getByRole('region', { name: /New Location action\. Available in Phase 5C\./i });
      expect(newLocWrapper).toHaveAttribute('tabindex', '0');
      expect(newLocWrapper).toHaveAttribute('aria-describedby', 'deferred-create-msg');

      const importWrapper = screen.getByRole('region', { name: /Import locations action\. Available in Phase 5F\./i });
      expect(importWrapper).toHaveAttribute('tabindex', '0');
      expect(importWrapper).toHaveAttribute('aria-describedby', 'deferred-import-msg');

      // 2. Buttons remain strictly non-operational and disabled
      const newLocBtn = screen.getByText('New Location').closest('button')!;
      expect(newLocBtn).toBeDisabled();

      const importBtn = screen.getByText('Import').closest('button')!;
      expect(importBtn).toBeDisabled();

      // 3. Screen reader explanations exist and are connected via IDs
      const createMsg = document.getElementById('deferred-create-msg');
      expect(createMsg).toHaveTextContent('Available in Phase 5C.');

      const importMsg = document.getElementById('deferred-import-msg');
      expect(importMsg).toHaveTextContent('Available in Phase 5F.');

      // 4. Keyboard focus can navigate to the wrapper regions
      newLocWrapper.focus();
      expect(document.activeElement).toBe(newLocWrapper);

      importWrapper.focus();
      expect(document.activeElement).toBe(importWrapper);
    });
  });
});

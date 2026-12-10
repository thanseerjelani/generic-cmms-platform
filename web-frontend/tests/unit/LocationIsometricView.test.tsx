import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import {
  ANCHOR_Y,
  buildIsometricBreadcrumbPath,
  buildIsometricFloorLayout,
  computeFitViewBox,
  DEFAULT_ISOMETRIC_MACHINE_IMAGE,
  flattenIsometricLocationTree,
  getCellCentre,
  getMachineX,
  getMachineY,
  ISOMETRIC_CONFIG,
  isoToScreen,
  resolveIsometricAssetImage,
} from '@/features/locations/utils/isometric-layout.utils';
import { LocationIsometricPage } from '@/features/locations/pages/LocationIsometricPage';
import { LocationListPage } from '@/features/locations/pages/LocationListPage';
import { LocationDetailsHeader } from '@/features/locations/components/LocationDetailsHeader';
import { LocationTreeNode } from '@/features/locations/components/LocationTreeNode';
import { locationsApi } from '@/lib/api/locations.api';
import { assetsApi } from '@/lib/api/assets.api';
import { useAuthStore } from '@/store/auth.store';
import type {
  LocationDetail,
  LocationTreeNode as LocationTreeNodeType,
} from '@/features/locations/types/location.types';
import type { AssetListItem } from '@/features/assets/types/asset.types';

const SAMPLE_TREE: LocationTreeNodeType[] = [
  {
    id: 'loc-plant-1',
    location_code: 'LOC-000007',
    name: 'Aerospace',
    location_type_id: 'type-plant',
    type_code: 'PLANT',
    type_name: 'Plant',
    status: 'ACTIVE',
    sort_order: 1,
    has_children: true,
    children: [
      {
        id: 'loc-area-1',
        location_code: 'LOC-000008',
        name: 'Area 1',
        location_type_id: 'type-area',
        type_code: 'AREA',
        type_name: 'Area',
        status: 'ACTIVE',
        sort_order: 1,
        has_children: true,
        children: [
          {
            id: 'loc-room-1',
            location_code: 'LOC-000009',
            name: 'CNC Bay',
            location_type_id: 'type-room',
            type_code: 'ROOM',
            type_name: 'Room',
            status: 'ACTIVE',
            sort_order: 1,
            has_children: false,
            children: [],
          },
        ],
      },
      {
        id: 'loc-area-2',
        location_code: 'LOC-000040',
        name: 'Area 2',
        location_type_id: 'type-area',
        type_code: 'AREA',
        type_name: 'Area',
        status: 'ACTIVE',
        sort_order: 2,
        has_children: false,
        children: [],
      },
    ],
  },
];

const makeAsset = (overrides: Partial<AssetListItem>): AssetListItem => ({
  id: 'asset-1',
  organization_id: 'org-1',
  asset_code: 'AST-0001',
  name: 'CNC Lathe 01',
  category: { id: 'cat-1', name: 'CNC Machines' },
  asset_level: 'EQUIPMENT',
  status: 'ACTIVE',
  criticality_rating: 'HIGH',
  location: { id: 'loc-room-1', location_code: 'LOC-000009', name: 'CNC Bay' },
  parent: null,
  manufacturer: 'Mazak',
  model: 'SQT-10M',
  serial_number: 'SN-1001',
  is_archived: false,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  ...overrides,
});

const SAMPLE_ASSETS: AssetListItem[] = [
  makeAsset({ id: 'a1', asset_code: 'AST-0001', name: 'CNC Lathe 01', status: 'ACTIVE' }),
  makeAsset({
    id: 'a2',
    asset_code: 'AST-0002',
    name: 'Air Compressor 02',
    category: { id: 'cat-2', name: 'Utilities' },
    status: 'UNDER_MAINTENANCE',
    location: { id: 'loc-area-2', location_code: 'LOC-000040', name: 'Area 2' },
    manufacturer: 'Carrier',
    model: 'AquaEdge 19DV',
    serial_number: 'CAR-CH-2022',
  }),
  makeAsset({
    id: 'a3',
    asset_code: 'AST-0003',
    name: 'Coolant Pump 03',
    category: { id: 'cat-2', name: 'Utilities' },
    status: 'INACTIVE',
    location: { id: 'loc-area-2', location_code: 'LOC-000040', name: 'Area 2' },
  }),
  makeAsset({
    id: 'a4',
    asset_code: 'AST-0004',
    name: 'Old Control Panel',
    category: null,
    status: 'DECOMMISSIONED',
    location: { id: 'loc-room-1', location_code: 'LOC-000009', name: 'CNC Bay' },
  }),
];

describe('Isometric Location & Shopfloor View', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({
      user: {
        id: 'u1',
        email: 'admin@cmms.local',
        full_name: 'Admin User',
        status: 'ACTIVE',
      } as never,
      effectivePermissions: ['locations.read', 'assets.read'],
      isAuthenticated: true,
      isInitialized: true,
    });
  });

  it('projects isometric grid coordinates and machine anchor points accurately', () => {
    const p = isoToScreen(0, 0);
    expect(p).toEqual({ x: ISOMETRIC_CONFIG.originX, y: ISOMETRIC_CONFIG.originY });

    const sampleLayout = buildIsometricFloorLayout(
      SAMPLE_TREE,
      SAMPLE_ASSETS,
      'loc-plant-1',
    );
    const first = sampleLayout.machines[0];
    const center = getCellCentre(first.gridU, first.gridV);
    const mx = getMachineX(first.gridU, first.gridV);
    const my = getMachineY(first.gridU, first.gridV);

    expect(mx + ISOMETRIC_CONFIG.machineWidth / 2).toBe(center.x);
    expect(my + ANCHOR_Y).toBe(center.y);
    expect(resolveIsometricAssetImage(SAMPLE_ASSETS[0])).toBe(
      DEFAULT_ISOMETRIC_MACHINE_IMAGE,
    );

    const fit = computeFitViewBox(sampleLayout.machines);
    expect(fit.vb.w).toBeGreaterThan(0);
    expect(fit.vb.h).toBeGreaterThan(0);
    expect(fit.scale).toBe(ISOMETRIC_CONFIG.defaultZoom);
  });

  it('groups scoped machines cleanly by Sub-Location', () => {
    const byLoc = buildIsometricFloorLayout(
      SAMPLE_TREE,
      SAMPLE_ASSETS,
      'loc-plant-1',
    );
    expect(byLoc.totalMachines).toBe(4);
    expect(byLoc.lineLabels.map((l) => l.name)).toEqual(['AREA 1', 'AREA 2']);
    expect(byLoc.lineLabels.map((l) => l.assetCount)).toEqual([2, 2]);
    expect(byLoc.statusCounts).toEqual({
      ACTIVE: 1,
      UNDER_MAINTENANCE: 1,
      INACTIVE: 1,
      DECOMMISSIONED: 1,
    });
  });

  it('builds hierarchy options and breadcrumb paths across arbitrary depth', () => {
    const options = flattenIsometricLocationTree(SAMPLE_TREE);
    expect(options).toHaveLength(4);
    expect(options.map((o) => o.depth)).toEqual([0, 1, 2, 1]);

    const crumbs = buildIsometricBreadcrumbPath(SAMPLE_TREE, 'loc-room-1');
    expect(crumbs.map((c) => c.name)).toEqual([
      'All Root Locations',
      'Aerospace',
      'Area 1',
      'CNC Bay',
    ]);
  });

  it('renders status dot beside location name without lightning or isometric tree icon', () => {
    const inactiveNode: LocationTreeNodeType = {
      ...SAMPLE_TREE[0],
      id: 'loc-inactive',
      name: 'Inactive Plant',
      status: 'INACTIVE',
      children: [],
    };
    const archivedNode: LocationTreeNodeType = {
      ...SAMPLE_TREE[0],
      id: 'loc-archived',
      name: 'Archived Plant',
      status: 'ARCHIVED',
      children: [],
    };

    const { container } = render(
      <ul role="tree">
        <LocationTreeNode
          node={SAMPLE_TREE[0]}
          depth={0}
          isExpanded={false}
          isSelected={false}
          isFocused={true}
          onToggleExpand={vi.fn()}
          onSelect={vi.fn()}
          onKeyDown={vi.fn()}
          expandedIds={new Set()}
          selectedId={null}
          focusedId="loc-plant-1"
        />
        <LocationTreeNode
          node={inactiveNode}
          depth={0}
          isExpanded={false}
          isSelected={false}
          isFocused={false}
          onToggleExpand={vi.fn()}
          onSelect={vi.fn()}
          onKeyDown={vi.fn()}
          expandedIds={new Set()}
          selectedId={null}
          focusedId={null}
        />
        <LocationTreeNode
          node={archivedNode}
          depth={0}
          isExpanded={false}
          isSelected={false}
          isFocused={false}
          onToggleExpand={vi.fn()}
          onSelect={vi.fn()}
          onKeyDown={vi.fn()}
          expandedIds={new Set()}
          selectedId={null}
          focusedId={null}
        />
      </ul>,
    );

    expect(screen.getByTestId('tree-status-dot-loc-plant-1')).toHaveClass('bg-success');
    expect(screen.getByTestId('tree-status-dot-loc-inactive')).toHaveClass('bg-warning');
    expect(screen.getByTestId('tree-status-dot-loc-archived')).toHaveClass(
      'bg-muted-foreground',
    );
    expect(screen.queryByTestId('tree-view-isometric-loc-plant-1')).not.toBeInTheDocument();
    expect(container.querySelector('.lucide-zap')).toBeNull();
  });

  it('shows Isometric View button next to 3D Floor on LocationListPage and navigates to isometric route', async () => {
    vi.spyOn(locationsApi, 'getLocationTree').mockResolvedValue(SAMPLE_TREE);
    vi.spyOn(locationsApi, 'listLocationTypes').mockResolvedValue([]);
    vi.spyOn(assetsApi, 'listAssets').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 10,
      total_pages: 1,
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/locations']}>
          <Routes>
            <Route path="/locations" element={<LocationListPage />} />
            <Route
              path="/locations/isometric"
              element={<div data-testid="iso-route-landing">Isometric Route</div>}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const btn3d = screen.getByTestId('locations-3d-view-btn');
    const btnIso = screen.getByTestId('locations-isometric-btn');
    expect(btn3d).toBeInTheDocument();
    expect(btnIso).toHaveTextContent('Isometric View');

    // Clicking three-dots kebab opens View Details menu item and navigates to location details page
    fireEvent.click(await screen.findByTestId('location-tree-kebab-loc-plant-1'));
    const viewDetailsItem = screen.getByTestId('location-tree-view-details-loc-plant-1');
    expect(viewDetailsItem).toHaveTextContent('View Details');

    fireEvent.click(btnIso);
    expect(await screen.findByTestId('iso-route-landing')).toBeInTheDocument();
  });

  it('navigates to location details page when clicking View Details in tree kebab menu', async () => {
    vi.spyOn(locationsApi, 'getLocationTree').mockResolvedValue(SAMPLE_TREE);
    vi.spyOn(locationsApi, 'listLocationTypes').mockResolvedValue([]);
    vi.spyOn(assetsApi, 'listAssets').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 10,
      total_pages: 1,
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/locations']}>
          <Routes>
            <Route path="/locations" element={<LocationListPage />} />
            <Route
              path="/locations/:locationId"
              element={<div data-testid="location-details-from-kebab">Location Details</div>}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByTestId('location-tree-kebab-loc-plant-1'));
    fireEvent.click(screen.getByTestId('location-tree-view-details-loc-plant-1'));
    expect(await screen.findByTestId('location-details-from-kebab')).toBeInTheDocument();
  });

  it('shows Isometric View button next to 3D View on LocationDetailsHeader', () => {
    const location: LocationDetail = {
      id: 'loc-plant-1',
      location_code: 'LOC-000007',
      name: 'Aerospace',
      location_type_id: 'type-plant',
      type_code: 'PLANT',
      type_name: 'Plant',
      status: 'ACTIVE',
      sort_order: 1,
      version: 1,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
      breadcrumbs: [],
      teams: [],
      attachments: [],
    };

    render(
      <MemoryRouter initialEntries={['/locations/loc-plant-1']}>
        <Routes>
          <Route
            path="/locations/:locationId"
            element={
              <LocationDetailsHeader
                location={location}
                onOpenEdit={vi.fn()}
                onOpenMove={vi.fn()}
              />
            }
          />
          <Route
            path="/locations/:locationId/isometric"
            element={<div data-testid="iso-detail-route">Detail Isometric</div>}
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId('header-view-3d-btn')).toBeInTheDocument();
    const headerIsoBtn = screen.getByTestId('header-isometric-view-btn');
    expect(headerIsoBtn).toHaveTextContent('Isometric View');

    fireEvent.click(headerIsoBtn);
    expect(screen.getByTestId('iso-detail-route')).toBeInTheDocument();
  });

  it('renders LocationIsometricPage, filters by KPI tile, switches grouping, zooms, and opens machine inspect modal', async () => {
    vi.spyOn(locationsApi, 'getLocationTree').mockResolvedValue(SAMPLE_TREE);
    vi.spyOn(assetsApi, 'listAssets').mockResolvedValue({
      items: SAMPLE_ASSETS,
      total: 4,
      page: 1,
      page_size: 200,
      total_pages: 1,
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/locations/loc-plant-1/isometric']}>
          <Routes>
            <Route
              path="/locations"
              element={<div data-testid="locations-explorer-landing">Locations</div>}
            />
            <Route
              path="/locations/:locationId"
              element={<div data-testid="location-details-landing">Details</div>}
            />
            <Route path="/locations/isometric" element={<LocationIsometricPage />} />
            <Route
              path="/locations/:locationId/isometric"
              element={<LocationIsometricPage />}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('iso-svg-canvas')).toBeInTheDocument();
    });

    expect(screen.getByTestId('iso-breadcrumbs')).toBeInTheDocument();
    // Renders the Location Zones selector overlay just like 3D View
    expect(screen.getByTestId('floor-3d-zone-legend')).toBeInTheDocument();
    expect(screen.getByTestId('zone-filter-all')).toHaveTextContent('4');
    expect(screen.getByTestId('zone-filter-loc-area-1')).toHaveTextContent('Area 1');
    expect(screen.getByTestId('zone-filter-loc-area-2')).toHaveTextContent('Area 2');

    // Selecting Area 1 in Location Zones zooms in, highlights its machines, and dims other lanes
    fireEvent.click(screen.getByTestId('zone-filter-loc-area-1'));
    expect(screen.getByTestId('iso-zoom-percent')).toHaveTextContent('105%');
    expect(screen.getByTestId('iso-machine-highlight-a1')).toBeInTheDocument();
    expect(screen.getByTestId('iso-machine-a2')).toHaveStyle({ opacity: '0.18' });

    // Clicking All Visible Zones resets overview zoom back to 85%
    fireEvent.click(screen.getByTestId('zone-filter-all'));
    expect(screen.getByTestId('iso-zoom-percent')).toHaveTextContent('85%');

    // Always arranges by Location (Area 1 and Area 2) without category/location toggle or cluttered floating labels
    expect(screen.queryByTestId('iso-group-location')).not.toBeInTheDocument();
    expect(screen.queryByTestId('iso-group-category')).not.toBeInTheDocument();
    expect(screen.getByTestId('iso-lane-label-loc-area-1')).toBeInTheDocument();
    expect(screen.getByTestId('iso-lane-label-loc-area-2')).toBeInTheDocument();
    expect(screen.queryByText('CNC Lathe 01')).not.toBeInTheDocument();
    expect(screen.queryByTestId('iso-kpi-tiles')).not.toBeInTheDocument();
    expect(screen.getByTestId('status-filter-ALL')).toHaveTextContent('4');
    expect(screen.getByTestId('status-filter-ACTIVE')).toHaveTextContent('1');
    expect(screen.getByTestId('status-filter-UNDER_MAINTENANCE')).toHaveTextContent('1');

    // Toggle Labels button displays machine names on demand
    fireEvent.click(screen.getByTestId('iso-toggle-labels-btn'));
    expect(screen.getByText('CNC Lathe 01')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('iso-toggle-labels-btn'));

    // Filter by UNDER_MAINTENANCE header pill -> only Air Compressor 02 visible & no auto-popped label
    fireEvent.click(screen.getByTestId('status-filter-UNDER_MAINTENANCE'));
    expect(screen.getByTestId('iso-machine-a2')).toBeInTheDocument();
    expect(screen.queryByTestId('iso-machine-a1')).not.toBeInTheDocument();
    expect(screen.queryByText('Air Compressor 02')).not.toBeInTheDocument();

    // Zoom in updates HUD zoom %
    expect(screen.getByTestId('iso-zoom-percent')).toHaveTextContent('85%');
    fireEvent.click(screen.getByTestId('iso-zoom-in-btn'));
    expect(screen.getByTestId('iso-zoom-percent')).toHaveTextContent('106%');

    // Click machine to open Quick Inspect Modal
    fireEvent.click(screen.getByTestId('iso-machine-a2'));
    const modal = screen.getByTestId('iso-asset-inspect-modal');
    expect(modal).toBeInTheDocument();
    expect(within(modal).getByText('Air Compressor 02')).toBeInTheDocument();
    expect(within(modal).getByText('Carrier')).toBeInTheDocument();

    // Clicking Back from a specific location view returns to /locations (never location details)
    fireEvent.click(within(modal).getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByTestId('iso-back-btn'));
    expect(screen.getByTestId('locations-explorer-landing')).toBeInTheDocument();
    expect(screen.queryByTestId('location-details-landing')).not.toBeInTheDocument();
  });

  it('highlights direct root assets cleanly when selecting root or (Direct) in Location Zones', async () => {
    const rootDirectAsset = makeAsset({
      id: 'a-root',
      asset_code: 'AST-ROOT',
      name: 'Root Plant Generator',
      location: { id: 'loc-plant-1', location_code: 'LOC-000007', name: 'Aerospace' },
    });

    vi.spyOn(locationsApi, 'getLocationTree').mockResolvedValue(SAMPLE_TREE);
    vi.spyOn(assetsApi, 'listAssets').mockResolvedValue({
      items: [rootDirectAsset, ...SAMPLE_ASSETS],
      total: 5,
      page: 1,
      page_size: 200,
      total_pages: 1,
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/locations/isometric']}>
          <Routes>
            <Route path="/locations/isometric" element={<LocationIsometricPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('iso-svg-canvas')).toBeInTheDocument();
    });

    // Root view orders machines inside Aerospace contiguously by sub-location (Area 1, Area 2, Root Direct)
    const rootOrder = buildIsometricFloorLayout(
      SAMPLE_TREE,
      [rootDirectAsset, ...SAMPLE_ASSETS],
      null,
    );
    expect(rootOrder.machines.map((m) => m.id)).toEqual([
      'a1',
      'a4',
      'a2',
      'a3',
      'a-root',
    ]);
    expect(rootOrder.machines.map((m) => m.gridV)).toEqual([0, 1, 2, 3, 4]);

    // Click root plant Aerospace -> expands sub-locations including Aerospace (Direct) & highlights all 5
    fireEvent.click(screen.getByTestId('zone-filter-loc-plant-1'));
    expect(screen.getByTestId('iso-machine-highlight-a-root')).toBeInTheDocument();
    expect(screen.getByTestId('iso-machine-highlight-a1')).toBeInTheDocument();

    // Click Aerospace (Direct) -> highlights ONLY the root-level machine and dims sub-location machines
    fireEvent.click(screen.getByTestId('zone-filter-loc-plant-1__direct'));
    expect(screen.getByTestId('iso-machine-highlight-a-root')).toBeInTheDocument();
    expect(screen.queryByTestId('iso-machine-highlight-a1')).not.toBeInTheDocument();
    expect(screen.getByTestId('iso-machine-a1')).toHaveStyle({ opacity: '0.18' });
  });
});

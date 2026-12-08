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
} from '@/features/location-isometric/utils/isometric-layout.utils';
import { LocationIsometricPage } from '@/features/location-isometric/pages/LocationIsometricPage';
import { LocationTreeNode } from '@/features/locations/components/LocationTreeNode';
import { locationsApi } from '@/lib/api/locations.api';
import { assetsApi } from '@/lib/api/assets.api';
import { useAuthStore } from '@/store/auth.store';
import type { LocationTreeNode as LocationTreeNodeType } from '@/features/locations/types/location.types';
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
      'category',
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

  it('groups scoped machines cleanly by Category and by Sub-Location', () => {
    const byCat = buildIsometricFloorLayout(
      SAMPLE_TREE,
      SAMPLE_ASSETS,
      'loc-plant-1',
      'category',
    );
    expect(byCat.totalMachines).toBe(4);
    expect(byCat.lineLabels.map((l) => l.name)).toEqual([
      'CNC MACHINES',
      'UTILITIES',
      'UNCATEGORIZED',
    ]);
    expect(byCat.statusCounts).toEqual({
      ACTIVE: 1,
      UNDER_MAINTENANCE: 1,
      INACTIVE: 1,
      DECOMMISSIONED: 1,
    });

    const byLoc = buildIsometricFloorLayout(
      SAMPLE_TREE,
      SAMPLE_ASSETS,
      'loc-plant-1',
      'location',
    );
    expect(byLoc.lineLabels.map((l) => l.name)).toEqual(['AREA 1', 'AREA 2']);
    expect(byLoc.lineLabels.map((l) => l.assetCount)).toEqual([2, 2]);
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

  it('triggers onViewIsometric on LocationTreeNode without triggering node selection', () => {
    const onSelect = vi.fn();
    const onViewIsometric = vi.fn();

    render(
      <ul role="tree">
        <LocationTreeNode
          node={SAMPLE_TREE[0]}
          depth={0}
          isExpanded={false}
          isSelected={false}
          isFocused={true}
          onToggleExpand={vi.fn()}
          onSelect={onSelect}
          onViewIsometric={onViewIsometric}
          onKeyDown={vi.fn()}
          expandedIds={new Set()}
          selectedId={null}
          focusedId="loc-plant-1"
        />
      </ul>,
    );

    fireEvent.click(screen.getByTestId('tree-view-isometric-loc-plant-1'));
    expect(onViewIsometric).toHaveBeenCalledWith('loc-plant-1');
    expect(onSelect).not.toHaveBeenCalled();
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
    expect(screen.getByTestId('iso-lane-label-CNC MACHINES')).toBeInTheDocument();
    expect(screen.getByTestId('iso-lane-label-UTILITIES')).toBeInTheDocument();
    expect(screen.getByTestId('iso-kpi-ALL')).toHaveTextContent('4');
    expect(screen.getByTestId('iso-kpi-OFFLINE')).toHaveTextContent('2');

    // Switch grouping to Location -> shows Area 1 and Area 2 lanes
    fireEvent.click(screen.getByTestId('iso-group-location'));
    expect(screen.getByTestId('iso-lane-label-loc-area-1')).toBeInTheDocument();
    expect(screen.getByTestId('iso-lane-label-loc-area-2')).toBeInTheDocument();

    // Filter by UNDER_MAINTENANCE KPI tile -> only Air Compressor 02 visible
    fireEvent.click(screen.getByTestId('iso-kpi-UNDER_MAINTENANCE'));
    expect(screen.getByTestId('iso-machine-a2')).toBeInTheDocument();
    expect(screen.queryByTestId('iso-machine-a1')).not.toBeInTheDocument();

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
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import {
  buildGenericFloorLayout,
  buildLocationBreadcrumbPath,
  flattenLocationTree,
  resolveAssetModelKind,
} from '@/features/locations/utils/floor-layout.utils';
import { getZoneFocusPose } from '@/features/locations/utils/floor-camera.utils';
import { LocationTreeNode } from '@/features/locations/components/LocationTreeNode';
import { LocationFloor3DPage } from '@/features/locations/pages/LocationFloor3DPage';
import { locationsApi } from '@/lib/api/locations.api';
import { assetsApi } from '@/lib/api/assets.api';
import { useAuthStore } from '@/store/auth.store';
import type { LocationTreeNode as LocationTreeNodeType } from '@/features/locations/types/location.types';
import type { AssetListItem } from '@/features/assets/types/asset.types';

vi.mock('@/features/locations/components/Floor3DCanvas', () => ({
  Floor3DCanvas: ({
    zones,
    assets,
    statusFilter,
    activeZoneId,
    onSelectAsset,
  }: {
    zones: Array<{ locationId: string; name: string }>;
    assets: Array<{ id: string; name: string; status: string }>;
    statusFilter: string;
    activeZoneId: string | null;
    onSelectAsset: (id: string) => void;
  }) => {
    const visibleAssets = assets.filter(
      (a) => statusFilter === 'ALL' || a.status === statusFilter,
    );
    return (
      <div data-testid="mock-floor-3d-canvas">
        <div data-testid="canvas-zones-count">{zones.length}</div>
        <div data-testid="canvas-assets-count">{visibleAssets.length}</div>
        <div data-testid="canvas-active-zone">{activeZoneId ?? 'all'}</div>
        {visibleAssets.map((a) => (
          <button
            key={a.id}
            type="button"
            data-testid={`mock-3d-asset-${a.id}`}
            onClick={() => onSelectAsset(a.id)}
          >
            {a.name}
          </button>
        ))}
      </div>
    );
  },
}));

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
        name: 'Area',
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
    category: { id: 'cat-2', name: 'Compressors & Pneumatics' },
    status: 'UNDER_MAINTENANCE',
    location: { id: 'loc-area-2', location_code: 'LOC-000040', name: 'Area 2' },
  }),
  makeAsset({
    id: 'a3',
    asset_code: 'AST-0003',
    name: 'Coolant Pump 03',
    category: { id: 'cat-3', name: 'Pumps & Motors' },
    status: 'INACTIVE',
    location: { id: 'loc-area-2', location_code: 'LOC-000040', name: 'Area 2' },
  }),
  makeAsset({
    id: 'a4',
    asset_code: 'AST-0004',
    name: 'Old Control Panel',
    asset_level: 'COMPONENT',
    category: { id: 'cat-4', name: 'Electrical Panels' },
    status: 'DECOMMISSIONED',
    location: { id: 'loc-room-1', location_code: 'LOC-000009', name: 'CNC Bay' },
  }),
];

describe('3D Location Floor Layout & Page', () => {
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

  it('builds dynamic zones with nested subZones from focused parent location and rolls up nested assets', () => {
    const layout = buildGenericFloorLayout(SAMPLE_TREE, SAMPLE_ASSETS, 'loc-plant-1');
    expect(layout.zones).toHaveLength(2);
    expect(layout.zones.map((z) => z.name)).toEqual(['Area', 'Area 2']);
    expect(layout.zones[0].assetCount).toBe(2); // rolled up from CNC Bay inside Area
    expect(layout.zones[0].hasChildren).toBe(true);
    expect(layout.zones[0].subZones).toHaveLength(1);
    expect(layout.zones[0].subZones[0].name).toBe('CNC Bay');
    expect(layout.zones[0].subZones[0].assetCount).toBe(2);
    expect(layout.zones[1].assetCount).toBe(2);
    expect(layout.zones[1].subZones).toHaveLength(0);
    expect(layout.statusCounts).toEqual({
      ACTIVE: 1,
      UNDER_MAINTENANCE: 1,
      INACTIVE: 1,
      DECOMMISSIONED: 1,
    });
  });

  it('builds location breadcrumb trails across arbitrary hierarchy depth', () => {
    const crumbs = buildLocationBreadcrumbPath(SAMPLE_TREE, 'loc-room-1');
    expect(crumbs.map((c) => c.name)).toEqual([
      'All Root Locations',
      'Aerospace',
      'Area',
      'CNC Bay',
    ]);
    expect(crumbs.map((c) => c.id)).toEqual([null, 'loc-plant-1', 'loc-area-1', 'loc-room-1']);
  });

  it('classifies asset procedural 3D model kinds and computes zone camera focus pose', () => {
    expect(resolveAssetModelKind(SAMPLE_ASSETS[0])).toBe('enclosure');
    expect(resolveAssetModelKind(SAMPLE_ASSETS[1])).toBe('vessel');
    expect(resolveAssetModelKind(SAMPLE_ASSETS[2])).toBe('rotary');
    expect(resolveAssetModelKind(SAMPLE_ASSETS[3])).toBe('cabinet');

    const layout = buildGenericFloorLayout(SAMPLE_TREE, SAMPLE_ASSETS, 'loc-plant-1');
    const pose = getZoneFocusPose(layout.zones[1], 1.77);
    expect(pose.target.x).toBe(layout.zones[1].position.x);
    expect(pose.target.z).toBe(layout.zones[1].position.z);
    expect(pose.distance).toBeGreaterThan(10);
  });

  it('flattens recursive locations preserving depth for selector', () => {
    const options = flattenLocationTree(SAMPLE_TREE);
    expect(options).toHaveLength(4);
    expect(options.map((o) => o.depth)).toEqual([0, 1, 2, 1]);
  });

  it('renders Eye quick-action on LocationTreeNode and triggers onView3D without selecting node', () => {
    const onSelect = vi.fn();
    const onView3D = vi.fn();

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
          onView3D={onView3D}
          onKeyDown={vi.fn()}
          expandedIds={new Set()}
          selectedId={null}
          focusedId="loc-plant-1"
        />
      </ul>,
    );

    const eyeBtn = screen.getByTestId('tree-view-3d-loc-plant-1');
    fireEvent.click(eyeBtn);

    expect(onView3D).toHaveBeenCalledWith('loc-plant-1');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('loads tree + assets, zooms to clicked zone while keeping all zones rendered, and opens inspect modal', async () => {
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
        <MemoryRouter initialEntries={['/locations/loc-plant-1/3d']}>
          <Routes>
            <Route
              path="/locations"
              element={<div data-testid="locations-explorer-landing">Locations</div>}
            />
            <Route
              path="/locations/:locationId"
              element={<div data-testid="location-details-landing">Details</div>}
            />
            <Route path="/locations/3d" element={<LocationFloor3DPage />} />
            <Route path="/locations/:locationId/3d" element={<LocationFloor3DPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('mock-floor-3d-canvas')).toBeInTheDocument();
    });

    expect(screen.getByTestId('canvas-zones-count')).toHaveTextContent('2');
    expect(screen.getByTestId('canvas-assets-count')).toHaveTextContent('4');
    expect(screen.getByTestId('floor-3d-breadcrumbs')).toBeInTheDocument();

    // Nested sub-zone (CNC Bay inside Area) is clickable to zoom directly onto that sub-zone
    fireEvent.click(screen.getByTestId('zone-filter-loc-room-1'));
    expect(screen.getByTestId('canvas-active-zone')).toHaveTextContent('loc-room-1');
    expect(screen.getByTestId('status-filter-ALL')).toHaveTextContent('2');

    // Click Area 2 zone -> zooms camera to Area 2 (activeZoneId updates, both zones stay rendered, header pills scope to 2)
    fireEvent.click(screen.getByTestId('zone-filter-loc-area-2'));
    expect(screen.getByTestId('canvas-active-zone')).toHaveTextContent('loc-area-2');
    expect(screen.getByTestId('canvas-zones-count')).toHaveTextContent('2');
    expect(screen.getByTestId('status-filter-ALL')).toHaveTextContent('2');

    // Click All Visible Zones to return to full overview
    fireEvent.click(screen.getByTestId('zone-filter-all'));
    expect(screen.getByTestId('canvas-active-zone')).toHaveTextContent('all');
    expect(screen.getByTestId('status-filter-ALL')).toHaveTextContent('4');

    // Step inside Area -> drills down to show CNC Bay as main zone
    fireEvent.click(screen.getByTestId('zone-drill-loc-area-1'));
    await waitFor(() => {
      expect(screen.getByTestId('canvas-zones-count')).toHaveTextContent('1');
    });
    expect(screen.getByTestId('breadcrumb-loc-loc-area-1')).toBeInTheDocument();

    // Step back up to Aerospace via breadcrumb
    fireEvent.click(screen.getByTestId('breadcrumb-loc-loc-plant-1'));
    await waitFor(() => {
      expect(screen.getByTestId('canvas-zones-count')).toHaveTextContent('2');
    });

    // Filter to UNDER_MAINTENANCE
    fireEvent.click(screen.getByTestId('status-filter-UNDER_MAINTENANCE'));
    expect(screen.getByTestId('canvas-assets-count')).toHaveTextContent('1');

    // Click the visible asset to open Quick Inspect modal
    fireEvent.click(screen.getByTestId('mock-3d-asset-a2'));
    const modal = screen.getByTestId('asset-quick-inspect-modal');
    expect(modal).toBeInTheDocument();
    expect(within(modal).getByText('Air Compressor 02')).toBeInTheDocument();

    // Clicking Back from a specific location 3D view returns to /locations (never location details)
    fireEvent.click(screen.getByTestId('floor-3d-back-btn'));
    expect(screen.getByTestId('locations-explorer-landing')).toBeInTheDocument();
    expect(screen.queryByTestId('location-details-landing')).not.toBeInTheDocument();
  });
});

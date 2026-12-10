/**
 * Generic procedural 3D layout engine mapping CMMS recursive Location trees
 * and Asset records into dynamic 3D zones and machine placements.
 */

import type { AssetListItem, AssetStatus } from '@/features/assets/types/asset.types';
import type { LocationTreeNode } from '@/features/locations/types/location.types';
import type {
  AssetModelKind,
  AssetNode3D,
  FlattenedLocationOption,
  FloorLayoutResult,
  FloorSubZone3D,
  FloorZone3D,
  LocationBreadcrumbItem,
} from '@/features/locations/types/location-3d.types';

const COL_SPACING = 4.6;
const ROW_SPACING = 4.6;
const BAY_PADDING = 1.9;
const SUB_COL_SPACING = 4.3;
const SUB_ROW_SPACING = 4.3;
const SUB_BAY_PADDING = 1.45;
const SUB_ZONE_GAP_X = 1.8;
const SUB_ZONE_GAP_Z = 2.0;
const SUB_MAX_ROW_WIDTH = 34;
const OUTER_SUB_PAD_X = 2.0;
const OUTER_SUB_PAD_Z = 2.2;
const ZONE_GAP_X = 3.4;
const ZONE_GAP_Z = 4.4;
const MAX_ROW_WIDTH = 64;
const MAX_ZONE_COLS = 4;
const MIN_HALL_WIDTH = 44;
const MIN_HALL_DEPTH = 36;
const HALL_MARGIN = 12;

export const ASSET_STATUS_3D_CONFIG: Record<
  AssetStatus,
  { color: string; emissive: string; label: string }
> = {
  ACTIVE: { color: '#22c55e', emissive: '#16a34a', label: 'Active' },
  UNDER_MAINTENANCE: { color: '#f59e0b', emissive: '#d97706', label: 'Under Maintenance' },
  INACTIVE: { color: '#64748b', emissive: '#475569', label: 'Inactive' },
  DECOMMISSIONED: { color: '#ef4444', emissive: '#dc2626', label: 'Decommissioned' },
};

const ZONE_PALETTE = [
  '#2563eb',
  '#0d9488',
  '#7c3aed',
  '#0284c7',
  '#059669',
  '#d97706',
  '#dc2626',
  '#4f46e5',
];

function zoneColorAt(index: number): string {
  return ZONE_PALETTE[index % ZONE_PALETTE.length];
}

export function resolveAssetModelKind(asset: {
  category?: { name: string } | null;
  name: string;
  asset_level: string;
}): AssetModelKind {
  const haystack = `${asset.category?.name ?? ''} ${asset.name} ${asset.asset_level}`.toLowerCase();

  if (
    /pump|motor|turbine|fan|blower|conveyor|spindle|drive|gearbox/.test(haystack)
  ) {
    return 'rotary';
  }
  if (
    /compressor|boiler|tank|vessel|hydraulic|chiller|hvac|pipe|press|pneumatic/.test(haystack)
  ) {
    return 'vessel';
  }
  if (
    /panel|electrical|switch|cabinet|plc|sensor|meter|instrument|component/.test(haystack) ||
    asset.asset_level === 'COMPONENT'
  ) {
    return 'cabinet';
  }
  return 'enclosure';
}

export function flattenLocationTree(
  nodes: LocationTreeNode[] | undefined,
): FlattenedLocationOption[] {
  if (!nodes || nodes.length === 0) return [];
  const options: FlattenedLocationOption[] = [];

  function walk(list: LocationTreeNode[], depth: number, trail: string[]) {
    for (const node of list) {
      const nextTrail = [...trail, node.name];
      options.push({
        id: node.id,
        locationCode: node.location_code,
        name: node.name,
        typeCode: node.type_code,
        typeName: node.type_name,
        status: node.status,
        depth,
        pathLabel: nextTrail.join(' / '),
        hasChildren: Boolean(node.children && node.children.length > 0),
      });
      if (node.children && node.children.length > 0) {
        walk(node.children, depth + 1, nextTrail);
      }
    }
  }

  walk(nodes, 0, []);
  return options;
}

export function findLocationNodeById(
  nodes: LocationTreeNode[] | undefined,
  locationId: string | null | undefined,
): LocationTreeNode | null {
  if (!nodes || !locationId) return null;
  for (const node of nodes) {
    if (node.id === locationId) return node;
    const found = findLocationNodeById(node.children, locationId);
    if (found) return found;
  }
  return null;
}

/**
 * Trace the ancestor chain from root down to `locationId` for interactive breadcrumbs.
 */
export function buildLocationBreadcrumbPath(
  nodes: LocationTreeNode[] | undefined,
  locationId: string | null | undefined,
): LocationBreadcrumbItem[] {
  const rootItem: LocationBreadcrumbItem = {
    id: null,
    name: 'All Root Locations',
    typeCode: null,
  };
  if (!nodes || !locationId) return [rootItem];

  function findTrail(
    list: LocationTreeNode[],
    acc: LocationBreadcrumbItem[],
  ): LocationBreadcrumbItem[] | null {
    for (const node of list) {
      const next = [
        ...acc,
        { id: node.id, name: node.name, typeCode: node.type_code || node.type_name },
      ];
      if (node.id === locationId) return next;
      if (node.children && node.children.length > 0) {
        const found = findTrail(node.children, next);
        if (found) return found;
      }
    }
    return null;
  }

  return findTrail(nodes, [rootItem]) ?? [rootItem];
}

/**
 * Build a lookup from each location ID to the Set of itself + all descendant location IDs.
 */
function buildDescendantSetMap(nodes: LocationTreeNode[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();

  function collect(node: LocationTreeNode): Set<string> {
    const ids = new Set<string>([node.id]);
    for (const child of node.children || []) {
      const childIds = collect(child);
      for (const cid of childIds) {
        ids.add(cid);
      }
    }
    map.set(node.id, ids);
    return ids;
  }

  for (const root of nodes) {
    collect(root);
  }
  return map;
}

interface ZoneBucket {
  locationId: string;
  locationCode: string;
  name: string;
  typeCode: string;
  typeName: string;
  status: LocationTreeNode['status'];
  assets: AssetListItem[];
  hasChildren: boolean;
  children?: LocationTreeNode[];
  isDirectFallback?: boolean;
}

interface SubBucketLayout {
  bucket: ZoneBucket;
  color: string;
  cols: number;
  rows: number;
  width: number;
  depth: number;
  relX: number;
  relZ: number;
}

interface MeasuredZoneLayout {
  bucket: ZoneBucket;
  color: string;
  cols: number;
  rows: number;
  width: number;
  depth: number;
  subLayouts: SubBucketLayout[];
}

function measureGrid(
  count: number,
  colSpacing: number,
  rowSpacing: number,
  padding: number,
  minSize: number,
) {
  const cols =
    count === 0 ? 1 : Math.min(MAX_ZONE_COLS, Math.max(1, Math.ceil(Math.sqrt(count))));
  const rows = count === 0 ? 1 : Math.max(1, Math.ceil(count / cols));
  const width = Math.max(minSize, cols * colSpacing + padding * 2);
  const depth = Math.max(minSize, rows * rowSpacing + padding * 2);
  return { cols, rows, width, depth };
}

function packIntoRows<T extends { width: number; depth: number }>(
  items: T[],
  gapX: number,
  gapZ: number,
  maxRowWidth: number,
): {
  placed: Array<{ item: T; centerX: number; centerZ: number }>;
  totalWidth: number;
  totalDepth: number;
} {
  const rows: Array<{ items: T[]; width: number; depth: number }> = [];
  let currentItems: T[] = [];
  let currentWidth = 0;
  let currentDepth = 0;

  for (const item of items) {
    const gap = currentItems.length > 0 ? gapX : 0;
    if (currentItems.length > 0 && currentWidth + gap + item.width > maxRowWidth) {
      rows.push({ items: currentItems, width: currentWidth, depth: currentDepth });
      currentItems = [item];
      currentWidth = item.width;
      currentDepth = item.depth;
    } else {
      currentItems.push(item);
      currentWidth += gap + item.width;
      currentDepth = Math.max(currentDepth, item.depth);
    }
  }
  if (currentItems.length > 0) {
    rows.push({ items: currentItems, width: currentWidth, depth: currentDepth });
  }

  const totalDepth =
    rows.reduce((sum, r) => sum + r.depth, 0) + Math.max(0, rows.length - 1) * gapZ;
  const totalWidth = rows.reduce((max, r) => Math.max(max, r.width), 0);

  const placed: Array<{ item: T; centerX: number; centerZ: number }> = [];
  let cursorZ = -totalDepth / 2;

  for (const row of rows) {
    const rowCenterZ = cursorZ + row.depth / 2;
    let cursorX = -row.width / 2;
    for (const item of row.items) {
      placed.push({
        item,
        centerX: cursorX + item.width / 2,
        centerZ: rowCenterZ,
      });
      cursorX += item.width + gapX;
    }
    cursorZ += row.depth + gapZ;
  }

  return { placed, totalWidth, totalDepth };
}

function createAssetNode3D(
  asset: AssetListItem,
  fallbackName: string,
  fallbackCode: string,
  zoneLocationId: string,
  subZoneLocationId: string | null,
  zoneColor: string,
  x: number,
  z: number,
): AssetNode3D {
  return {
    id: asset.id,
    assetCode: asset.asset_code,
    name: asset.name,
    status: asset.status,
    assetLevel: asset.asset_level,
    criticalityRating: asset.criticality_rating,
    categoryName: asset.category?.name ?? null,
    manufacturer: asset.manufacturer,
    model: asset.model,
    serialNumber: asset.serial_number,
    locationId: asset.location?.id ?? null,
    locationName: asset.location?.name ?? fallbackName,
    locationCode: asset.location?.location_code ?? fallbackCode,
    zoneLocationId,
    subZoneLocationId,
    zoneColor,
    modelKind: resolveAssetModelKind(asset),
    position: { x, y: 0, z },
    rawAsset: asset,
  };
}

function placeAssetsInGrid(
  assets: AssetListItem[],
  centerX: number,
  centerZ: number,
  cols: number,
  rows: number,
  colSpacing: number,
  rowSpacing: number,
  fallbackName: string,
  fallbackCode: string,
  zoneLocationId: string,
  subZoneLocationId: string | null,
  zoneColor: string,
  out: AssetNode3D[],
) {
  const gridWidth = (cols - 1) * colSpacing;
  const gridDepth = (rows - 1) * rowSpacing;

  assets.forEach((asset, assetIdx) => {
    const col = assetIdx % cols;
    const rowIdx = Math.floor(assetIdx / cols);
    const ax = centerX - gridWidth / 2 + col * colSpacing;
    const az = centerZ - gridDepth / 2 + rowIdx * rowSpacing;
    out.push(
      createAssetNode3D(
        asset,
        fallbackName,
        fallbackCode,
        zoneLocationId,
        subZoneLocationId,
        zoneColor,
        ax,
        az,
      ),
    );
  });
}

export function buildGenericFloorLayout(
  treeData: LocationTreeNode[] | undefined,
  assets: AssetListItem[],
  focusLocationId: string | null,
): FloorLayoutResult {
  const roots = treeData ?? [];
  const descendantMap = buildDescendantSetMap(roots);
  const focusNode = findLocationNodeById(roots, focusLocationId);

  // Determine which assets belong to the focused subtree (or all loaded assets if root view)
  const scopedLocationIds = focusNode ? descendantMap.get(focusNode.id) : null;
  const scopedAssets = scopedLocationIds
    ? assets.filter((a) => a.location?.id && scopedLocationIds.has(a.location.id))
    : assets;

  // Compute status counts across all assets in the focused location scope
  const statusCounts: Record<AssetStatus, number> = {
    ACTIVE: 0,
    UNDER_MAINTENANCE: 0,
    INACTIVE: 0,
    DECOMMISSIONED: 0,
  };
  for (const asset of scopedAssets) {
    if (asset.status in statusCounts) {
      statusCounts[asset.status] += 1;
    }
  }

  // Build 3D zones for the selected Location's child groups (or root locations)
  const buckets: ZoneBucket[] = [];

  const nodeToBucket = (node: LocationTreeNode, pool: AssetListItem[]): ZoneBucket => {
    const subtree = descendantMap.get(node.id) ?? new Set([node.id]);
    const zoneAssets = pool.filter((a) => a.location?.id && subtree.has(a.location.id));
    return {
      locationId: node.id,
      locationCode: node.location_code,
      name: node.name,
      typeCode: node.type_code,
      typeName: node.type_name,
      status: node.status,
      assets: zoneAssets,
      hasChildren: Boolean(node.children && node.children.length > 0),
      children: node.children,
    };
  };

  if (focusNode) {
    if (focusNode.children && focusNode.children.length > 0) {
      for (const child of focusNode.children) {
        buckets.push(nodeToBucket(child, scopedAssets));
      }

      // Assets placed directly on the parent location itself (not inside a child)
      const directAssets = scopedAssets.filter((a) => a.location?.id === focusNode.id);
      if (directAssets.length > 0) {
        buckets.push({
          locationId: focusNode.id,
          locationCode: focusNode.location_code,
          name: `${focusNode.name} (Direct)`,
          typeCode: focusNode.type_code,
          typeName: focusNode.type_name,
          status: focusNode.status,
          assets: directAssets,
          hasChildren: false,
          isDirectFallback: true,
        });
      }
    } else {
      // Leaf location (e.g. Room / Zone) — render this single location as the floor zone
      buckets.push({
        locationId: focusNode.id,
        locationCode: focusNode.location_code,
        name: focusNode.name,
        typeCode: focusNode.type_code,
        typeName: focusNode.type_name,
        status: focusNode.status,
        assets: scopedAssets,
        hasChildren: false,
      });
    }
  } else {
    // Root view: one zone per top-level Location (Plant / Site)
    for (const root of roots) {
      buckets.push(nodeToBucket(root, scopedAssets));
    }

    const unassigned = scopedAssets.filter((a) => !a.location?.id);
    if (unassigned.length > 0) {
      buckets.push({
        locationId: '__unassigned__',
        locationCode: 'UNASSIGNED',
        name: 'Unassigned Location',
        typeCode: 'UNASSIGNED',
        typeName: 'Unassigned',
        status: 'ACTIVE',
        assets: unassigned,
        hasChildren: false,
      });
    }
  }

  // Measure each bucket — recursively packing sub-zones when the node has child locations
  const measured: MeasuredZoneLayout[] = buckets.map((bucket, idx) => {
    const zoneColor = zoneColorAt(idx);

    if (bucket.hasChildren && bucket.children && bucket.children.length > 0 && !bucket.isDirectFallback) {
      const subBuckets: ZoneBucket[] = bucket.children.map((child) =>
        nodeToBucket(child, bucket.assets),
      );
      const directInBucket = bucket.assets.filter((a) => a.location?.id === bucket.locationId);
      if (directInBucket.length > 0) {
        subBuckets.push({
          locationId: `${bucket.locationId}__direct`,
          locationCode: bucket.locationCode,
          name: `${bucket.name} (Direct)`,
          typeCode: bucket.typeCode,
          typeName: bucket.typeName,
          status: bucket.status,
          assets: directInBucket,
          hasChildren: false,
          isDirectFallback: true,
        });
      }

      const measuredSubs = subBuckets.map((sub, subIdx) => {
        const grid = measureGrid(
          sub.assets.length,
          SUB_COL_SPACING,
          SUB_ROW_SPACING,
          SUB_BAY_PADDING,
          6.4,
        );
        return {
          bucket: sub,
          color: zoneColorAt(idx + 2 + subIdx),
          ...grid,
        };
      });

      const packedSubs = packIntoRows(
        measuredSubs,
        SUB_ZONE_GAP_X,
        SUB_ZONE_GAP_Z,
        SUB_MAX_ROW_WIDTH,
      );

      const subLayouts: SubBucketLayout[] = packedSubs.placed.map(({ item, centerX, centerZ }) => ({
        ...item,
        relX: centerX,
        relZ: centerZ,
      }));

      return {
        bucket,
        color: zoneColor,
        cols: 1,
        rows: 1,
        width: Math.max(9.6, packedSubs.totalWidth + OUTER_SUB_PAD_X * 2),
        depth: Math.max(9.6, packedSubs.totalDepth + OUTER_SUB_PAD_Z * 2),
        subLayouts,
      };
    }

    const flatGrid = measureGrid(bucket.assets.length, COL_SPACING, ROW_SPACING, BAY_PADDING, 7.2);
    return {
      bucket,
      color: zoneColor,
      ...flatGrid,
      subLayouts: [],
    };
  });

  // Pack outer zones into centered rows across the industrial floor
  const packedZones = packIntoRows(measured, ZONE_GAP_X, ZONE_GAP_Z, MAX_ROW_WIDTH);

  const zones: FloorZone3D[] = [];
  const assetNodes: AssetNode3D[] = [];

  for (const { item: entry, centerX: zoneCenterX, centerZ: zoneCenterZ } of packedZones.placed) {
    const subZones: FloorSubZone3D[] = [];

    if (entry.subLayouts.length > 0) {
      for (const sub of entry.subLayouts) {
        const subX = zoneCenterX + sub.relX;
        const subZ = zoneCenterZ + sub.relZ;
        subZones.push({
          locationId: sub.bucket.locationId,
          locationCode: sub.bucket.locationCode,
          name: sub.bucket.name,
          typeCode: sub.bucket.typeCode,
          typeName: sub.bucket.typeName,
          status: sub.bucket.status,
          parentZoneId: entry.bucket.locationId,
          color: sub.color,
          position: { x: subX, y: 0.035, z: subZ },
          width: sub.width,
          depth: sub.depth,
          assetCount: sub.bucket.assets.length,
          hasChildren: sub.bucket.hasChildren,
          isDirectFallback: sub.bucket.isDirectFallback,
        });

        placeAssetsInGrid(
          sub.bucket.assets,
          subX,
          subZ,
          sub.cols,
          sub.rows,
          SUB_COL_SPACING,
          SUB_ROW_SPACING,
          sub.bucket.name,
          sub.bucket.locationCode,
          entry.bucket.locationId,
          sub.bucket.locationId,
          sub.color,
          assetNodes,
        );
      }
    } else {
      placeAssetsInGrid(
        entry.bucket.assets,
        zoneCenterX,
        zoneCenterZ,
        entry.cols,
        entry.rows,
        COL_SPACING,
        ROW_SPACING,
        entry.bucket.name,
        entry.bucket.locationCode,
        entry.bucket.locationId,
        null,
        entry.color,
        assetNodes,
      );
    }

    zones.push({
      locationId: entry.bucket.locationId,
      locationCode: entry.bucket.locationCode,
      name: entry.bucket.name,
      typeCode: entry.bucket.typeCode,
      typeName: entry.bucket.typeName,
      status: entry.bucket.status,
      color: entry.color,
      position: { x: zoneCenterX, y: 0.02, z: zoneCenterZ },
      width: entry.width,
      depth: entry.depth,
      assetCount: entry.bucket.assets.length,
      hasChildren: entry.bucket.hasChildren,
      subZones,
      isDirectFallback: entry.bucket.isDirectFallback,
    });
  }

  return {
    zones,
    assets: assetNodes,
    hallWidth: Math.max(MIN_HALL_WIDTH, Math.ceil(packedZones.totalWidth + HALL_MARGIN * 2)),
    hallDepth: Math.max(MIN_HALL_DEPTH, Math.ceil(packedZones.totalDepth + HALL_MARGIN * 2)),
    statusCounts,
    totalAssetsInScope: scopedAssets.length,
  };
}

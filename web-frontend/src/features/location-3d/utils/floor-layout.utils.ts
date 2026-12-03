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
  FloorZone3D,
} from '@/features/location-3d/types/location-3d.types';

const COL_SPACING = 4.6;
const ROW_SPACING = 4.6;
const BAY_PADDING = 1.9;
const ZONE_GAP_X = 3.2;
const ZONE_GAP_Z = 4.2;
const MAX_ROW_WIDTH = 56;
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

export function resolveAssetModelKind(asset: AssetListItem): AssetModelKind {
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
  isDirectFallback?: boolean;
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

  if (focusNode) {
    if (focusNode.children && focusNode.children.length > 0) {
      for (const child of focusNode.children) {
        const childSubtree = descendantMap.get(child.id) ?? new Set([child.id]);
        const zoneAssets = scopedAssets.filter(
          (a) => a.location?.id && childSubtree.has(a.location.id),
        );
        buckets.push({
          locationId: child.id,
          locationCode: child.location_code,
          name: child.name,
          typeCode: child.type_code,
          typeName: child.type_name,
          status: child.status,
          assets: zoneAssets,
        });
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
      });
    }
  } else {
    // Root view: one zone per top-level Location (Plant / Site)
    for (const root of roots) {
      const rootSubtree = descendantMap.get(root.id) ?? new Set([root.id]);
      const zoneAssets = scopedAssets.filter(
        (a) => a.location?.id && rootSubtree.has(a.location.id),
      );
      buckets.push({
        locationId: root.id,
        locationCode: root.location_code,
        name: root.name,
        typeCode: root.type_code,
        typeName: root.type_name,
        status: root.status,
        assets: zoneAssets,
      });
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
      });
    }
  }

  // Measure each bucket's required 3D footprint
  const measured = buckets.map((bucket, idx) => {
    const count = bucket.assets.length;
    const cols = count === 0 ? 1 : Math.min(MAX_ZONE_COLS, Math.max(1, Math.ceil(Math.sqrt(count))));
    const rows = count === 0 ? 1 : Math.max(1, Math.ceil(count / cols));
    const width = Math.max(7.2, cols * COL_SPACING + BAY_PADDING * 2);
    const depth = Math.max(7.2, rows * ROW_SPACING + BAY_PADDING * 2);
    return {
      bucket,
      color: zoneColorAt(idx),
      cols,
      rows,
      width,
      depth,
    };
  });

  // Pack measured zones into centered rows
  const layoutRows: Array<{ items: typeof measured; width: number; depth: number }> = [];
  let currentItems: typeof measured = [];
  let currentWidth = 0;
  let currentDepth = 0;

  for (const item of measured) {
    const gap = currentItems.length > 0 ? ZONE_GAP_X : 0;
    if (currentItems.length > 0 && currentWidth + gap + item.width > MAX_ROW_WIDTH) {
      layoutRows.push({ items: currentItems, width: currentWidth, depth: currentDepth });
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
    layoutRows.push({ items: currentItems, width: currentWidth, depth: currentDepth });
  }

  const totalRowsDepth =
    layoutRows.reduce((sum, r) => sum + r.depth, 0) +
    Math.max(0, layoutRows.length - 1) * ZONE_GAP_Z;
  const maxRowWidth = layoutRows.reduce((max, r) => Math.max(max, r.width), 0);

  const zones: FloorZone3D[] = [];
  const assetNodes: AssetNode3D[] = [];

  let cursorZ = -totalRowsDepth / 2;

  for (const row of layoutRows) {
    const rowCenterZ = cursorZ + row.depth / 2;
    let cursorX = -row.width / 2;

    for (const entry of row.items) {
      const zoneCenterX = cursorX + entry.width / 2;
      const zoneCenterZ = rowCenterZ;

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
        isDirectFallback: entry.bucket.isDirectFallback,
      });

      const gridWidth = (entry.cols - 1) * COL_SPACING;
      const gridDepth = (entry.rows - 1) * ROW_SPACING;

      entry.bucket.assets.forEach((asset, assetIdx) => {
        const col = assetIdx % entry.cols;
        const rowIdx = Math.floor(assetIdx / entry.cols);
        const ax = zoneCenterX - gridWidth / 2 + col * COL_SPACING;
        const az = zoneCenterZ - gridDepth / 2 + rowIdx * ROW_SPACING;

        assetNodes.push({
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
          locationName: asset.location?.name ?? entry.bucket.name,
          locationCode: asset.location?.location_code ?? entry.bucket.locationCode,
          zoneLocationId: entry.bucket.locationId,
          zoneColor: entry.color,
          modelKind: resolveAssetModelKind(asset),
          position: { x: ax, y: 0, z: az },
          rawAsset: asset,
        });
      });

      cursorX += entry.width + ZONE_GAP_X;
    }

    cursorZ += row.depth + ZONE_GAP_Z;
  }

  return {
    zones,
    assets: assetNodes,
    hallWidth: Math.max(MIN_HALL_WIDTH, Math.ceil(maxRowWidth + HALL_MARGIN * 2)),
    hallDepth: Math.max(MIN_HALL_DEPTH, Math.ceil(totalRowsDepth + HALL_MARGIN * 2)),
    statusCounts,
    totalAssetsInScope: scopedAssets.length,
  };
}

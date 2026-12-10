/**
 * Isometric coordinate projection, dynamic lane packing, platform colors,
 * tooltip geometry, and fit-view calculations.
 */

import type { AssetListItem, AssetStatus } from '@/features/assets/types/asset.types';
import type { LocationTreeNode } from '@/features/locations/types/location.types';
import type {
  IsometricBreadcrumbItem,
  IsometricLayoutResult,
  IsometricLineLabel,
  IsometricLocationOption,
  IsometricMachineNode,
  IsometricStatusFilter,
  IsometricViewBox,
} from '@/features/locations/types/isometric.types';

export const DEFAULT_ISOMETRIC_MACHINE_IMAGE = '/assets/shopfloor/cnc.jpg';

export const ISOMETRIC_CONFIG = {
  originX: 600,
  originY: 250,
  tileWidth: 156,
  tileHeight: 78,
  rx: 78,
  ry: 39,
  platformHeight: 4,
  machineWidth: 76,
  machineHeight: 76,
  machineGridUOffset: 0.5,
  machineGridVOffset: 0.5,
  machineAnchorYPercent: 0.24,
  machinePixelOffsetX: 0,
  machinePixelOffsetY: 0,
  viewPadding: 110,
  hoverScale: 1.1,
  gridLineWidth: 1,
  fontFamily: 'Inter, Segoe UI, sans-serif',
  machineSpacing: 1,
  lineGap: 1,
  machinesPerRow: 10,
  tooltipArrowSize: 5,
  defaultZoom: 0.85,
  minZoom: 0.4,
  maxZoom: 6.0,
  viewportBaseWidth: 1200,
  viewportBaseHeight: 800,
} as const;

export const ANCHOR_Y =
  ISOMETRIC_CONFIG.machineHeight * (1 - ISOMETRIC_CONFIG.machineAnchorYPercent);

export interface PlatformColorSet {
  top: string;
  sideLeft: string;
  sideRight: string;
  stroke: string;
  glow: string;
  hasGlow: boolean;
}

const PLATFORM_COLORS: Record<AssetStatus, PlatformColorSet> = {
  ACTIVE: {
    top: '#10b981',
    sideLeft: '#059669',
    sideRight: '#34d399',
    stroke: '#6ee7b7',
    glow: 'rgba(16,185,129,0.35)',
    hasGlow: true,
  },
  UNDER_MAINTENANCE: {
    top: '#f59e0b',
    sideLeft: '#b45309',
    sideRight: '#d97706',
    stroke: '#fbbf24',
    glow: 'rgba(245,158,11,0.35)',
    hasGlow: true,
  },
  INACTIVE: {
    top: '#9ca3af',
    sideLeft: '#6b7280',
    sideRight: '#d1d5db',
    stroke: '#9ca3af',
    glow: 'rgba(156,163,175,0.4)',
    hasGlow: true,
  },
  DECOMMISSIONED: {
    top: '#ef4444',
    sideLeft: '#b91c1c',
    sideRight: '#f87171',
    stroke: '#fca5a5',
    glow: 'rgba(239,68,68,0.35)',
    hasGlow: true,
  },
};

export function getPlatformColors(status: AssetStatus): PlatformColorSet {
  return PLATFORM_COLORS[status] ?? PLATFORM_COLORS.INACTIVE;
}

export function getMachineImageFilter(status: AssetStatus): string {
  if (status === 'INACTIVE' || status === 'DECOMMISSIONED') {
    return 'grayscale(0.85) contrast(0.85) saturate(0.15)';
  }
  return 'none';
}

/**
 * Single extension point for machine sprites.
 * Currently uses the bundled CNC sprite (`public/assets/shopfloor/cnc.jpg`);
 * in production, per-asset or per-category uploaded image URLs can be checked here first.
 */
export function resolveIsometricAssetImage(_asset: AssetListItem): string {
  return DEFAULT_ISOMETRIC_MACHINE_IMAGE;
}

export interface GroupBannerStyle {
  accent: string;
  bg: string;
  border: string;
  text: string;
}

const GROUP_PALETTE_LIGHT: GroupBannerStyle[] = [
  { accent: '#0f172a', bg: 'rgba(255,255,255,0.96)', border: '#cbd5e1', text: '#0f172a' },
  { accent: '#0284c7', bg: 'rgba(255,255,255,0.96)', border: '#7dd3fc', text: '#0c4a6e' },
  { accent: '#059669', bg: 'rgba(255,255,255,0.96)', border: '#6ee7b7', text: '#064e3b' },
  { accent: '#7c3aed', bg: 'rgba(255,255,255,0.96)', border: '#c4b5fd', text: '#4c1d95' },
  { accent: '#ea580c', bg: 'rgba(255,255,255,0.96)', border: '#fdba74', text: '#7c2d12' },
  { accent: '#be123c', bg: 'rgba(255,255,255,0.96)', border: '#fda4af', text: '#881337' },
];

const GROUP_PALETTE_DARK: GroupBannerStyle[] = [
  { accent: '#94a3b8', bg: 'rgba(15,23,42,0.95)', border: '#475569', text: '#f1f5f9' },
  { accent: '#38bdf8', bg: 'rgba(15,23,42,0.95)', border: '#0284c7', text: '#e0f2fe' },
  { accent: '#34d399', bg: 'rgba(15,23,42,0.95)', border: '#059669', text: '#d1fae5' },
  { accent: '#a78bfa', bg: 'rgba(15,23,42,0.95)', border: '#7c3aed', text: '#ede9fe' },
  { accent: '#fb923c', bg: 'rgba(15,23,42,0.95)', border: '#ea580c', text: '#ffedd5' },
  { accent: '#fb7185', bg: 'rgba(15,23,42,0.95)', border: '#be123c', text: '#ffe4e6' },
];

export function getGroupBannerStyle(name: string, isDark = false): GroupBannerStyle {
  const key = (name || 'UNASSIGNED').trim().toUpperCase();
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash << 5) - hash + key.charCodeAt(i);
  }
  const palette = isDark ? GROUP_PALETTE_DARK : GROUP_PALETTE_LIGHT;
  return palette[Math.abs(hash) % palette.length];
}

export function isoToScreen(u: number, v: number): { x: number; y: number } {
  return {
    x: ISOMETRIC_CONFIG.originX + (u - v) * (ISOMETRIC_CONFIG.tileWidth / 2),
    y: ISOMETRIC_CONFIG.originY + (u + v) * (ISOMETRIC_CONFIG.tileHeight / 2),
  };
}

export function getCellCentre(gridU: number, gridV: number): { x: number; y: number } {
  return isoToScreen(
    gridU + ISOMETRIC_CONFIG.machineGridUOffset,
    gridV + ISOMETRIC_CONFIG.machineGridVOffset,
  );
}

export function getMachineX(gridU: number, gridV: number): number {
  return (
    getCellCentre(gridU, gridV).x -
    ISOMETRIC_CONFIG.machineWidth / 2 +
    ISOMETRIC_CONFIG.machinePixelOffsetX
  );
}

export function getMachineY(gridU: number, gridV: number): number {
  return (
    getCellCentre(gridU, gridV).y -
    ANCHOR_Y +
    ISOMETRIC_CONFIG.machinePixelOffsetY
  );
}

let tooltipMeasureCtx: CanvasRenderingContext2D | null = null;

function measureTooltipTextWidth(text: string): number {
  const isJsdom =
    typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('jsdom');

  if (typeof document !== 'undefined' && !isJsdom) {
    if (!tooltipMeasureCtx) {
      const canvas = document.createElement('canvas');
      tooltipMeasureCtx = canvas.getContext('2d');
    }
    if (tooltipMeasureCtx) {
      tooltipMeasureCtx.font = `800 10px ${ISOMETRIC_CONFIG.fontFamily}`;
      return tooltipMeasureCtx.measureText(text).width;
    }
  }
  return text.length * 5.8;
}

export interface MachineTooltipLayout {
  cx: number;
  top: number;
  left: number;
  w: number;
  h: number;
  arrow: number;
}

export function getMachineTooltipLayout(machine: IsometricMachineNode): MachineTooltipLayout {
  const text = machine.name || machine.assetCode;
  const padX = 7;
  const w = Math.ceil(measureTooltipTextWidth(text)) + padX * 2;
  const h = 22;
  const mx = getMachineX(machine.gridU, machine.gridV);
  const my = getMachineY(machine.gridU, machine.gridV);
  const cx = mx + ISOMETRIC_CONFIG.machineWidth / 2;
  const arrow = ISOMETRIC_CONFIG.tooltipArrowSize;
  const top = my - h - arrow - 4;
  return { cx, top, left: cx - w / 2, w, h, arrow };
}

export function getMachineTooltipPath({ cx, top, left, w, h, arrow }: MachineTooltipLayout): string {
  const bot = top + h;
  const right = left + w;
  return (
    `M ${left} ${top} L ${right} ${top} L ${right} ${bot} ` +
    `L ${cx + arrow} ${bot} L ${cx} ${bot + arrow} L ${cx - arrow} ${bot} L ${left} ${bot} Z`
  );
}

export function shouldShowDefaultTooltip(
  status: AssetStatus,
  activeStatusFilter: IsometricStatusFilter,
  showAllLabels = false,
): boolean {
  if (showAllLabels) {
    return true;
  }
  if (!activeStatusFilter) {
    return false;
  }
  if (activeStatusFilter === 'OFFLINE') {
    return status === 'INACTIVE' || status === 'DECOMMISSIONED';
  }
  return status === activeStatusFilter;
}

export function flattenIsometricLocationTree(
  nodes: LocationTreeNode[] | undefined,
): IsometricLocationOption[] {
  if (!nodes || nodes.length === 0) return [];
  const options: IsometricLocationOption[] = [];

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

export function findIsometricLocationNodeById(
  nodes: LocationTreeNode[] | undefined,
  locationId: string | null | undefined,
): LocationTreeNode | null {
  if (!nodes || !locationId) return null;
  for (const node of nodes) {
    if (node.id === locationId) return node;
    const found = findIsometricLocationNodeById(node.children, locationId);
    if (found) return found;
  }
  return null;
}

export function buildIsometricBreadcrumbPath(
  nodes: LocationTreeNode[] | undefined,
  locationId: string | null | undefined,
): IsometricBreadcrumbItem[] {
  const rootItem: IsometricBreadcrumbItem = {
    id: null,
    name: 'All Root Locations',
    typeCode: null,
  };
  if (!nodes || !locationId) return [rootItem];

  function findTrail(
    list: LocationTreeNode[],
    acc: IsometricBreadcrumbItem[],
  ): IsometricBreadcrumbItem[] | null {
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

export function buildDescendantSetMap(nodes: LocationTreeNode[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();

  function collect(node: LocationTreeNode): Set<string> {
    const ids = new Set<string>([node.id]);
    for (const child of node.children || []) {
      for (const cid of collect(child)) {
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

interface LaneGroup {
  key: string;
  displayName: string;
  locationId: string | null;
  hasChildren: boolean;
  assets: AssetListItem[];
}

export function buildIsometricFloorLayout(
  treeData: LocationTreeNode[] | undefined,
  assets: AssetListItem[],
  focusLocationId: string | null,
): IsometricLayoutResult {
  const roots = treeData ?? [];
  const descendantMap = buildDescendantSetMap(roots);
  const focusNode = findIsometricLocationNodeById(roots, focusLocationId);

  const scopedLocationIds = focusNode ? descendantMap.get(focusNode.id) : null;
  const scopedAssets = scopedLocationIds
    ? assets.filter((a) => a.location?.id && scopedLocationIds.has(a.location.id))
    : assets;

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

  const groups: LaneGroup[] = [];

  if (focusNode) {
    if (focusNode.children && focusNode.children.length > 0) {
      for (const child of focusNode.children) {
        const childSubtree = descendantMap.get(child.id) ?? new Set([child.id]);
        const childAssets = scopedAssets.filter(
          (a) => a.location?.id && childSubtree.has(a.location.id),
        );
        if (childAssets.length > 0) {
          groups.push({
            key: child.id,
            displayName: child.name.toUpperCase(),
            locationId: child.id,
            hasChildren: Boolean(child.children && child.children.length > 0),
            assets: childAssets,
          });
        }
      }

      const directAssets = scopedAssets.filter((a) => a.location?.id === focusNode.id);
      if (directAssets.length > 0) {
        groups.push({
          key: `${focusNode.id}__direct`,
          displayName: `${focusNode.name.toUpperCase()} (DIRECT)`,
          locationId: focusNode.id,
          hasChildren: false,
          assets: directAssets,
        });
      }
    } else if (scopedAssets.length > 0) {
      groups.push({
        key: focusNode.id,
        displayName: focusNode.name.toUpperCase(),
        locationId: focusNode.id,
        hasChildren: false,
        assets: scopedAssets,
      });
    }
  } else {
    for (const root of roots) {
      const rootSubtree = descendantMap.get(root.id) ?? new Set([root.id]);
      const rootAssets = scopedAssets.filter(
        (a) => a.location?.id && rootSubtree.has(a.location.id),
      );
      if (rootAssets.length > 0) {
        groups.push({
          key: root.id,
          displayName: root.name.toUpperCase(),
          locationId: root.id,
          hasChildren: Boolean(root.children && root.children.length > 0),
          assets: rootAssets,
        });
      }
    }

    const unassigned = scopedAssets.filter((a) => !a.location?.id);
    if (unassigned.length > 0) {
      groups.push({
        key: 'UNASSIGNED_LOCATION',
        displayName: 'UNASSIGNED LOCATION',
        locationId: null,
        hasChildren: false,
        assets: unassigned,
      });
    }
  }

  const {
    machineSpacing: spacing,
    lineGap,
    machinesPerRow: perRow,
    machineWidth,
  } = ISOMETRIC_CONFIG;

  // Assign contiguous rank per location subtree (children first, then direct node)
  // so machines in the same sub-location sit together without gaps inside a lane.
  const locationRankMap = new Map<string, number>();
  let nextRank = 0;
  function assignLocationRank(node: LocationTreeNode) {
    for (const child of node.children || []) {
      assignLocationRank(child);
    }
    locationRankMap.set(node.id, nextRank);
    nextRank += 1;
  }
  for (const root of roots) {
    assignLocationRank(root);
  }

  let currentU = 0;
  const machines: IsometricMachineNode[] = [];
  const lineLabels: IsometricLineLabel[] = [];

  groups.forEach((group, lineIndex) => {
    const sorted = [...group.assets].sort((a, b) => {
      const rankA = a.location?.id
        ? (locationRankMap.get(a.location.id) ?? Number.MAX_SAFE_INTEGER)
        : Number.MAX_SAFE_INTEGER;
      const rankB = b.location?.id
        ? (locationRankMap.get(b.location.id) ?? Number.MAX_SAFE_INTEGER)
        : Number.MAX_SAFE_INTEGER;
      if (rankA !== rankB) return rankA - rankB;
      return a.name.localeCompare(b.name);
    });
    const rows = Math.ceil(sorted.length / perRow) || 1;
    const placedInGroup: IsometricMachineNode[] = [];

    sorted.forEach((asset, idx) => {
      const row = Math.floor(idx / perRow);
      const col = idx % perRow;
      const gridU = currentU + row * spacing;
      const gridV = col * spacing;

      const node: IsometricMachineNode = {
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
        locationName: asset.location?.name ?? 'Unassigned',
        locationCode: asset.location?.location_code ?? null,
        lineKey: group.key,
        lineName: group.displayName,
        lineLocationId: group.locationId,
        lineHasChildren: group.hasChildren,
        gridU,
        gridV,
        imageUrl: resolveIsometricAssetImage(asset),
        rawAsset: asset,
      };
      machines.push(node);
      placedInGroup.push(node);
    });

    if (placedInGroup.length > 0) {
      const byV = [...placedInGroup].sort((a, b) =>
        a.gridV !== b.gridV ? a.gridV - b.gridV : a.gridU - b.gridU,
      );
      const firstMachine = byV[0];
      const rowStartX = getMachineX(firstMachine.gridU, firstMachine.gridV) + machineWidth / 2;
      const rowStartY = getMachineY(firstMachine.gridU, firstMachine.gridV);

      lineLabels.push({
        key: group.key,
        name: group.displayName,
        locationId: group.locationId,
        hasChildren: group.hasChildren,
        assetCount: placedInGroup.length,
        u: currentU + (rows * spacing) / 2,
        v: -0.3,
        rowStartX,
        rowStartY,
        bannerX: rowStartX,
        bannerY: rowStartY - 88,
        machineTopY: rowStartY - 6,
        lineIndex,
      });
    }

    currentU += (rows - 1) * spacing + 1 + lineGap;
  });

  return {
    machines,
    lineLabels,
    statusCounts,
    totalMachines: scopedAssets.length,
  };
}

export function computeFitViewBox(
  machines: IsometricMachineNode[],
  absoluteZoom: number = ISOMETRIC_CONFIG.defaultZoom,
): { vb: IsometricViewBox; scale: number } {
  const scale = Math.max(
    ISOMETRIC_CONFIG.minZoom,
    Math.min(ISOMETRIC_CONFIG.maxZoom, absoluteZoom),
  );
  const viewW = ISOMETRIC_CONFIG.viewportBaseWidth / scale;
  const viewH = ISOMETRIC_CONFIG.viewportBaseHeight / scale;

  if (!machines || machines.length === 0) {
    return { vb: { x: 0, y: 0, w: viewW, h: viewH }, scale };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const m of machines) {
    const mx = getMachineX(m.gridU, m.gridV);
    const my = getMachineY(m.gridU, m.gridV);
    const ay = my + ANCHOR_Y;

    minX = Math.min(minX, mx);
    minY = Math.min(minY, my - 30);
    maxX = Math.max(maxX, mx + ISOMETRIC_CONFIG.machineWidth);
    maxY = Math.max(
      maxY,
      ay + ISOMETRIC_CONFIG.ry + ISOMETRIC_CONFIG.platformHeight + 4,
    );
  }

  const pad = ISOMETRIC_CONFIG.viewPadding;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  return {
    vb: { x: cx - viewW / 2, y: cy - viewH / 2, w: viewW, h: viewH },
    scale,
  };
}

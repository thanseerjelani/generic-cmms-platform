/**
 * Pure domain constants, grouping helpers, and formatting utilities for Asset Master (AM-4A).
 */

import type { AxiosError } from 'axios';
import type { LocationTreeNode } from '@/features/locations/types/location.types';
import type {
  AssetCategory,
  AssetLevel,
  AssetListItem,
  AssetStatus,
  CriticalityRating,
  SummaryCardId,
} from '@/features/assets/types/asset.types';

// ── Approved V1 Enum Options ─────────────────────────────────────────────────

export const ASSET_LEVEL_OPTIONS: ReadonlyArray<{ value: AssetLevel; label: string }> = [
  { value: 'UNASSIGNED', label: 'Unassigned' },
  { value: 'COMPONENT', label: 'Component' },
  { value: 'EQUIPMENT', label: 'Equipment' },
  { value: 'STATION', label: 'Station' },
  { value: 'LINE', label: 'Line' },
  { value: 'AREA', label: 'Area' },
  { value: 'PLANT', label: 'Plant' },
];

export const ASSET_STATUS_OPTIONS: ReadonlyArray<{ value: AssetStatus; label: string }> = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'UNDER_MAINTENANCE', label: 'Under Maintenance' },
  { value: 'DECOMMISSIONED', label: 'Decommissioned' },
];

export const CRITICALITY_OPTIONS: ReadonlyArray<{ value: CriticalityRating; label: string }> = [
  { value: 'LOW', label: 'Low' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'HIGH', label: 'High' },
  { value: 'CRITICAL', label: 'Critical' },
];

export interface SummaryCardDefinition {
  id: SummaryCardId;
  label: string;
  description: string;
}

export const SUMMARY_CARD_DEFINITIONS: ReadonlyArray<SummaryCardDefinition> = [
  {
    id: 'total',
    label: 'Total Assets',
    description: 'All non-archived assets matching active filters',
  },
  {
    id: 'active',
    label: 'Active',
    description: 'Non-archived assets currently in Active status',
  },
  {
    id: 'inactive',
    label: 'Inactive',
    description: 'Non-archived assets currently Inactive',
  },
  {
    id: 'under_maintenance',
    label: 'Under Maintenance',
    description: 'Non-archived assets currently Under Maintenance',
  },
  {
    id: 'decommissioned',
    label: 'Decommissioned',
    description: 'Non-archived assets marked Decommissioned',
  },
  {
    id: 'archived',
    label: 'Archived',
    description: 'Soft-archived records counted separately from active totals',
  },
  {
    id: 'unassigned_category',
    label: 'Unassigned Category',
    description: 'Non-archived assets with no category assigned',
  },
  {
    id: 'criticality',
    label: 'Criticality Distribution',
    description: 'Breakdown of non-archived assets by criticality rating',
  },
];

export const DEFAULT_VISIBLE_SUMMARY_CARDS: SummaryCardId[] = [
  'total',
  'active',
  'inactive',
  'under_maintenance',
  'decommissioned',
  'archived',
  'unassigned_category',
  'criticality',
];

export const ASSET_LEVEL_LABELS: Record<AssetLevel, string> = {
  UNASSIGNED: 'Unassigned',
  COMPONENT: 'Component',
  EQUIPMENT: 'Equipment',
  STATION: 'Station',
  LINE: 'Line',
  AREA: 'Area',
  PLANT: 'Plant',
};

export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = {
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  UNDER_MAINTENANCE: 'Under Maintenance',
  DECOMMISSIONED: 'Decommissioned',
};

export const CRITICALITY_LABELS: Record<CriticalityRating, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  CRITICAL: 'Critical',
};

// ── Retry & Error Helpers ────────────────────────────────────────────────────

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 409, 422]);

/**
 * Apply bounded retry (1) for transient network errors only; never retry 4xx domain/auth errors.
 */
export function shouldRetryAssetQuery(failureCount: number, error: unknown): boolean {
  const axiosErr = error as AxiosError | undefined;
  const status = axiosErr?.response?.status;
  if (typeof status === 'number' && NON_RETRYABLE_STATUSES.has(status)) {
    return false;
  }
  return failureCount < 1;
}

/**
 * Extract human-readable error details from Axios or standard Error responses.
 */
export function extractApiErrorMessage(
  error: unknown,
  fallback = 'Failed to load asset data from the server.'
): string {
  const axiosErr = error as AxiosError<{ detail?: string; message?: string }> | undefined;
  const detail = axiosErr?.response?.data?.detail ?? axiosErr?.response?.data?.message;
  if (typeof detail === 'string' && detail.trim().length > 0) {
    return detail;
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

/**
 * Format an ISO timestamp string into a concise display date.
 */
export function formatAssetDate(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return '—';
  }
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Format an ISO or YYYY-MM-DD date string into a clean date string or dash if absent.
 */
export function formatDateOnly(value: string | null | undefined): string {
  if (!value) return '—';
  return value.split('T')[0];
}

// ── Location Tree Index Helpers ──────────────────────────────────────────────

export interface IndexedLocationNode {
  node: LocationTreeNode;
  pathNames: string[];
  depth: number;
}

export function buildLocationIndex(
  nodes: LocationTreeNode[] | undefined
): Map<string, IndexedLocationNode> {
  const index = new Map<string, IndexedLocationNode>();
  if (!nodes || nodes.length === 0) return index;

  const visit = (list: LocationTreeNode[], parents: string[], depth: number) => {
    for (const node of list) {
      const pathNames = [...parents, node.name];
      index.set(node.id, { node, pathNames, depth });
      if (node.children && node.children.length > 0) {
        visit(node.children, pathNames, depth + 1);
      }
    }
  };

  visit(nodes, [], 0);
  return index;
}

export interface FlattenedLocationItem {
  node: LocationTreeNode;
  depth: number;
  pathLabel: string;
}

export function flattenLocationTree(
  nodes: LocationTreeNode[] | undefined,
  search = ''
): FlattenedLocationItem[] {
  if (!nodes || nodes.length === 0) return [];
  const trimmed = search.trim().toLowerCase();
  const result: FlattenedLocationItem[] = [];

  const visit = (list: LocationTreeNode[], parents: string[], depth: number) => {
    for (const node of list) {
      const nextParents = [...parents, node.name];
      const pathLabel = nextParents.join(' / ');
      const matches =
        !trimmed ||
        node.name.toLowerCase().includes(trimmed) ||
        node.location_code.toLowerCase().includes(trimmed) ||
        node.type_name.toLowerCase().includes(trimmed);

      if (matches) {
        result.push({ node, depth, pathLabel });
      }
      if (node.children && node.children.length > 0) {
        visit(node.children, nextParents, depth + 1);
      }
    }
  };

  visit(nodes, [], 0);
  return result;
}

// ── Grouping Helpers (Operate strictly on currently loaded backend items) ────

export interface AssetCategoryGroup {
  key: string;
  id: string | null;
  name: string;
  description: string | null;
  isUnassigned: boolean;
  items: AssetListItem[];
}

export function groupAssetsByCategory(
  items: AssetListItem[],
  categories: AssetCategory[]
): AssetCategoryGroup[] {
  const categoryMetaMap = new Map<string, AssetCategory>();
  for (const cat of categories) {
    categoryMetaMap.set(cat.id, cat);
  }

  const groupMap = new Map<string, AssetCategoryGroup>();
  const UNASSIGNED_KEY = '__UNASSIGNED__';

  for (const item of items) {
    if (!item.category) {
      let existing = groupMap.get(UNASSIGNED_KEY);
      if (!existing) {
        existing = {
          key: UNASSIGNED_KEY,
          id: null,
          name: 'Unassigned',
          description: 'Assets without an assigned category',
          isUnassigned: true,
          items: [],
        };
        groupMap.set(UNASSIGNED_KEY, existing);
      }
      existing.items.push(item);
      continue;
    }

    const catId = item.category.id;
    let existing = groupMap.get(catId);
    if (!existing) {
      const meta = categoryMetaMap.get(catId);
      existing = {
        key: catId,
        id: catId,
        name: item.category.name,
        description: meta?.description ?? null,
        isUnassigned: false,
        items: [],
      };
      groupMap.set(catId, existing);
    }
    existing.items.push(item);
  }

  const namedGroups = Array.from(groupMap.values())
    .filter((g) => !g.isUnassigned)
    .sort((a, b) => a.name.localeCompare(b.name));

  const unassigned = groupMap.get(UNASSIGNED_KEY);
  return unassigned ? [unassigned, ...namedGroups] : namedGroups;
}

export interface AssetLevelGroup {
  level: AssetLevel;
  label: string;
  items: AssetListItem[];
}

export function groupAssetsByLevel(items: AssetListItem[]): AssetLevelGroup[] {
  const buckets = new Map<AssetLevel, AssetListItem[]>();
  for (const opt of ASSET_LEVEL_OPTIONS) {
    buckets.set(opt.value, []);
  }

  for (const item of items) {
    const bucket = buckets.get(item.asset_level) ?? buckets.get('UNASSIGNED')!;
    bucket.push(item);
  }

  return ASSET_LEVEL_OPTIONS.map((opt) => ({
    level: opt.value,
    label: opt.label,
    items: buckets.get(opt.value) ?? [],
  }));
}

export interface AssetLocationGroup {
  locationId: string;
  locationCode: string;
  name: string;
  typeName: string | null;
  pathLabel: string;
  items: AssetListItem[];
}

export function groupAssetsByLocation(
  items: AssetListItem[],
  locationTree: LocationTreeNode[] | undefined
): {
  locationGroups: AssetLocationGroup[];
  unassignedAssets: AssetListItem[];
} {
  const locIndex = buildLocationIndex(locationTree);
  const groupMap = new Map<string, AssetLocationGroup>();
  const unassignedAssets: AssetListItem[] = [];

  for (const item of items) {
    if (!item.location) {
      unassignedAssets.push(item);
      continue;
    }

    const locId = item.location.id;
    let group = groupMap.get(locId);
    if (!group) {
      const indexed = locIndex.get(locId);
      group = {
        locationId: locId,
        locationCode: indexed?.node.location_code ?? item.location.location_code,
        name: indexed?.node.name ?? item.location.name,
        typeName: indexed?.node.type_name ?? null,
        pathLabel: indexed ? indexed.pathNames.join(' / ') : item.location.name,
        items: [],
      };
      groupMap.set(locId, group);
    }
    group.items.push(item);
  }

  const locationGroups = Array.from(groupMap.values()).sort((a, b) =>
    a.pathLabel.localeCompare(b.pathLabel)
  );

  return { locationGroups, unassignedAssets };
}

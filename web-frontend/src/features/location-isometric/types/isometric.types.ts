/**
 * Domain contracts for the Isometric Shopfloor & Location View.
 */

import type {
  AssetLevel,
  AssetListItem,
  AssetStatus,
  CriticalityRating,
} from '@/features/assets/types/asset.types';
import type { LocationStatus } from '@/features/locations/types/location.types';

export type IsometricGroupBy = 'category' | 'location';

export type IsometricStatusFilter = AssetStatus | 'OFFLINE' | null;

export interface IsometricLocationOption {
  id: string;
  locationCode: string;
  name: string;
  typeCode: string;
  typeName: string;
  status: LocationStatus;
  depth: number;
  pathLabel: string;
  hasChildren: boolean;
}

export interface IsometricBreadcrumbItem {
  id: string | null;
  name: string;
  typeCode: string | null;
}

export interface IsometricMachineNode {
  id: string;
  assetCode: string;
  name: string;
  status: AssetStatus;
  assetLevel: AssetLevel;
  criticalityRating: CriticalityRating | null;
  categoryName: string | null;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  locationId: string | null;
  locationName: string;
  locationCode: string | null;
  lineKey: string;
  lineName: string;
  lineLocationId: string | null;
  lineHasChildren: boolean;
  gridU: number;
  gridV: number;
  imageUrl: string;
  rawAsset: AssetListItem;
}

export interface IsometricLineLabel {
  key: string;
  name: string;
  locationId: string | null;
  hasChildren: boolean;
  assetCount: number;
  u: number;
  v: number;
  rowStartX: number;
  rowStartY: number;
  bannerX: number;
  bannerY: number;
  machineTopY: number;
  lineIndex: number;
}

export interface IsometricViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface IsometricLayoutResult {
  machines: IsometricMachineNode[];
  lineLabels: IsometricLineLabel[];
  statusCounts: Record<AssetStatus, number>;
  totalMachines: number;
}

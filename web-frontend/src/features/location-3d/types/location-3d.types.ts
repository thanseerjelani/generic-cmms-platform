/**
 * Domain types for the generic 3D Location & Asset Floor Visualization module.
 */

import type {
  AssetLevel,
  AssetListItem,
  AssetStatus,
  CriticalityRating,
} from '@/features/assets/types/asset.types';
import type { LocationStatus } from '@/features/locations/types/location.types';

export type Floor3DStatusFilter = 'ALL' | AssetStatus;

export type AssetModelKind = 'enclosure' | 'rotary' | 'vessel' | 'cabinet';

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface FlattenedLocationOption {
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

export interface LocationBreadcrumbItem {
  id: string | null;
  name: string;
  typeCode: string | null;
}

export interface FloorSubZone3D {
  locationId: string;
  locationCode: string;
  name: string;
  typeCode: string;
  typeName: string;
  status: LocationStatus;
  parentZoneId: string;
  color: string;
  position: Vec3Tuple;
  width: number;
  depth: number;
  assetCount: number;
  hasChildren: boolean;
  isDirectFallback?: boolean;
}

export interface FloorZone3D {
  locationId: string;
  locationCode: string;
  name: string;
  typeCode: string;
  typeName: string;
  status: LocationStatus;
  color: string;
  position: Vec3Tuple;
  width: number;
  depth: number;
  assetCount: number;
  hasChildren: boolean;
  subZones: FloorSubZone3D[];
  isDirectFallback?: boolean;
}

export interface AssetNode3D {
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
  zoneLocationId: string;
  subZoneLocationId: string | null;
  zoneColor: string;
  modelKind: AssetModelKind;
  position: Vec3Tuple;
  rawAsset: AssetListItem;
}

export interface FloorLayoutResult {
  zones: FloorZone3D[];
  assets: AssetNode3D[];
  hallWidth: number;
  hallDepth: number;
  statusCounts: Record<AssetStatus, number>;
  totalAssetsInScope: number;
}

/**
 * AssetDetailHeader — Primary identity, badges, and action toolbar for Asset Details (AM-4C).
 * Preserves separation between operational status and archival state.
 */

import React from 'react';
import {
  Archive,
  ArrowRightLeft,
  Building2,
  FolderTree,
  MapPin,
  Pencil,
  Tag,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  AssetArchivedBadge,
  AssetCriticalityBadge,
  AssetLevelBadge,
  AssetStatusBadge,
} from '@/features/assets/components/AssetStatusBadge';
import type { AssetDetail } from '@/features/assets/types/asset.types';

export interface AssetDetailHeaderProps {
  asset: AssetDetail;
  canUpdateAsset: boolean;
  onEdit: () => void;
  onChangeStatus: () => void;
  onArchive: () => void;
  isArchiving?: boolean;
}

export const AssetDetailHeader: React.FC<AssetDetailHeaderProps> = ({
  asset,
  canUpdateAsset,
  onEdit,
  onChangeStatus,
  onArchive,
  isArchiving = false,
}) => {
  return (
    <div
      className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card"
      data-testid="asset-detail-header"
    >
      {/* Top Row: Name, Asset Code & Primary Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1
              className="truncate font-display text-xl sm:text-2xl font-bold tracking-tight text-foreground"
              data-testid="asset-detail-title"
            >
              {asset.name}
            </h1>
            <span
              className="inline-flex items-center rounded-md border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums text-primary"
              data-testid="asset-detail-code"
            >
              {asset.asset_code}
            </span>
            {asset.is_archived && <AssetArchivedBadge />}
          </div>

          {asset.description && (
            <p className="line-clamp-2 text-xs sm:text-sm text-muted-foreground">
              {asset.description}
            </p>
          )}
        </div>

        {/* Action Toolbar */}
        {canUpdateAsset && !asset.is_archived && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Pencil className="h-3.5 w-3.5" />}
              onClick={onEdit}
              data-testid="detail-edit-asset-btn"
            >
              Edit Asset
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<ArrowRightLeft className="h-3.5 w-3.5" />}
              onClick={onChangeStatus}
              data-testid="detail-change-status-btn"
            >
              Change Status
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              leftIcon={<Archive className="h-3.5 w-3.5" />}
              onClick={onArchive}
              disabled={isArchiving}
              isLoading={isArchiving}
              data-testid="detail-archive-asset-btn"
            >
              Archive
            </Button>
          </div>
        )}
      </div>

      {/* Badges and Quick Telemetry Row */}
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 text-xs">
        {/* Operational Status (Distinct from Archived) */}
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground">Status:</span>
          <AssetStatusBadge status={asset.status} />
        </div>

        {/* Asset Level */}
        <div className="flex items-center gap-1.5 border-l border-border pl-2.5">
          <span className="text-muted-foreground">Level:</span>
          <AssetLevelBadge level={asset.asset_level} />
        </div>

        {/* Criticality */}
        {asset.criticality_rating && (
          <div className="flex items-center gap-1.5 border-l border-border pl-2.5">
            <span className="text-muted-foreground">Criticality:</span>
            <AssetCriticalityBadge criticality={asset.criticality_rating} />
          </div>
        )}

        {/* Category with subtle System indicator if applicable */}
        <div className="flex items-center gap-1.5 border-l border-border pl-2.5">
          <Tag className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <span className="text-muted-foreground">Category:</span>
          {asset.category ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <span>{asset.category.name}</span>
              {asset.category.is_system_defined && (
                <span
                  className="inline-flex items-center rounded border border-border/60 bg-muted px-1.5 py-0.2 font-mono text-[9px] font-semibold uppercase text-muted-foreground"
                  data-testid="detail-category-system-badge"
                >
                  System
                </span>
              )}
            </span>
          ) : (
            <span className="italic text-muted-foreground">Unassigned</span>
          )}
        </div>

        {/* Physical Location */}
        <div className="flex items-center gap-1.5 border-l border-border pl-2.5">
          <MapPin className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <span className="text-muted-foreground">Location:</span>
          {asset.location ? (
            <span className="font-medium text-foreground">
              {asset.location.name}{' '}
              <span className="font-mono text-muted-foreground">
                ({asset.location.location_code})
              </span>
            </span>
          ) : (
            <span className="italic text-muted-foreground">No Location Assigned</span>
          )}
        </div>

        {/* Department */}
        {asset.department && (
          <div className="flex items-center gap-1.5 border-l border-border pl-2.5">
            <Building2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span className="text-muted-foreground">Department:</span>
            <span className="font-medium text-foreground">{asset.department.name}</span>
          </div>
        )}

        {/* Direct Parent Asset Link */}
        {asset.parent && (
          <div className="flex items-center gap-1.5 border-l border-border pl-2.5">
            <FolderTree className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span className="text-muted-foreground">Parent:</span>
            <span className="font-medium text-foreground">
              {asset.parent.name}{' '}
              <span className="font-mono text-muted-foreground">({asset.parent.asset_code})</span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

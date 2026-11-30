/**
 * Grid View (Display Mode 2): Responsive card presentation for Asset Master.
 */

import React from 'react';
import { ChevronRight, Cpu, Factory, MapPin, MapPinOff, Pencil, Tag } from 'lucide-react';
import {
  AssetArchivedBadge,
  AssetCriticalityBadge,
  AssetLevelBadge,
  AssetStatusBadge,
} from '@/features/assets/components/AssetStatusBadge';
import { formatAssetDate } from '@/features/assets/utils/asset-view.utils';
import type { AssetListItem } from '@/features/assets/types/asset.types';

export interface AssetGridViewProps {
  items: AssetListItem[];
  selectedIds: Set<string>;
  onToggleSelect: (assetId: string) => void;
  onInspectAsset: (asset: AssetListItem) => void;
  canUpdateAsset?: boolean;
  onEditAsset?: (asset: AssetListItem) => void;
}

export const AssetGridView: React.FC<AssetGridViewProps> = ({
  items,
  selectedIds,
  onToggleSelect,
  onInspectAsset,
  canUpdateAsset = false,
  onEditAsset,
}) => {
  return (
    <div
      className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
      data-testid="asset-grid-view"
    >
      {items.map((asset) => {
        const isSelected = selectedIds.has(asset.id);
        return (
          <article
            key={asset.id}
            data-testid={`asset-card-${asset.id}`}
            className={`flex flex-col justify-between rounded-lg border bg-card p-4 shadow-card transition-all hover:shadow-card-hover ${
              isSelected ? 'border-primary/60 bg-primary/5 ring-1 ring-primary/30' : 'border-border'
            }`}
          >
            <div className="space-y-3">
              {/* Top row: selection + icon + status/criticality badges */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => onToggleSelect(asset.id)}
                    aria-label={`Select ${asset.name}`}
                    data-testid={`select-asset-${asset.id}`}
                    className="h-4 w-4 rounded border-input text-primary focus:ring-ring"
                  />
                  <div className="flex h-8 w-8 items-center justify-center rounded-md border border-border bg-muted/50 text-muted-foreground">
                    <Cpu className="h-4 w-4" aria-hidden="true" />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  <AssetStatusBadge status={asset.status} />
                  {asset.is_archived && <AssetArchivedBadge />}
                  {asset.criticality_rating && (
                    <AssetCriticalityBadge criticality={asset.criticality_rating} />
                  )}
                </div>
              </div>

              {/* Identity */}
              <div>
                <button
                  type="button"
                  onClick={() => onInspectAsset(asset)}
                  className="line-clamp-1 text-left font-display text-sm font-semibold text-foreground transition-colors hover:text-primary focus-visible:underline focus-visible:outline-none"
                >
                  {asset.name}
                </button>
                <div className="mt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
                  {asset.asset_code}
                </div>
              </div>

              {/* Classification & Physical Location */}
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
                    <Tag className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {asset.category ? asset.category.name : 'Unassigned'}
                    </span>
                  </span>
                  <AssetLevelBadge level={asset.asset_level} />
                </div>

                <div className="flex items-center gap-1.5 text-muted-foreground">
                  {asset.location ? (
                    <>
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-foreground/70" />
                      <span className="truncate text-foreground">{asset.location.name}</span>
                      <span className="shrink-0 font-mono text-[10px]">
                        ({asset.location.location_code})
                      </span>
                    </>
                  ) : (
                    <>
                      <MapPinOff className="h-3.5 w-3.5 shrink-0" />
                      <span>No Location</span>
                    </>
                  )}
                </div>

                {(asset.manufacturer || asset.model) && (
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <Factory className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {[asset.manufacturer, asset.model].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="mt-4 flex items-center justify-between border-t border-border/70 pt-2.5 text-[11px] text-muted-foreground">
              <span className="font-mono tabular-nums">
                Created {formatAssetDate(asset.created_at)}
              </span>

              <div className="flex items-center gap-3">
                {canUpdateAsset && onEditAsset && !asset.is_archived && (
                  <button
                    type="button"
                    onClick={() => onEditAsset(asset)}
                    aria-label={`Edit ${asset.name}`}
                    data-testid={`edit-asset-${asset.id}`}
                    className="inline-flex items-center gap-1 rounded font-medium text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>Edit</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onInspectAsset(asset)}
                  className="inline-flex items-center gap-0.5 rounded font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Details</span>
                  <ChevronRight className="h-3 w-3" />
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
};

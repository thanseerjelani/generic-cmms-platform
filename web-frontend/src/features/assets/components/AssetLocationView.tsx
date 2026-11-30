/**
 * Location View (Display Mode 5): Groups currently loaded assets by their physical Location
 * with Location Management hierarchy context, plus an explicit Assets Without Location group.
 * Never leaks unauthorized locations and distinguishes loaded page counts from total matches.
 */

import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  MapPin,
  MapPinOff,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  AssetArchivedBadge,
  AssetCriticalityBadge,
  AssetLevelBadge,
  AssetStatusBadge,
} from '@/features/assets/components/AssetStatusBadge';
import { groupAssetsByLocation } from '@/features/assets/utils/asset-view.utils';
import type { AssetListItem } from '@/features/assets/types/asset.types';
import type { LocationTreeNode } from '@/features/locations/types/location.types';

export interface AssetLocationViewProps {
  items: AssetListItem[];
  totalMatching: number;
  locationTree: LocationTreeNode[] | undefined;
  selectedIds: Set<string>;
  onToggleSelect: (assetId: string) => void;
  onInspectAsset: (asset: AssetListItem) => void;
}

export const AssetLocationView: React.FC<AssetLocationViewProps> = ({
  items,
  totalMatching,
  locationTree,
  selectedIds,
  onToggleSelect,
  onInspectAsset,
}) => {
  const { locationGroups, unassignedAssets } = useMemo(
    () => groupAssetsByLocation(items, locationTree),
    [items, locationTree]
  );

  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [unassignedCollapsed, setUnassignedCollapsed] = useState(false);
  const isPaginated = totalMatching > items.length;

  const toggleGroup = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const expandAll = () => {
    setCollapsedIds(new Set());
    setUnassignedCollapsed(false);
  };

  const collapseAll = () => {
    setCollapsedIds(new Set(locationGroups.map((g) => g.locationId)));
    setUnassignedCollapsed(true);
  };

  const renderAssetRow = (asset: AssetListItem) => {
    const isSelected = selectedIds.has(asset.id);
    return (
      <div
        key={asset.id}
        className={`flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs ${
          isSelected ? 'bg-primary/5' : 'hover:bg-muted/30'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => onToggleSelect(asset.id)}
            aria-label={`Select ${asset.name}`}
            className="h-4 w-4 rounded border-input text-primary focus:ring-ring"
          />
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => onInspectAsset(asset)}
              className="block truncate text-left font-semibold text-foreground transition-colors hover:text-primary"
            >
              {asset.name}
            </button>
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <span className="font-mono tabular-nums">{asset.asset_code}</span>
              <span>·</span>
              <span>{asset.category ? asset.category.name : 'Unassigned'}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <AssetLevelBadge level={asset.asset_level} />
          <AssetStatusBadge status={asset.status} />
          {asset.is_archived && <AssetArchivedBadge />}
          {asset.criticality_rating && (
            <AssetCriticalityBadge criticality={asset.criticality_rating} />
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4" data-testid="asset-location-view">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-foreground">
            <MapPin className="h-4 w-4 text-primary" />
            <span>Assets by Location</span>
            <span className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-foreground">
              {locationGroups.length}
            </span>
          </h2>
          <p className="text-xs text-muted-foreground">
            {isPaginated
              ? `Showing ${items.length} loaded assets on this page (${totalMatching.toLocaleString()} total matching) grouped by physical Location.`
              : 'Assets organized by physical Location within your authorized scope.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={expandAll}
            leftIcon={<ChevronsUpDown className="h-3.5 w-3.5" />}
            data-testid="location-expand-all-btn"
          >
            Expand All
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={collapseAll}
            leftIcon={<ChevronsDownUp className="h-3.5 w-3.5" />}
            data-testid="location-collapse-all-btn"
          >
            Collapse All
          </Button>
        </div>
      </div>

      {/* Located Asset Groups */}
      {locationGroups.length > 0 && (
        <div className="space-y-2.5">
          {locationGroups.map((group) => {
            const isExpanded = !collapsedIds.has(group.locationId);
            return (
              <div
                key={group.locationId}
                data-testid={`location-group-${group.locationId}`}
                className="overflow-hidden rounded-lg border border-border bg-card shadow-card"
              >
                <button
                  type="button"
                  onClick={() => toggleGroup(group.locationId)}
                  aria-expanded={isExpanded}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {isExpanded ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                    )}

                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
                      <MapPin className="h-4 w-4" aria-hidden="true" />
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-foreground">
                          {group.name}
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {group.locationCode}
                        </span>
                        {group.typeName && (
                          <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            {group.typeName}
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {group.pathLabel}
                      </div>
                    </div>
                  </div>

                  <span className="shrink-0 rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-foreground">
                    {group.items.length}{' '}
                    {isPaginated ? 'on page' : group.items.length === 1 ? 'asset' : 'assets'}
                  </span>
                </button>

                {isExpanded && (
                  <div className="divide-y divide-border/70 border-t border-border bg-background/40">
                    {group.items.map(renderAssetRow)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Assets Without Location Section */}
      {unassignedAssets.length > 0 && (
        <div
          data-testid="location-group-unassigned"
          className="overflow-hidden rounded-lg border border-border bg-card shadow-card"
        >
          <button
            type="button"
            onClick={() => setUnassignedCollapsed((prev) => !prev)}
            aria-expanded={!unassignedCollapsed}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex min-w-0 items-center gap-3">
              {!unassignedCollapsed ? (
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              )}

              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-warning/30 bg-warning/10 text-warning">
                <MapPinOff className="h-4 w-4" aria-hidden="true" />
              </div>

              <div>
                <div className="text-sm font-semibold text-foreground">Assets Without Location</div>
                <div className="text-[11px] text-muted-foreground">
                  Assets where no physical location is currently assigned
                </div>
              </div>
            </div>

            <span className="shrink-0 rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-foreground">
              {unassignedAssets.length}{' '}
              {isPaginated ? 'on page' : unassignedAssets.length === 1 ? 'asset' : 'assets'}
            </span>
          </button>

          {!unassignedCollapsed && (
            <div className="divide-y divide-border/70 border-t border-border bg-background/40">
              {unassignedAssets.map(renderAssetRow)}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

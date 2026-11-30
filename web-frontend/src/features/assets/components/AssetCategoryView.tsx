/**
 * Category View (Display Mode 3): Groups currently loaded assets by customer-defined Category
 * plus an explicit Unassigned group for assets with category === null.
 * Distinguishes loaded page counts from total matching counts when paginated.
 */

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  MapPin,
  MapPinOff,
  Tag,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  AssetArchivedBadge,
  AssetCriticalityBadge,
  AssetLevelBadge,
  AssetStatusBadge,
} from '@/features/assets/components/AssetStatusBadge';
import { groupAssetsByCategory } from '@/features/assets/utils/asset-view.utils';
import type { AssetCategory, AssetListItem } from '@/features/assets/types/asset.types';

export interface AssetCategoryViewProps {
  items: AssetListItem[];
  totalMatching: number;
  categories: AssetCategory[];
  selectedIds: Set<string>;
  onToggleSelect: (assetId: string) => void;
  onInspectAsset: (asset: AssetListItem) => void;
}

export const AssetCategoryView: React.FC<AssetCategoryViewProps> = ({
  items,
  totalMatching,
  categories,
  selectedIds,
  onToggleSelect,
  onInspectAsset,
}) => {
  const groups = useMemo(() => groupAssetsByCategory(items, categories), [items, categories]);

  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(() => new Set());
  const isPaginated = totalMatching > items.length;

  const toggleGroup = (key: string) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const expandAll = () => setCollapsedKeys(new Set());
  const collapseAll = () => setCollapsedKeys(new Set(groups.map((g) => g.key)));

  return (
    <div className="space-y-3" data-testid="asset-category-view">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-sm font-semibold text-foreground">Asset Categories</h2>
          <p className="text-xs text-muted-foreground">
            {isPaginated
              ? `Grouped view of ${items.length} loaded assets on this page (${totalMatching.toLocaleString()} total matching assets).`
              : 'Assets organized by customer-defined category.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={expandAll}
            leftIcon={<ChevronsUpDown className="h-3.5 w-3.5" />}
            data-testid="category-expand-all-btn"
          >
            Expand All
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={collapseAll}
            leftIcon={<ChevronsDownUp className="h-3.5 w-3.5" />}
            data-testid="category-collapse-all-btn"
          >
            Collapse All
          </Button>
        </div>
      </div>

      <div className="space-y-2.5">
        {groups.map((group) => {
          const isExpanded = !collapsedKeys.has(group.key);
          const activeCount = group.items.filter((a) => a.status === 'ACTIVE').length;

          return (
            <div
              key={group.key}
              data-testid={`category-group-${group.key}`}
              className="overflow-hidden rounded-lg border border-border bg-card shadow-card"
            >
              <button
                type="button"
                onClick={() => toggleGroup(group.key)}
                aria-expanded={isExpanded}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {isExpanded ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}

                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${
                      group.isUnassigned
                        ? 'border-warning/30 bg-warning/10 text-warning'
                        : 'border-primary/20 bg-primary/10 text-primary'
                    }`}
                  >
                    {group.isUnassigned ? (
                      <AlertCircle className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Tag className="h-4 w-4" aria-hidden="true" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-foreground">
                        {group.name}
                      </span>
                      {group.isUnassigned && (
                        <span className="text-xs text-muted-foreground">
                          (Assets without category)
                        </span>
                      )}
                    </div>
                    {group.description && !group.isUnassigned && (
                      <div className="truncate text-[11px] text-muted-foreground">
                        {group.description}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2 text-xs">
                  <span className="rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-foreground">
                    {group.items.length}{' '}
                    {isPaginated ? 'on page' : group.items.length === 1 ? 'asset' : 'assets'}
                  </span>
                  <span className="hidden font-mono text-[11px] tabular-nums text-muted-foreground sm:inline">
                    {activeCount} active
                  </span>
                </div>
              </button>

              {isExpanded && (
                <div className="divide-y divide-border/70 border-t border-border bg-background/40">
                  {group.items.map((asset) => {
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
                              {asset.location ? (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="h-3 w-3" />
                                  {asset.location.name}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1">
                                  <MapPinOff className="h-3 w-3" />
                                  No Location
                                </span>
                              )}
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
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

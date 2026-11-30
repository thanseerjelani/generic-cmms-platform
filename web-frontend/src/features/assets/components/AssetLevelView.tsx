/**
 * Asset Level View (Display Mode 4): Groups assets strictly by their stored Asset Level attribute
 * across the 7 approved V1 levels (Unassigned, Component, Equipment, Station, Line, Area, Plant).
 * Does NOT infer Asset Level from parent-child hierarchy or impose a fixed level tree.
 */

import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Layers,
  MapPin,
  MapPinOff,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  AssetArchivedBadge,
  AssetCriticalityBadge,
  AssetStatusBadge,
} from '@/features/assets/components/AssetStatusBadge';
import { groupAssetsByLevel } from '@/features/assets/utils/asset-view.utils';
import type { AssetListItem } from '@/features/assets/types/asset.types';

export interface AssetLevelViewProps {
  items: AssetListItem[];
  totalMatching: number;
  selectedIds: Set<string>;
  onToggleSelect: (assetId: string) => void;
  onInspectAsset: (asset: AssetListItem) => void;
}

export const AssetLevelView: React.FC<AssetLevelViewProps> = ({
  items,
  totalMatching,
  selectedIds,
  onToggleSelect,
  onInspectAsset,
}) => {
  const groups = useMemo(() => groupAssetsByLevel(items), [items]);
  const [collapsedLevels, setCollapsedLevels] = useState<Set<string>>(() => new Set());
  const isPaginated = totalMatching > items.length;

  const toggleLevel = (level: string) => {
    setCollapsedLevels((prev) => {
      const next = new Set(prev);
      if (next.has(level)) {
        next.delete(level);
      } else {
        next.add(level);
      }
      return next;
    });
  };

  const expandAll = () => setCollapsedLevels(new Set());
  const collapseAll = () => setCollapsedLevels(new Set(groups.map((g) => g.level)));

  return (
    <div className="space-y-3" data-testid="asset-level-view">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-sm font-semibold text-foreground">Asset Levels</h2>
          <p className="text-xs text-muted-foreground">
            {isPaginated
              ? `Grouped by stored Asset Level for ${items.length} loaded assets on this page (${totalMatching.toLocaleString()} total matching). Independent of parent-child hierarchy.`
              : 'Assets grouped by stored Asset Level attribute (independent of parent-child hierarchy).'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={expandAll}
            leftIcon={<ChevronsUpDown className="h-3.5 w-3.5" />}
            data-testid="level-expand-all-btn"
          >
            Expand All
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={collapseAll}
            leftIcon={<ChevronsDownUp className="h-3.5 w-3.5" />}
            data-testid="level-collapse-all-btn"
          >
            Collapse All
          </Button>
        </div>
      </div>

      <div className="space-y-2.5">
        {groups.map((group) => {
          const isExpanded = !collapsedLevels.has(group.level);
          const hasItems = group.items.length > 0;

          return (
            <div
              key={group.level}
              data-testid={`level-group-${group.level}`}
              className="overflow-hidden rounded-lg border border-border bg-card shadow-card"
            >
              <button
                type="button"
                onClick={() => toggleLevel(group.level)}
                aria-expanded={isExpanded}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {isExpanded ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}

                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/50 text-foreground">
                    <Layers className="h-4 w-4" aria-hidden="true" />
                  </div>

                  <div>
                    <div className="text-sm font-semibold text-foreground">{group.label}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">{group.level}</div>
                  </div>
                </div>

                <span className="rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-foreground">
                  {group.items.length}{' '}
                  {isPaginated ? 'on page' : group.items.length === 1 ? 'asset' : 'assets'}
                </span>
              </button>

              {isExpanded && (
                <div className="border-t border-border bg-background/40">
                  {!hasItems ? (
                    <div className="px-4 py-3 text-xs text-muted-foreground">
                      No matching assets in {group.label} on this page.
                    </div>
                  ) : (
                    <div className="divide-y divide-border/70">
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
                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                                  <span className="font-mono tabular-nums">{asset.asset_code}</span>
                                  <span>·</span>
                                  <span>{asset.category ? asset.category.name : 'Unassigned'}</span>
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
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/**
 * Context-aware Empty State component for Asset Master.
 */

import React from 'react';
import { Archive, Boxes, MapPinOff, Plus, RotateCcw, SearchX } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { AssetArchiveTab, AssetLocationSelection } from '@/features/assets/types/asset.types';

export interface AssetEmptyStateProps {
  archiveTab: AssetArchiveTab;
  hasOrdinaryFilters: boolean;
  locationSelection: AssetLocationSelection;
  canCreateAsset: boolean;
  onClearOrdinaryFilters: () => void;
  onClearLocation: () => void;
  onSwitchToCurrent: () => void;
  onAddAssetClick: () => void;
}

export const AssetEmptyState: React.FC<AssetEmptyStateProps> = ({
  archiveTab,
  hasOrdinaryFilters,
  locationSelection,
  canCreateAsset,
  onClearOrdinaryFilters,
  onClearLocation,
  onSwitchToCurrent,
  onAddAssetClick,
}) => {
  const isUnassignedLocation = locationSelection.mode === 'unassigned';
  const hasLocationFilter = locationSelection.mode !== 'all';
  const isFiltered = hasOrdinaryFilters || hasLocationFilter;

  let Icon = Boxes;
  let title = 'No assets registered yet';
  let description =
    'Your enterprise asset register has no matching records. Add an asset to begin tracking lifecycle and maintenance data.';

  if (archiveTab === 'archived' && !isFiltered) {
    Icon = Archive;
    title = 'No archived assets';
    description =
      'Soft-archived assets will appear here while preserving their historical operational status and relationships.';
  } else if (isUnassignedLocation) {
    Icon = MapPinOff;
    title = 'No unassigned-location assets found';
    description =
      'No authorized assets without a physical location match your current criteria. Note that users with restricted location scope cannot view unassigned-location assets.';
  } else if (isFiltered) {
    Icon = SearchX;
    title = 'No matching assets found';
    description =
      'Try adjusting your search keywords, filter criteria, or physical location scope.';
  }

  return (
    <div
      className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card px-6 py-12 text-center shadow-card"
      data-testid="asset-empty-state"
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-border bg-muted/60 text-muted-foreground">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </div>

      <h3 className="font-display text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">{description}</p>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        {hasOrdinaryFilters && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClearOrdinaryFilters}
            leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
          >
            Clear Filters
          </Button>
        )}

        {hasLocationFilter && (
          <Button type="button" variant="outline" size="sm" onClick={onClearLocation}>
            Reset Location Scope
          </Button>
        )}

        {archiveTab === 'archived' && !isFiltered && (
          <Button type="button" variant="outline" size="sm" onClick={onSwitchToCurrent}>
            View Current Assets
          </Button>
        )}

        {!isFiltered && archiveTab === 'current' && canCreateAsset && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={onAddAssetClick}
            leftIcon={<Plus className="h-3.5 w-3.5" />}
          >
            Add Asset
          </Button>
        )}
      </div>
    </div>
  );
};

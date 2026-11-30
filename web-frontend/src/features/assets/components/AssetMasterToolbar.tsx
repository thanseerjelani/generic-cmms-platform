/**
 * Top Action Toolbar for Asset Master.
 * Provides: Refresh, Global Location Filter, Selected count indicator, Export (AM-4D),
 * Bulk Upload (AM-4D), and Add Asset (AM-4B, gated by assets.create).
 */

import React from 'react';
import { CheckSquare, Download, Plus, RefreshCw, Upload } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { AssetLocationFilter } from '@/features/assets/components/AssetLocationFilter';
import type { AssetLocationSelection } from '@/features/assets/types/asset.types';
import type { LocationTreeNode } from '@/features/locations/types/location.types';

export interface AssetMasterToolbarProps {
  isRefreshing: boolean;
  onRefresh: () => void;
  locationTree: LocationTreeNode[] | undefined;
  isTreeLoading: boolean;
  isTreeError: boolean;
  canReadLocations: boolean;
  locationSelection: AssetLocationSelection;
  includeDescendantLocations: boolean;
  onSelectLocation: (selection: AssetLocationSelection) => void;
  onToggleDescendantLocations: (include: boolean) => void;
  onClearLocation: () => void;
  selectedCount: number;
  onClearSelection: () => void;
  canExportAssets: boolean;
  canCreateAsset: boolean;
  onAddAssetClick: () => void;
  onExportClick: () => void;
  onBulkUploadClick: () => void;
}

export const AssetMasterToolbar: React.FC<AssetMasterToolbarProps> = ({
  isRefreshing,
  onRefresh,
  locationTree,
  isTreeLoading,
  isTreeError,
  canReadLocations,
  locationSelection,
  includeDescendantLocations,
  onSelectLocation,
  onToggleDescendantLocations,
  onClearLocation,
  selectedCount,
  onClearSelection,
  canExportAssets,
  canCreateAsset,
  onAddAssetClick,
  onExportClick,
  onBulkUploadClick,
}) => {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onRefresh}
        isLoading={isRefreshing}
        leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
        title="Refresh asset list and summary counts"
        data-testid="refresh-assets-btn"
      >
        Refresh
      </Button>

      <AssetLocationFilter
        locationTree={locationTree}
        isTreeLoading={isTreeLoading}
        isTreeError={isTreeError}
        canReadLocations={canReadLocations}
        selection={locationSelection}
        includeDescendants={includeDescendantLocations}
        onSelect={onSelectLocation}
        onToggleDescendants={onToggleDescendantLocations}
        onClear={onClearLocation}
      />

      {selectedCount > 0 && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onClearSelection}
          leftIcon={<CheckSquare className="h-3.5 w-3.5 text-primary" />}
          title="Clear selected assets"
          data-testid="toolbar-selected-btn"
        >
          <span className="font-mono tabular-nums">Selected ({selectedCount})</span>
        </Button>
      )}

      {canExportAssets && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onExportClick}
          leftIcon={<Download className="h-3.5 w-3.5" />}
          title="Export assets to CSV, Excel, or PDF"
          data-testid="export-assets-btn"
        >
          Export
        </Button>
      )}

      {canCreateAsset && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onBulkUploadClick}
          leftIcon={<Upload className="h-3.5 w-3.5" />}
          title="Bulk upload assets from CSV or Excel"
          data-testid="bulk-upload-assets-btn"
        >
          Bulk Upload
        </Button>
      )}

      {canCreateAsset && (
        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={onAddAssetClick}
          leftIcon={<Plus className="h-3.5 w-3.5" />}
          data-testid="add-asset-btn"
        >
          Add Asset
        </Button>
      )}
    </div>
  );
};

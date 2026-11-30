/**
 * Expandable V1 Filter Panel & Active Filter Indicators for Asset Master.
 * Strictly supports approved V1 filters (no deferred Production/Bottleneck/Critical Path/IoT/Date filters).
 * Keeps Global Location filter independent from Clear All ordinary filters.
 */

import React from 'react';
import {
  AlertTriangle,
  Building2,
  Factory,
  GitBranch,
  Layers,
  MapPin,
  MapPinOff,
  RotateCcw,
  Tag,
  Activity,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  ASSET_LEVEL_OPTIONS,
  ASSET_STATUS_OPTIONS,
  CRITICALITY_OPTIONS,
} from '@/features/assets/utils/asset-view.utils';
import type {
  AssetCategory,
  AssetLevel,
  AssetLocationSelection,
  AssetStatus,
  CriticalityRating,
} from '@/features/assets/types/asset.types';
import type { Department } from '@/types/api';

export interface AssetFiltersProps {
  isOpen: boolean;
  categories: AssetCategory[];
  isCategoriesLoading: boolean;
  departments: Department[];
  canReadDepartments: boolean;
  categoryFilter: string;
  onCategoryChange: (value: string) => void;
  assetLevel: AssetLevel | '';
  onAssetLevelChange: (value: AssetLevel | '') => void;
  status: AssetStatus | '';
  onStatusChange: (value: AssetStatus | '') => void;
  criticality: CriticalityRating | '';
  onCriticalityChange: (value: CriticalityRating | '') => void;
  departmentId: string;
  onDepartmentChange: (value: string) => void;
  manufacturerInput: string;
  onManufacturerChange: (value: string) => void;
  parentAssetIdInput: string;
  onParentAssetIdChange: (value: string) => void;
  hasInvalidParentAssetId: boolean;
  activeOrdinaryFilterCount: number;
  onClearOrdinaryFilters: () => void;
  locationSelection: AssetLocationSelection;
  selectedLocationName: string | null;
  includeDescendantLocations: boolean;
  onClearLocation: () => void;
}

export const AssetFilters: React.FC<AssetFiltersProps> = ({
  isOpen,
  categories,
  isCategoriesLoading,
  departments,
  canReadDepartments,
  categoryFilter,
  onCategoryChange,
  assetLevel,
  onAssetLevelChange,
  status,
  onStatusChange,
  criticality,
  onCriticalityChange,
  departmentId,
  onDepartmentChange,
  manufacturerInput,
  onManufacturerChange,
  parentAssetIdInput,
  onParentAssetIdChange,
  hasInvalidParentAssetId,
  activeOrdinaryFilterCount,
  onClearOrdinaryFilters,
  locationSelection,
  selectedLocationName,
  includeDescendantLocations,
  onClearLocation,
}) => {
  const showActiveBar = activeOrdinaryFilterCount > 0 || locationSelection.mode !== 'all';

  return (
    <div className="space-y-3">
      {isOpen && (
        <div
          data-testid="asset-filter-panel"
          className="mt-3 animate-fade-in-fast space-y-3 border-t border-border pt-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {/* Asset Category */}
            <div className="space-y-1">
              <label
                htmlFor="filter-category"
                className="flex items-center gap-1.5 text-xs font-medium text-foreground"
              >
                <Tag className="h-3.5 w-3.5 text-muted-foreground" />
                Asset Category
              </label>
              <select
                id="filter-category"
                value={categoryFilter}
                onChange={(e) => onCategoryChange(e.target.value)}
                disabled={isCategoriesLoading}
                data-testid="filter-category-select"
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">All categories</option>
                <option value="UNASSIGNED">Unassigned</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Asset Level */}
            <div className="space-y-1">
              <label
                htmlFor="filter-level"
                className="flex items-center gap-1.5 text-xs font-medium text-foreground"
              >
                <Layers className="h-3.5 w-3.5 text-muted-foreground" />
                Asset Level
              </label>
              <select
                id="filter-level"
                value={assetLevel}
                onChange={(e) => onAssetLevelChange(e.target.value as AssetLevel | '')}
                data-testid="filter-level-select"
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">All levels</option>
                {ASSET_LEVEL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Operational Status */}
            <div className="space-y-1">
              <label
                htmlFor="filter-status"
                className="flex items-center gap-1.5 text-xs font-medium text-foreground"
              >
                <Activity className="h-3.5 w-3.5 text-muted-foreground" />
                Status
              </label>
              <select
                id="filter-status"
                value={status}
                onChange={(e) => onStatusChange(e.target.value as AssetStatus | '')}
                data-testid="filter-status-select"
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">All statuses</option>
                {ASSET_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Criticality */}
            <div className="space-y-1">
              <label
                htmlFor="filter-criticality"
                className="flex items-center gap-1.5 text-xs font-medium text-foreground"
              >
                <AlertTriangle className="h-3.5 w-3.5 text-muted-foreground" />
                Criticality
              </label>
              <select
                id="filter-criticality"
                value={criticality}
                onChange={(e) => onCriticalityChange(e.target.value as CriticalityRating | '')}
                data-testid="filter-criticality-select"
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">All criticality levels</option>
                {CRITICALITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Manufacturer */}
            <div className="space-y-1">
              <label
                htmlFor="filter-manufacturer"
                className="flex items-center gap-1.5 text-xs font-medium text-foreground"
              >
                <Factory className="h-3.5 w-3.5 text-muted-foreground" />
                Manufacturer
              </label>
              <input
                id="filter-manufacturer"
                type="text"
                value={manufacturerInput}
                onChange={(e) => onManufacturerChange(e.target.value)}
                placeholder="e.g. Siemens, ABB..."
                data-testid="filter-manufacturer-input"
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            {/* Department */}
            {canReadDepartments && (
              <div className="space-y-1">
                <label
                  htmlFor="filter-department"
                  className="flex items-center gap-1.5 text-xs font-medium text-foreground"
                >
                  <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                  Department
                </label>
                <select
                  id="filter-department"
                  value={departmentId}
                  onChange={(e) => onDepartmentChange(e.target.value)}
                  data-testid="filter-department-select"
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">All departments</option>
                  {departments.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Parent Asset UUID */}
            <div className="space-y-1">
              <label
                htmlFor="filter-parent-asset"
                className="flex items-center gap-1.5 text-xs font-medium text-foreground"
              >
                <GitBranch className="h-3.5 w-3.5 text-muted-foreground" />
                Parent Asset ID
              </label>
              <input
                id="filter-parent-asset"
                type="text"
                value={parentAssetIdInput}
                onChange={(e) => onParentAssetIdChange(e.target.value)}
                placeholder="Parent Asset UUID..."
                data-testid="filter-parent-asset-input"
                className={`h-9 w-full rounded-md border bg-background px-2.5 font-mono text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  hasInvalidParentAssetId ? 'border-warning' : 'border-input'
                }`}
              />
              {hasInvalidParentAssetId && (
                <p className="text-[10px] text-warning">
                  Enter a complete valid UUID to filter by parent asset.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-border/60 pt-2">
            <span className="text-[11px] text-muted-foreground">
              Filters apply server-side across both Asset Master list and Summary cards.
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={activeOrdinaryFilterCount === 0}
              onClick={onClearOrdinaryFilters}
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              data-testid="clear-all-filters-btn"
            >
              Clear All Filters
            </Button>
          </div>
        </div>
      )}

      {/* Active filter indicator strip */}
      {showActiveBar && (
        <div
          className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2 text-xs"
          data-testid="active-filters-strip"
        >
          <span className="text-[11px] font-medium text-muted-foreground">Active scope:</span>

          {locationSelection.mode === 'location' && (
            <span
              className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
              data-testid="active-location-chip"
            >
              <MapPin className="h-3 w-3" />
              <span>
                Location: {selectedLocationName ?? locationSelection.locationId}
                {includeDescendantLocations ? ' (+ descendants)' : ' (exact)'}
              </span>
              <button
                type="button"
                onClick={onClearLocation}
                aria-label="Remove location scope"
                className="rounded p-0.5 hover:bg-primary/20"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {locationSelection.mode === 'unassigned' && (
            <span
              className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
              data-testid="active-location-chip"
            >
              <MapPinOff className="h-3 w-3" />
              <span>Location: No Location</span>
              <button
                type="button"
                onClick={onClearLocation}
                aria-label="Remove no location scope"
                className="rounded p-0.5 hover:bg-primary/20"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {activeOrdinaryFilterCount > 0 && (
            <button
              type="button"
              onClick={onClearOrdinaryFilters}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] text-foreground hover:bg-muted"
              data-testid="strip-clear-filters-btn"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Clear filters ({activeOrdinaryFilterCount})</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

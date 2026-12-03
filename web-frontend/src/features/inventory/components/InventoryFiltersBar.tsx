/**
 * Search bar and expandable filter panel for Parts Inventory catalogue.
 */

import React from 'react';
import { Filter, RotateCcw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  INVENTORY_TYPE_OPTIONS,
  MATERIAL_TYPE_OPTIONS,
  STOCK_STATUS_OPTIONS,
  type InventoryFilterState,
} from '@/features/inventory/utils/inventory.utils';
import type {
  InventoryType,
  MaterialCategory,
  MaterialType,
  StockStatus,
} from '@/features/inventory/types/inventory.types';

export interface InventoryFiltersBarProps {
  filters: InventoryFilterState;
  categories: MaterialCategory[];
  filtersOpen: boolean;
  onToggleFilters: () => void;
  onChangeFilter: <K extends keyof InventoryFilterState>(
    key: K,
    value: InventoryFilterState[K]
  ) => void;
  onClearFilters: () => void;
}

export const InventoryFiltersBar: React.FC<InventoryFiltersBarProps> = ({
  filters,
  categories,
  filtersOpen,
  onToggleFilters,
  onChangeFilter,
  onClearFilters,
}) => {
  const activeFilterCount = [
    filters.category_id,
    filters.material_type,
    filters.inventory_type,
    filters.is_active,
    filters.is_critical,
    filters.is_hazardous,
    filters.stock_status,
  ].filter(Boolean).length;

  const hasAnyFilter = Boolean(filters.search.trim()) || activeFilterCount > 0;

  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-3.5 shadow-card">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => onChangeFilter('search', e.target.value)}
            placeholder="Search by Material Code or Material Name..."
            aria-label="Search materials"
            data-testid="inventory-search-input"
            className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-8 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {filters.search && (
            <button
              type="button"
              onClick={() => onChangeFilter('search', '')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant={filtersOpen || activeFilterCount > 0 ? 'secondary' : 'outline'}
            size="sm"
            onClick={onToggleFilters}
            leftIcon={<Filter className="h-3.5 w-3.5" />}
            data-testid="inventory-toggle-filters-btn"
          >
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </Button>
          {hasAnyFilter && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClearFilters}
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              data-testid="inventory-clear-filters-btn"
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      {filtersOpen && (
        <div
          className="grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2 lg:grid-cols-4"
          data-testid="inventory-filters-panel"
        >
          <div className="space-y-1">
            <label
              htmlFor="inv-filter-category"
              className="block text-xs font-medium text-muted-foreground"
            >
              Material Category
            </label>
            <select
              id="inv-filter-category"
              value={filters.category_id}
              onChange={(e) => onChangeFilter('category_id', e.target.value)}
              data-testid="filter-category-select"
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">All Categories</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                  {!cat.is_active ? ' (Inactive)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="inv-filter-material-type"
              className="block text-xs font-medium text-muted-foreground"
            >
              Material Type
            </label>
            <select
              id="inv-filter-material-type"
              value={filters.material_type}
              onChange={(e) =>
                onChangeFilter('material_type', e.target.value as MaterialType | '')
              }
              data-testid="filter-material-type-select"
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">All Types</option>
              {MATERIAL_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="inv-filter-inventory-type"
              className="block text-xs font-medium text-muted-foreground"
            >
              Inventory Type
            </label>
            <select
              id="inv-filter-inventory-type"
              value={filters.inventory_type}
              onChange={(e) =>
                onChangeFilter('inventory_type', e.target.value as InventoryType | '')
              }
              data-testid="filter-inventory-type-select"
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">All (Internal &amp; External)</option>
              {INVENTORY_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="inv-filter-stock-status"
              className="block text-xs font-medium text-muted-foreground"
            >
              Stock Status
            </label>
            <select
              id="inv-filter-stock-status"
              value={filters.stock_status}
              onChange={(e) =>
                onChangeFilter('stock_status', e.target.value as StockStatus | '')
              }
              data-testid="filter-stock-status-select"
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">All Stock Statuses</option>
              {STOCK_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="inv-filter-active"
              className="block text-xs font-medium text-muted-foreground"
            >
              Record Status
            </label>
            <select
              id="inv-filter-active"
              value={filters.is_active}
              onChange={(e) =>
                onChangeFilter('is_active', e.target.value as '' | 'true' | 'false')
              }
              data-testid="filter-active-select"
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">All (Active &amp; Inactive)</option>
              <option value="true">Active Only</option>
              <option value="false">Inactive Only</option>
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="inv-filter-critical"
              className="block text-xs font-medium text-muted-foreground"
            >
              Criticality
            </label>
            <select
              id="inv-filter-critical"
              value={filters.is_critical}
              onChange={(e) =>
                onChangeFilter('is_critical', e.target.value as '' | 'true' | 'false')
              }
              data-testid="filter-critical-select"
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Any Criticality</option>
              <option value="true">Critical Only</option>
              <option value="false">Non-Critical Only</option>
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="inv-filter-hazardous"
              className="block text-xs font-medium text-muted-foreground"
            >
              Hazard Flag
            </label>
            <select
              id="inv-filter-hazardous"
              value={filters.is_hazardous}
              onChange={(e) =>
                onChangeFilter('is_hazardous', e.target.value as '' | 'true' | 'false')
              }
              data-testid="filter-hazardous-select"
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Any Hazard Flag</option>
              <option value="true">Hazardous Only</option>
              <option value="false">Non-Hazardous Only</option>
            </select>
          </div>
        </div>
      )}
    </div>
  );
};

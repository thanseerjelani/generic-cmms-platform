/**
 * Filter bar for Location Explorer:
 * - Debounced search input
 * - Status filter (ACTIVE, INACTIVE, ARCHIVED)
 * - Dynamic Location Type filter from useLocationTypesQuery catalogue
 * - Clear filters button
 */

import React from 'react';
import { RotateCcw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { LocationStatus, LocationType } from '@/features/locations/types/location.types';

export interface LocationFilterBarProps {
  searchInput: string;
  onSearchChange: (value: string) => void;
  status: LocationStatus | '';
  onStatusChange: (status: LocationStatus | '') => void;
  typeCode: string;
  onTypeCodeChange: (typeCode: string) => void;
  locationTypes: LocationType[] | undefined;
  isLoadingTypes?: boolean;
  onReset: () => void;
  hasActiveFilters: boolean;
  className?: string;
}

export const LocationFilterBar: React.FC<LocationFilterBarProps> = ({
  searchInput,
  onSearchChange,
  status,
  onStatusChange,
  typeCode,
  onTypeCodeChange,
  locationTypes,
  isLoadingTypes,
  onReset,
  hasActiveFilters,
  className = '',
}) => {
  return (
    <div
      className={`flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-md border border-border bg-card p-2.5 text-xs ${className}`}
    >
      <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
        {/* Search Input */}
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            id="location-search-input"
            aria-label="Search locations by name or code"
            placeholder="Search by location name or code..."
            value={searchInput}
            onChange={(e) => onSearchChange(e.target.value)}
            className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-8 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search input"
              className="absolute right-2 top-2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Status Filter */}
        <div className="w-full sm:w-auto">
          <select
            id="location-status-filter"
            aria-label="Filter locations by status"
            value={status}
            onChange={(e) => onStatusChange(e.target.value as LocationStatus | '')}
            className="h-9 w-full sm:w-36 rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
            <option value="ARCHIVED">Archived</option>
          </select>
        </div>

        {/* Location Type Filter */}
        <div className="w-full sm:w-auto">
          <select
            id="location-type-filter"
            aria-label="Filter locations by type"
            value={typeCode}
            onChange={(e) => onTypeCodeChange(e.target.value)}
            disabled={isLoadingTypes}
            className="h-9 w-full sm:w-44 rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <option value="">All Location Types</option>
            {locationTypes?.map((t) => (
              <option key={t.id} value={t.code}>
                {t.name} ({t.code})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Clear Filters CTA */}
      {hasActiveFilters && (
        <div className="flex items-center justify-end sm:justify-start">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onReset}
            className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground"
            leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
          >
            Reset Filters
          </Button>
        </div>
      )}
    </div>
  );
};

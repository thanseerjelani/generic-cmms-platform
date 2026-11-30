/**
 * Search Bar with debounce support, clear action, Search submit trigger, and Filters toggle.
 */

import React from 'react';
import { Loader2, Search, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export interface AssetSearchBarProps {
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  onSearchSubmit: () => void;
  onClearSearch: () => void;
  isSearching: boolean;
  filtersOpen: boolean;
  onToggleFilters: () => void;
  activeFilterCount: number;
}

export const AssetSearchBar: React.FC<AssetSearchBarProps> = ({
  searchInput,
  onSearchInputChange,
  onSearchSubmit,
  onClearSearch,
  isSearching,
  filtersOpen,
  onToggleFilters,
  activeFilterCount,
}) => {
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearchSubmit();
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center"
    >
      <div className="relative flex-1">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          type="text"
          value={searchInput}
          onChange={(e) => onSearchInputChange(e.target.value)}
          placeholder="Search assets by name, code, description, manufacturer, model, or serial..."
          aria-label="Search assets"
          data-testid="asset-search-input"
          className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-14 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
          {isSearching && (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-label="Searching" />
          )}
          {searchInput.length > 0 && (
            <button
              type="button"
              onClick={onClearSearch}
              aria-label="Clear search"
              data-testid="clear-search-btn"
              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Button
          type="submit"
          variant="primary"
          size="sm"
          className="h-9 px-4"
          leftIcon={<Search className="h-3.5 w-3.5" />}
          data-testid="asset-search-submit-btn"
        >
          Search
        </Button>

        <Button
          type="button"
          variant={filtersOpen || activeFilterCount > 0 ? 'secondary' : 'outline'}
          size="sm"
          className="h-9 px-3.5"
          onClick={onToggleFilters}
          aria-expanded={filtersOpen}
          leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
          data-testid="toggle-filters-btn"
        >
          <span>Filters</span>
          {activeFilterCount > 0 && (
            <span
              className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground"
              data-testid="active-filter-count-badge"
            >
              {activeFilterCount}
            </span>
          )}
        </Button>
      </div>
    </form>
  );
};

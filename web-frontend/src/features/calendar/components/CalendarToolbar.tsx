/**
 * Search bar, Filters toggle, and interactive Category Legend bar.
 * Clicking a legend category toggles filtering for that event type.
 */

import React from 'react';
import { Layers, Search, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { CalendarEventCategory } from '@/features/calendar/types/calendar.types';
import { CALENDAR_CATEGORY_LIST } from '@/features/calendar/utils/calendar-theme.utils';

export interface CalendarToolbarProps {
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  onClearSearch: () => void;
  filtersOpen: boolean;
  onToggleFilters: () => void;
  activeFilterCount: number;
  selectedCategories: CalendarEventCategory[];
  categoryCounts: Record<CalendarEventCategory, number>;
  totalEventCount: number;
  onToggleCategory: (category: CalendarEventCategory) => void;
  onClearCategories: () => void;
}

export const CalendarToolbar: React.FC<CalendarToolbarProps> = ({
  searchInput,
  onSearchInputChange,
  onClearSearch,
  filtersOpen,
  onToggleFilters,
  activeFilterCount,
  selectedCategories,
  categoryCounts,
  totalEventCount,
  onToggleCategory,
  onClearCategories,
}) => {
  const isAllSelected = selectedCategories.length === 0;

  return (
    <div className="space-y-3">
      {/* Search + Filters trigger */}
      <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => onSearchInputChange(e.target.value)}
            placeholder="Search events by title, code, asset, location, or assignee..."
            aria-label="Search calendar events"
            data-testid="calendar-search-input"
            className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-9 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {searchInput.length > 0 && (
            <button
              type="button"
              onClick={onClearSearch}
              aria-label="Clear search"
              data-testid="calendar-clear-search-btn"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <Button
          type="button"
          variant={filtersOpen || activeFilterCount > 0 ? 'secondary' : 'outline'}
          size="sm"
          className="h-9 px-3.5 shrink-0"
          onClick={onToggleFilters}
          aria-expanded={filtersOpen}
          leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
          data-testid="calendar-toggle-filters-btn"
        >
          <span>Filters</span>
          {activeFilterCount > 0 && (
            <span
              className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground"
              data-testid="calendar-active-filter-badge"
            >
              {activeFilterCount}
            </span>
          )}
        </Button>
      </div>

      {/* Exclusive Legend Tabs row */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground mr-1">View:</span>
        <button
          type="button"
          onClick={onClearCategories}
          aria-pressed={isAllSelected}
          data-testid="legend-filter-ALL"
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all ${
            isAllSelected
              ? 'border-primary bg-primary text-primary-foreground shadow-sm'
              : 'border-border bg-card text-foreground hover:bg-muted/60'
          }`}
        >
          <Layers className="h-3 w-3" aria-hidden="true" />
          <span>All Events</span>
          <span className="font-mono text-[10px] opacity-80 tabular-nums">({totalEventCount})</span>
        </button>

        {CALENDAR_CATEGORY_LIST.map((cat) => {
          const isSelected = selectedCategories.includes(cat.value);
          const count = categoryCounts[cat.value] ?? 0;
          return (
            <button
              key={cat.value}
              type="button"
              onClick={() => onToggleCategory(cat.value)}
              aria-pressed={isSelected}
              data-testid={`legend-filter-${cat.value}`}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all ${
                isSelected
                  ? `${cat.badgeClass} ring-1 ring-current shadow-sm`
                  : 'border-border bg-card text-foreground hover:bg-muted/60'
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${cat.dotClass}`} aria-hidden="true" />
              <span>{cat.label}</span>
              <span className="font-mono text-[10px] opacity-75 tabular-nums">({count})</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

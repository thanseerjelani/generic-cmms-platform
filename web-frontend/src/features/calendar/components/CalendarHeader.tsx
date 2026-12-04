/**
 * Top Header & Action Bar for Calendar Overview.
 * Follows the exact visual rhythm of AssetMasterHeader:
 * - Page title + Calendar badge + subtitle
 * - Overdue alerts toggle bell, Refresh, Location filter, Export, and New Event CTA.
 */

import React from 'react';
import { Bell, CalendarDays, Download, Plus, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { LocationTreeNode } from '@/features/locations/types/location.types';
import type { CalendarLocationSelection } from '@/features/calendar/types/calendar.types';
import { CalendarLocationFilter } from './CalendarLocationFilter';

export interface CalendarHeaderProps {
  overdueCount: number;
  overdueOnly: boolean;
  onToggleOverdueOnly: () => void;
  isRefreshing: boolean;
  onRefresh: () => void;
  locationTree: LocationTreeNode[] | undefined;
  isTreeLoading: boolean;
  adHocLocations: string[];
  locationSelection: CalendarLocationSelection;
  includeDescendantLocations: boolean;
  onSelectLocation: (selection: CalendarLocationSelection) => void;
  onToggleDescendantLocations: (include: boolean) => void;
  onClearLocation: () => void;
  onExportClick: () => void;
  onCreateEventClick: () => void;
}

export const CalendarHeader: React.FC<CalendarHeaderProps> = ({
  overdueCount,
  overdueOnly,
  onToggleOverdueOnly,
  isRefreshing,
  onRefresh,
  locationTree,
  isTreeLoading,
  adHocLocations,
  locationSelection,
  includeDescendantLocations,
  onSelectLocation,
  onToggleDescendantLocations,
  onClearLocation,
  onExportClick,
  onCreateEventClick,
}) => {
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            Calendar Overview
          </h1>
          <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
            <CalendarDays className="h-3 w-3" aria-hidden="true" />
            Schedule
          </span>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Manage maintenance schedules, inspections, requests, and work orders.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggleOverdueOnly}
          aria-pressed={overdueOnly}
          title={
            overdueCount > 0
              ? `${overdueCount} overdue item(s) — click to filter overdue only`
              : 'No overdue items'
          }
          data-testid="calendar-overdue-bell-btn"
          className={`relative inline-flex h-8 w-8 items-center justify-center rounded border transition-colors ${
            overdueOnly
              ? 'border-destructive/50 bg-destructive/15 text-destructive'
              : 'border-border bg-card text-foreground hover:bg-muted'
          }`}
        >
          <Bell className="h-3.5 w-3.5" aria-hidden="true" />
          {overdueCount > 0 && (
            <span className="absolute -right-1.5 -top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-destructive px-1 font-mono text-[10px] font-bold text-destructive-foreground">
              {overdueCount}
            </span>
          )}
        </button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRefresh}
          isLoading={isRefreshing}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          data-testid="calendar-refresh-btn"
        >
          Refresh
        </Button>

        <CalendarLocationFilter
          locationTree={locationTree}
          isTreeLoading={isTreeLoading}
          adHocLocations={adHocLocations}
          selection={locationSelection}
          includeDescendants={includeDescendantLocations}
          onSelect={onSelectLocation}
          onToggleDescendants={onToggleDescendantLocations}
          onClear={onClearLocation}
        />

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onExportClick}
          leftIcon={<Download className="h-3.5 w-3.5" />}
          data-testid="calendar-export-btn"
        >
          Export
        </Button>

        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={onCreateEventClick}
          leftIcon={<Plus className="h-3.5 w-3.5" />}
          data-testid="calendar-new-event-btn"
        >
          Schedule Event
        </Button>
      </div>
    </div>
  );
};

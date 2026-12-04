/**
 * Manages Maintenance Calendar view mode, period navigation, search,
 * legend category toggles, expandable filters, and location scope filtering.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LocationTreeNode } from '@/features/locations/types/location.types';
import type {
  CalendarEvent,
  CalendarEventCategory,
  CalendarEventPriority,
  CalendarEventStatus,
  CalendarLocationSelection,
  CalendarViewMode,
} from '@/features/calendar/types/calendar.types';
import {
  getTodayDateKey,
  navigatePeriod,
  parseLocalDate,
} from '@/features/calendar/utils/calendar-date.utils';

function collectDescendantIds(
  nodes: LocationTreeNode[] | undefined,
  targetId: string,
): Set<string> {
  const ids = new Set<string>();
  if (!nodes) return ids;

  const collectAll = (node: LocationTreeNode) => {
    ids.add(node.id);
    for (const child of node.children ?? []) {
      collectAll(child);
    }
  };

  const findAndCollect = (list: LocationTreeNode[]): boolean => {
    for (const node of list) {
      if (node.id === targetId) {
        collectAll(node);
        return true;
      }
      if (node.children?.length && findAndCollect(node.children)) {
        return true;
      }
    }
    return false;
  };

  findAndCollect(nodes);
  if (ids.size === 0) {
    ids.add(targetId);
  }
  return ids;
}

export function useCalendarFilters(locationTree?: LocationTreeNode[]) {
  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categories, setCategories] = useState<CalendarEventCategory[]>([]);
  const [statuses, setStatuses] = useState<CalendarEventStatus[]>([]);
  const [priorities, setPriorities] = useState<CalendarEventPriority[]>([]);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [locationSelection, setLocationSelection] = useState<CalendarLocationSelection>({
    mode: 'all',
  });
  const [includeDescendantLocations, setIncludeDescendantLocations] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim().toLowerCase());
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const goPrev = useCallback(() => {
    setAnchorDate((prev) => navigatePeriod(prev, viewMode, -1));
  }, [viewMode]);

  const goNext = useCallback(() => {
    setAnchorDate((prev) => navigatePeriod(prev, viewMode, 1));
  }, [viewMode]);

  const goToday = useCallback(() => {
    setAnchorDate(new Date());
  }, []);

  const goToDate = useCallback((dateKey: string, nextView?: CalendarViewMode) => {
    setAnchorDate(parseLocalDate(dateKey));
    if (nextView) {
      setViewMode(nextView);
    }
  }, []);

  const toggleCategory = useCallback((category: CalendarEventCategory) => {
    setCategories((prev) => (prev.length === 1 && prev[0] === category ? [] : [category]));
  }, []);

  const toggleStatus = useCallback((status: CalendarEventStatus) => {
    setStatuses((prev) => (prev.length === 1 && prev[0] === status ? [] : [status]));
  }, []);

  const togglePriority = useCallback((priority: CalendarEventPriority) => {
    setPriorities((prev) => (prev.length === 1 && prev[0] === priority ? [] : [priority]));
  }, []);

  const clearCategories = useCallback(() => {
    setCategories([]);
  }, []);

  const clearStatuses = useCallback(() => {
    setStatuses([]);
  }, []);

  const clearPriorities = useCallback(() => {
    setPriorities([]);
  }, []);

  const clearOrdinaryFilters = useCallback(() => {
    setCategories([]);
    setStatuses([]);
    setPriorities([]);
    setOverdueOnly(false);
  }, []);

  const clearAllFilters = useCallback(() => {
    setSearchInput('');
    setDebouncedSearch('');
    setCategories([]);
    setStatuses([]);
    setPriorities([]);
    setOverdueOnly(false);
    setLocationSelection({ mode: 'all' });
  }, []);

  const clearLocation = useCallback(() => {
    setLocationSelection({ mode: 'all' });
  }, []);

  const activeOrdinaryFilterCount = useMemo(() => {
    return (
      categories.length +
      statuses.length +
      priorities.length +
      (overdueOnly ? 1 : 0)
    );
  }, [categories.length, statuses.length, priorities.length, overdueOnly]);

  const matchingLocationIds = useMemo(() => {
    if (locationSelection.mode !== 'location') return null;
    if (!includeDescendantLocations) {
      return new Set([locationSelection.locationId]);
    }
    return collectDescendantIds(locationTree, locationSelection.locationId);
  }, [locationSelection, includeDescendantLocations, locationTree]);

  const filterEvents = useCallback(
    (events: CalendarEvent[], todayKey: string = getTodayDateKey()): CalendarEvent[] => {
      return events.filter((ev) => {
        if (categories.length > 0 && !categories.includes(ev.category)) {
          return false;
        }
        if (statuses.length > 0 && !statuses.includes(ev.status)) {
          return false;
        }
        if (priorities.length > 0 && !priorities.includes(ev.priority)) {
          return false;
        }
        if (overdueOnly) {
          const isOpen = ev.status === 'SCHEDULED' || ev.status === 'IN_PROGRESS';
          if (!isOpen || ev.endDate >= todayKey) return false;
        }

        if (locationSelection.mode === 'unassigned') {
          if (ev.locationId || ev.locationName) return false;
        } else if (locationSelection.mode === 'location' && matchingLocationIds) {
          const matchesId = Boolean(ev.locationId && matchingLocationIds.has(ev.locationId));
          const matchesName = Boolean(
            !ev.locationId &&
            ev.locationName &&
            ev.locationName === locationSelection.locationId,
          );
          if (!matchesId && !matchesName) return false;
        }

        if (debouncedSearch) {
          const haystack = [
            ev.title,
            ev.code,
            ev.assetName ?? '',
            ev.assetCode ?? '',
            ev.locationName ?? '',
            ev.assignee ?? '',
            ev.description ?? '',
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(debouncedSearch)) {
            return false;
          }
        }

        return true;
      });
    },
    [
      categories,
      statuses,
      priorities,
      overdueOnly,
      locationSelection,
      matchingLocationIds,
      debouncedSearch,
    ],
  );

  return {
    viewMode,
    setViewMode,
    anchorDate,
    setAnchorDate,
    searchInput,
    setSearchInput,
    debouncedSearch,
    categories,
    statuses,
    priorities,
    overdueOnly,
    setOverdueOnly,
    locationSelection,
    setLocationSelection,
    includeDescendantLocations,
    setIncludeDescendantLocations,
    activeOrdinaryFilterCount,
    goPrev,
    goNext,
    goToday,
    goToDate,
    toggleCategory,
    toggleStatus,
    togglePriority,
    clearCategories,
    clearStatuses,
    clearPriorities,
    clearOrdinaryFilters,
    clearAllFilters,
    clearLocation,
    filterEvents,
  };
}

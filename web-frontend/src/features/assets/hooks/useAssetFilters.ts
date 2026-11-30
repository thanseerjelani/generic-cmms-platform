/**
 * Central filter, global location, sorting, display mode, and pagination hook for Asset Master.
 * Keeps presentation filter state synchronized with backend query parameters for both
 * GET /api/v1/assets and GET /api/v1/assets/summary.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AssetArchiveTab,
  AssetLevel,
  AssetListParams,
  AssetLocationSelection,
  AssetSortField,
  AssetStatus,
  AssetSummaryParams,
  AssetViewMode,
  CriticalityRating,
  SummaryCardId,
} from '@/features/assets/types/asset.types';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface UseAssetFiltersOptions {
  initialPageSize?: number;
  debounceMs?: number;
}

export function useAssetFilters(options: UseAssetFiltersOptions = {}) {
  const { initialPageSize = 50, debounceMs = 350 } = options;

  // Search state
  const [searchInput, setSearchInputState] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Ordinary filters
  const [status, setStatusState] = useState<AssetStatus | ''>('');
  const [categoryFilter, setCategoryFilterState] = useState<string>(''); // '', 'UNASSIGNED', or UUID
  const [assetLevel, setAssetLevelState] = useState<AssetLevel | ''>('');
  const [criticality, setCriticalityState] = useState<CriticalityRating | ''>('');
  const [departmentId, setDepartmentIdState] = useState<string>('');
  const [manufacturerInput, setManufacturerInputState] = useState<string>('');
  const [debouncedManufacturer, setDebouncedManufacturer] = useState<string>('');
  const [parentAssetIdInput, setParentAssetIdInputState] = useState<string>('');

  // Global Location scope (separate from Clear All ordinary filters)
  const [locationSelection, setLocationSelectionState] = useState<AssetLocationSelection>({
    mode: 'all',
  });
  const [includeDescendantLocations, setIncludeDescendantLocationsState] = useState<boolean>(true);

  // Archive tab & display mode
  const [archiveTab, setArchiveTabState] = useState<AssetArchiveTab>('current');
  const [viewMode, setViewMode] = useState<AssetViewMode>('list');

  // Sorting & pagination
  const [sortBy, setSortByState] = useState<AssetSortField>('created_at');
  const [sortDesc, setSortDescState] = useState<boolean>(true);
  const [page, setPageState] = useState<number>(1);
  const [pageSize, setPageSizeState] = useState<number>(initialPageSize);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = searchInput.trim();
      setDebouncedSearch((prev) => {
        if (prev !== trimmed) {
          setPageState(1);
        }
        return trimmed;
      });
    }, debounceMs);

    return () => clearTimeout(timer);
  }, [searchInput, debounceMs]);

  // Debounce manufacturer input
  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = manufacturerInput.trim();
      setDebouncedManufacturer((prev) => {
        if (prev !== trimmed) {
          setPageState(1);
        }
        return trimmed;
      });
    }, debounceMs);

    return () => clearTimeout(timer);
  }, [manufacturerInput, debounceMs]);

  const setSearchInput = useCallback((value: string) => {
    setSearchInputState(value);
  }, []);

  const submitSearchImmediately = useCallback(() => {
    const trimmed = searchInput.trim();
    setDebouncedSearch(trimmed);
    setPageState(1);
  }, [searchInput]);

  const clearSearch = useCallback(() => {
    setSearchInputState('');
    setDebouncedSearch('');
    setPageState(1);
  }, []);

  const setStatus = useCallback((value: AssetStatus | '') => {
    setStatusState(value);
    setPageState(1);
  }, []);

  const setCategoryFilter = useCallback((value: string) => {
    setCategoryFilterState(value);
    setPageState(1);
  }, []);

  const setAssetLevel = useCallback((value: AssetLevel | '') => {
    setAssetLevelState(value);
    setPageState(1);
  }, []);

  const setCriticality = useCallback((value: CriticalityRating | '') => {
    setCriticalityState(value);
    setPageState(1);
  }, []);

  const setDepartmentId = useCallback((value: string) => {
    setDepartmentIdState(value);
    setPageState(1);
  }, []);

  const setManufacturerInput = useCallback((value: string) => {
    setManufacturerInputState(value);
  }, []);

  const setParentAssetIdInput = useCallback((value: string) => {
    setParentAssetIdInputState(value);
    setPageState(1);
  }, []);

  const setLocationSelection = useCallback((selection: AssetLocationSelection) => {
    setLocationSelectionState(selection);
    setPageState(1);
  }, []);

  const setIncludeDescendantLocations = useCallback((include: boolean) => {
    setIncludeDescendantLocationsState(include);
    setPageState(1);
  }, []);

  const clearLocationSelection = useCallback(() => {
    setLocationSelectionState({ mode: 'all' });
    setIncludeDescendantLocationsState(true);
    setPageState(1);
  }, []);

  const setArchiveTab = useCallback((tab: AssetArchiveTab) => {
    setArchiveTabState(tab);
    setPageState(1);
  }, []);

  const setSort = useCallback((field: AssetSortField) => {
    setSortByState((prevField) => {
      if (prevField === field) {
        setSortDescState((prevDesc) => !prevDesc);
        return prevField;
      }
      setSortDescState(field === 'created_at' || field === 'updated_at');
      return field;
    });
    setPageState(1);
  }, []);

  const setPage = useCallback((nextPage: number) => {
    setPageState(Math.max(1, nextPage));
  }, []);

  const setPageSize = useCallback((nextSize: number) => {
    setPageSizeState(nextSize);
    setPageState(1);
  }, []);

  /**
   * Reset ordinary search & attribute filters while keeping Global Location selection intact.
   */
  const clearOrdinaryFilters = useCallback(() => {
    setSearchInputState('');
    setDebouncedSearch('');
    setStatusState('');
    setCategoryFilterState('');
    setAssetLevelState('');
    setCriticalityState('');
    setDepartmentIdState('');
    setManufacturerInputState('');
    setDebouncedManufacturer('');
    setParentAssetIdInputState('');
    setPageState(1);
  }, []);

  /**
   * Reset everything including Global Location and Archived tab.
   */
  const resetAllFilters = useCallback(() => {
    clearOrdinaryFilters();
    setLocationSelectionState({ mode: 'all' });
    setIncludeDescendantLocationsState(true);
    setArchiveTabState('current');
    setPageState(1);
  }, [clearOrdinaryFilters]);

  const applySummaryCardShortcut = useCallback(
    (cardId: SummaryCardId) => {
      switch (cardId) {
        case 'total':
          setArchiveTabState('current');
          setStatusState('');
          if (categoryFilter === 'UNASSIGNED') {
            setCategoryFilterState('');
          }
          setPageState(1);
          break;
        case 'active':
          setArchiveTabState('current');
          setStatusState((prev) => (prev === 'ACTIVE' ? '' : 'ACTIVE'));
          setPageState(1);
          break;
        case 'inactive':
          setArchiveTabState('current');
          setStatusState((prev) => (prev === 'INACTIVE' ? '' : 'INACTIVE'));
          setPageState(1);
          break;
        case 'under_maintenance':
          setArchiveTabState('current');
          setStatusState((prev) => (prev === 'UNDER_MAINTENANCE' ? '' : 'UNDER_MAINTENANCE'));
          setPageState(1);
          break;
        case 'decommissioned':
          setArchiveTabState('current');
          setStatusState((prev) => (prev === 'DECOMMISSIONED' ? '' : 'DECOMMISSIONED'));
          setPageState(1);
          break;
        case 'archived':
          setArchiveTabState('archived');
          setStatusState('');
          setPageState(1);
          break;
        case 'unassigned_category':
          setArchiveTabState('current');
          setCategoryFilterState((prev) => (prev === 'UNASSIGNED' ? '' : 'UNASSIGNED'));
          setPageState(1);
          break;
        case 'criticality':
        default:
          break;
      }
    },
    [categoryFilter]
  );

  const validParentAssetId = useMemo(() => {
    const trimmed = parentAssetIdInput.trim();
    if (!trimmed) return undefined;
    return UUID_REGEX.test(trimmed) ? trimmed : undefined;
  }, [parentAssetIdInput]);

  const hasInvalidParentAssetId = useMemo(() => {
    const trimmed = parentAssetIdInput.trim();
    return trimmed.length > 0 && !UUID_REGEX.test(trimmed);
  }, [parentAssetIdInput]);

  // Shared filter contract for both summary and list endpoints
  const summaryParams = useMemo<AssetSummaryParams>(() => {
    const params: AssetSummaryParams = {};

    if (debouncedSearch) {
      params.search = debouncedSearch;
    }

    if (categoryFilter === 'UNASSIGNED') {
      params.is_category_unassigned = true;
    } else if (categoryFilter) {
      params.category_id = categoryFilter;
    }

    if (assetLevel) {
      params.asset_level = assetLevel;
    }

    if (criticality) {
      params.criticality_rating = criticality;
    }

    if (departmentId) {
      params.department_id = departmentId;
    }

    if (validParentAssetId) {
      params.parent_asset_id = validParentAssetId;
    }

    if (debouncedManufacturer) {
      params.manufacturer = debouncedManufacturer;
    }

    // Mutually exclusive Location filters (AM-3.1.1 invariant)
    if (locationSelection.mode === 'unassigned') {
      params.is_location_unassigned = true;
    } else if (locationSelection.mode === 'location') {
      params.location_id = locationSelection.locationId;
      params.include_descendant_locations = includeDescendantLocations;
    }

    return params;
  }, [
    debouncedSearch,
    categoryFilter,
    assetLevel,
    criticality,
    departmentId,
    validParentAssetId,
    debouncedManufacturer,
    locationSelection,
    includeDescendantLocations,
  ]);

  const listParams = useMemo<AssetListParams>(() => {
    const params: AssetListParams = {
      ...summaryParams,
      is_archived: archiveTab === 'archived',
      include_archived: false,
      sort_by: sortBy,
      sort_desc: sortDesc,
      page,
      page_size: pageSize,
    };

    if (status) {
      params.status = status;
    }

    return params;
  }, [summaryParams, archiveTab, sortBy, sortDesc, page, pageSize, status]);

  const activeOrdinaryFilterCount = useMemo(() => {
    let count = 0;
    if (debouncedSearch) count += 1;
    if (status) count += 1;
    if (categoryFilter) count += 1;
    if (assetLevel) count += 1;
    if (criticality) count += 1;
    if (departmentId) count += 1;
    if (debouncedManufacturer) count += 1;
    if (validParentAssetId) count += 1;
    return count;
  }, [
    debouncedSearch,
    status,
    categoryFilter,
    assetLevel,
    criticality,
    departmentId,
    debouncedManufacturer,
    validParentAssetId,
  ]);

  const hasAnyFilterOrLocation = useMemo(() => {
    return activeOrdinaryFilterCount > 0 || locationSelection.mode !== 'all';
  }, [activeOrdinaryFilterCount, locationSelection]);

  // Context key excluding viewMode & selection so switching views preserves selection,
  // while changing filters, location, archiveTab, or page clears stale selection.
  const queryContextKey = useMemo(
    () =>
      JSON.stringify({
        ...listParams,
      }),
    [listParams]
  );

  return {
    // Search
    searchInput,
    debouncedSearch,
    setSearchInput,
    submitSearchImmediately,
    clearSearch,

    // Ordinary filters
    status,
    setStatus,
    categoryFilter,
    setCategoryFilter,
    assetLevel,
    setAssetLevel,
    criticality,
    setCriticality,
    departmentId,
    setDepartmentId,
    manufacturerInput,
    debouncedManufacturer,
    setManufacturerInput,
    parentAssetIdInput,
    setParentAssetIdInput,
    hasInvalidParentAssetId,

    // Global location
    locationSelection,
    setLocationSelection,
    includeDescendantLocations,
    setIncludeDescendantLocations,
    clearLocationSelection,

    // Tabs, views, sort, pagination
    archiveTab,
    setArchiveTab,
    viewMode,
    setViewMode,
    sortBy,
    sortDesc,
    setSort,
    page,
    setPage,
    pageSize,
    setPageSize,

    // Actions & derived state
    clearOrdinaryFilters,
    resetAllFilters,
    applySummaryCardShortcut,
    summaryParams,
    listParams,
    activeOrdinaryFilterCount,
    hasAnyFilterOrLocation,
    queryContextKey,
  };
}

/**
 * Hook for managing Location Explorer filter state, pagination, and debounce.
 * Keeps temporary presentation state local and synchronizes cleanly with useLocationsQuery.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LocationListParams, LocationStatus } from '@/features/locations/types/location.types';

export interface UseLocationFiltersOptions {
  initialParentId?: string | null;
  initialPageSize?: number;
  debounceMs?: number;
}

export interface UseLocationFiltersReturn {
  // Temporary and debounced search
  searchInput: string;
  debouncedSearch: string;
  setSearchInput: (value: string) => void;

  // Selected filters
  status: LocationStatus | '';
  setStatus: (status: LocationStatus | '') => void;

  typeCode: string;
  setTypeCode: (typeCode: string) => void;

  selectedParentId: string | null;
  setSelectedParentId: (parentId: string | null) => void;

  // Pagination
  page: number;
  pageSize: number;
  setPage: (page: number) => void;
  setPageSize: (pageSize: number) => void;

  // Actions
  resetFilters: () => void;
  clearParentFilter: () => void;

  // Derived query parameters
  queryParams: LocationListParams;
  hasActiveFilters: boolean;
}

export function useLocationFilters(
  options: UseLocationFiltersOptions = {},
): UseLocationFiltersReturn {
  const {
    initialParentId = null,
    initialPageSize = 10,
    debounceMs = 350,
  } = options;

  const [searchInput, setSearchInputState] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [status, setStatusState] = useState<LocationStatus | ''>('');
  const [typeCode, setTypeCodeState] = useState('');
  const [selectedParentId, setSelectedParentIdState] = useState<string | null>(initialParentId);
  const [page, setPageState] = useState(1);
  const [pageSize, setPageSizeState] = useState(initialPageSize);

  // Debounce search input
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, debounceMs);

    return () => {
      clearTimeout(handler);
    };
  }, [searchInput, debounceMs]);

  // When debounced search value changes, reset page to 1
  useEffect(() => {
    setPageState(1);
  }, [debouncedSearch]);

  const setSearchInput = useCallback((value: string) => {
    setSearchInputState(value);
  }, []);

  const setStatus = useCallback((newStatus: LocationStatus | '') => {
    setStatusState(newStatus);
    setPageState(1);
  }, []);

  const setTypeCode = useCallback((newTypeCode: string) => {
    setTypeCodeState(newTypeCode);
    setPageState(1);
  }, []);

  const setSelectedParentId = useCallback((parentId: string | null) => {
    setSelectedParentIdState(parentId);
    setPageState(1);
  }, []);

  const setPage = useCallback((newPage: number) => {
    setPageState(newPage);
  }, []);

  const setPageSize = useCallback((newPageSize: number) => {
    setPageSizeState(newPageSize);
    setPageState(1);
  }, []);

  const clearParentFilter = useCallback(() => {
    setSelectedParentIdState(null);
    setPageState(1);
  }, []);

  const resetFilters = useCallback(() => {
    setSearchInputState('');
    setDebouncedSearch('');
    setStatusState('');
    setTypeCodeState('');
    setSelectedParentIdState(null);
    setPageState(1);
  }, []);

  const hasActiveFilters = useMemo(() => {
    return Boolean(
      debouncedSearch ||
        status ||
        typeCode ||
        selectedParentId !== null,
    );
  }, [debouncedSearch, status, typeCode, selectedParentId]);

  const queryParams = useMemo<LocationListParams>(() => {
    const params: LocationListParams = {
      page,
      page_size: pageSize,
    };

    if (selectedParentId) {
      params.parent_id = selectedParentId;
    }

    if (status) {
      params.status = status;
    }

    if (typeCode) {
      params.type_code = typeCode;
    }

    if (debouncedSearch) {
      params.search = debouncedSearch;
    }

    return params;
  }, [page, pageSize, selectedParentId, status, typeCode, debouncedSearch]);

  return {
    searchInput,
    debouncedSearch,
    setSearchInput,
    status,
    setStatus,
    typeCode,
    setTypeCode,
    selectedParentId,
    setSelectedParentId,
    page,
    pageSize,
    setPage,
    setPageSize,
    resetFilters,
    clearParentFilter,
    queryParams,
    hasActiveFilters,
  };
}


/**
 * LocationTable component displaying paginated and filtered location summaries.
 * Features:
 * - Tabular view with name, code, type, status, timezone, version, children indicator
 * - Status pills with clear text and non-color redundant labels
 * - Server-side pagination controls
 * - Skeleton loading state, empty states, and error handling
 */

import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FolderTree,
  MapPin,
  RefreshCw,
  SearchX,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  SortableTableHeader,
  TablePagination,
  sortTableItems,
  type SortDirection,
} from '@/components/ui/TablePagination';
import type {
  LocationListResponse,
  LocationStatus,
  LocationSummary,
} from '@/features/locations/types/location.types';

export interface LocationTableProps {
  data: LocationListResponse | undefined;
  isLoading: boolean;
  isFetching?: boolean;
  isError?: boolean;
  error?: unknown;
  onRefresh?: () => void;
  page: number;
  pageSize: number;
  onPageChange: (newPage: number) => void;
  onPageSizeChange?: (newSize: number) => void;
  onSelectLocation?: (locationId: string) => void;
  onMoveLocation?: (location: LocationSummary) => void;
  canMove?: boolean;
  selectedLocationId?: string | null;
  hasActiveFilters?: boolean;
  isFilteringByParent?: boolean;
  className?: string;
}

const statusBadgeClasses: Record<LocationStatus, string> = {
  ACTIVE: 'text-success bg-success/10 border-success/30',
  INACTIVE: 'text-warning bg-warning/10 border-warning/30',
  ARCHIVED: 'text-muted-foreground bg-muted border-border',
};

export const LocationTable: React.FC<LocationTableProps> = ({
  data,
  isLoading,
  isFetching,
  isError,
  error,
  onRefresh,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  onSelectLocation,
  onMoveLocation,
  canMove = false,
  selectedLocationId,
  hasActiveFilters,
  isFilteringByParent,
  className = '',
}) => {
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.total_pages ?? Math.max(1, Math.ceil(total / pageSize));

  const [sortField, setSortField] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('asc');

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const sortedItems = useMemo(
    () =>
      sortTableItems(items, sortField, sortDir, {
        location_code: (l) => l.location_code,
        name: (l) => l.name,
        type_name: (l) => l.type_name ?? l.type_code,
        status: (l) => l.status,
        timezone: (l) => l.timezone,
        children_count: (l) => Boolean(l.has_children),
      }),
    [items, sortField, sortDir],
  );

  return (
    <div
      className={`flex flex-col rounded-md border border-border bg-card overflow-hidden shadow-card ${className}`}
    >
      {/* Table Subhead / Scoping indicator */}
      <div className="flex items-center justify-between border-b border-border bg-muted/40 px-3 py-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-display font-semibold text-foreground">
            {isFilteringByParent ? 'Direct Sub-Locations' : 'Locations'}
          </span>
          <span className="font-mono text-[11px] text-muted-foreground">
            {`(${total} ${total === 1 ? 'total' : 'totals'})`}
          </span>
          {isFetching && !isLoading && (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-primary animate-pulse">
              <RefreshCw className="h-3 w-3 animate-spin" />
              Syncing...
            </span>
          )}
        </div>

        {isFilteringByParent && (
          <span className="font-mono text-[10px] text-muted-foreground bg-muted px-2 py-0.5 rounded border border-border/80">
            Filtered by Parent Node
          </span>
        )}
      </div>

      {/* Main Table Area */}
      <div className="overflow-x-auto">
        <div className="max-h-[500px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-border bg-card font-mono text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            <tr>
              <th className="px-3.5 py-2.5 bg-card">
                <SortableTableHeader
                  label="Location Code"
                  active={sortField === 'location_code'}
                  direction={sortDir}
                  onSort={() => handleSort('location_code')}
                />
              </th>
              <th className="px-3.5 py-2.5 bg-card">
                <SortableTableHeader
                  label="Location Name"
                  active={sortField === 'name'}
                  direction={sortDir}
                  onSort={() => handleSort('name')}
                />
              </th>
              <th className="px-3.5 py-2.5 bg-card">
                <SortableTableHeader
                  label="Type"
                  active={sortField === 'type_name'}
                  direction={sortDir}
                  onSort={() => handleSort('type_name')}
                />
              </th>
              <th className="px-3.5 py-2.5 bg-card">
                <SortableTableHeader
                  label="Status"
                  active={sortField === 'status'}
                  direction={sortDir}
                  onSort={() => handleSort('status')}
                />
              </th>
              <th className="px-3.5 py-2.5 bg-card">
                <SortableTableHeader
                  label="Timezone"
                  active={sortField === 'timezone'}
                  direction={sortDir}
                  onSort={() => handleSort('timezone')}
                />
              </th>
              <th className="px-3.5 py-2.5 bg-card text-center">
                <SortableTableHeader
                  label="Sub-Locations"
                  active={sortField === 'children_count'}
                  direction={sortDir}
                  onSort={() => handleSort('children_count')}
                  align="center"
                />
              </th>
              <th className="px-3.5 py-2.5 bg-card text-right">Actions</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-border/60">
            {isLoading ? (
              // Loading Skeleton
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={`skeleton-${i}`} className="animate-pulse">
                  <td className="px-3.5 py-3">
                    <div className="h-3.5 w-20 rounded bg-muted" />
                  </td>
                  <td className="px-3.5 py-3">
                    <div className="h-3.5 w-36 rounded bg-muted" />
                  </td>
                  <td className="px-3.5 py-3">
                    <div className="h-3.5 w-16 rounded bg-muted" />
                  </td>
                  <td className="px-3.5 py-3">
                    <div className="h-4 w-14 rounded bg-muted" />
                  </td>
                  <td className="px-3.5 py-3">
                    <div className="h-3.5 w-24 rounded bg-muted" />
                  </td>
                  <td className="px-3.5 py-3 text-center">
                    <div className="mx-auto h-3.5 w-6 rounded bg-muted" />
                  </td>
                  <td className="px-3.5 py-3 text-right">
                    <div className="ml-auto h-6 w-16 rounded bg-muted" />
                  </td>
                </tr>
              ))
            ) : isError ? (
              // Error State
              <tr>
                <td colSpan={7} className="p-8 text-center text-xs text-destructive">
                  <p className="font-semibold">Failed to load locations.</p>
                  <p className="mt-1 text-muted-foreground">
                    {error instanceof Error ? error.message : 'Please check your connection and retry.'}
                  </p>
                  {onRefresh && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={onRefresh}
                      className="mt-3 text-xs"
                      leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                    >
                      Retry
                    </Button>
                  )}
                </td>
              </tr>
            ) : items.length === 0 ? (
              // Empty State
              <tr>
                <td colSpan={7} className="p-10 text-center">
                  <div className="flex flex-col items-center justify-center text-muted-foreground">
                    {hasActiveFilters ? (
                      <>
                        <SearchX className="h-8 w-8 mb-2 opacity-60" />
                        <p className="text-sm font-semibold text-foreground">
                          No matching locations found
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Try adjusting or clearing your search filters.
                        </p>
                      </>
                    ) : (
                      <>
                        <FolderTree className="h-8 w-8 mb-2 opacity-60" />
                        <p className="text-sm font-semibold text-foreground">
                          No locations available
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {isFilteringByParent
                            ? 'This location does not have any direct sub-locations.'
                            : 'No locations have been created in this organization yet.'}
                        </p>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              // Normal Data Rows
              sortedItems.map((location: LocationSummary) => {
                const isSelected = selectedLocationId === location.id;
                const statusClass =
                  statusBadgeClasses[location.status] ??
                  'text-muted-foreground bg-muted border-border';

                return (
                  <tr
                    key={location.id}
                    className={`transition-colors hover:bg-muted/40 ${
                      isSelected ? 'bg-primary/5' : ''
                    }`}
                  >
                    {/* Location Code */}
                    <td className="px-3.5 py-2.5 font-mono font-semibold text-foreground whitespace-nowrap">
                      <Link
                        to={`/locations/${encodeURIComponent(location.location_code)}`}
                        className="hover:text-primary hover:underline transition-colors"
                      >
                        {location.location_code}
                      </Link>
                    </td>

                    {/* Location Name */}
                    <td className="px-3.5 py-2.5 font-medium text-foreground max-w-xs truncate">
                      <div className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <Link
                          to={`/locations/${encodeURIComponent(location.location_code)}`}
                          className="truncate hover:text-primary hover:underline transition-colors"
                          title={location.name}
                        >
                          {location.name}
                        </Link>
                      </div>
                    </td>

                    {/* Type */}
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground border border-border/60">
                        {location.type_name || location.type_code}
                      </span>
                    </td>

                    {/* Status */}
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[10px] uppercase font-semibold ${statusClass}`}
                      >
                        {location.status}
                      </span>
                    </td>

                    {/* Timezone */}
                    <td className="px-3.5 py-2.5 font-mono text-muted-foreground whitespace-nowrap">
                      {location.timezone || '—'}
                    </td>

                    {/* Has Children / Direct sub-location count */}
                    <td className="px-3.5 py-2.5 text-center whitespace-nowrap">
                      {location.has_children ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-primary bg-primary/10 px-1.5 py-0.2 rounded border border-primary/20">
                          Yes
                        </span>
                      ) : (
                        <span className="font-mono text-[10px] text-muted-foreground">
                          None
                        </span>
                      )}
                    </td>

                    {/* Action buttons */}
                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        {canMove && onMoveLocation && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onMoveLocation(location)}
                            disabled={location.status === 'ARCHIVED'}
                            className="h-7 px-2 text-[11px]"
                            title={
                              location.status === 'ARCHIVED'
                                ? 'Cannot move archived location'
                                : 'Reparent location'
                            }
                          >
                            Move
                          </Button>
                        )}
                        {onSelectLocation && (
                          <Button
                            variant={isSelected ? 'secondary' : 'outline'}
                            size="sm"
                            onClick={() => onSelectLocation(location.id)}
                            className="h-7 px-2 text-[11px]"
                          >
                            {isSelected ? 'Selected' : 'View Children'}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          </table>
        </div>
      </div>

      {/* Pagination Footer */}
      <TablePagination
        page={page}
        pageSize={pageSize}
        total={total}
        totalPages={totalPages}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        disabled={isLoading}
        selectAriaLabel="Locations per page"
      />
    </div>
  );
};


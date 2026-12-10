/**
 * Table view of Assets linked to the selected Location (or all locations when none is selected).
 */

import React, { useMemo, useState } from 'react';
import { Boxes, MapPin, RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  SortableTableHeader,
  TablePagination,
  sortTableItems,
  type SortDirection,
} from '@/components/ui/TablePagination';
import {
  AssetCriticalityBadge,
  AssetLevelBadge,
  AssetStatusBadge,
} from '@/features/assets/components/AssetStatusBadge';
import type { AssetListItem } from '@/features/assets/types/asset.types';

export interface LocationLinkedAssetsTableProps {
  items: AssetListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  isLoading: boolean;
  isFetching?: boolean;
  selectedLocationName?: string | null;
  searchInput: string;
  onSearchChange: (value: string) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onRefresh?: () => void;
  canUpdateAsset?: boolean;
}

export const LocationLinkedAssetsTable: React.FC<LocationLinkedAssetsTableProps> = ({
  items,
  total,
  page,
  pageSize,
  totalPages,
  isLoading,
  isFetching = false,
  selectedLocationName,
  searchInput,
  onSearchChange,
  onPageChange,
  onPageSizeChange,
  onRefresh,
}) => {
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
        asset_code: (a) => a.asset_code,
        name: (a) => a.name,
        category: (a) => a.category?.name ?? '',
        asset_level: (a) => a.asset_level,
        model: (a) => a.model ?? '',
        status: (a) => a.status,
        criticality: (a) => a.criticality_rating ?? '',
        location: (a) => a.location?.name ?? '',
      }),
    [items, sortField, sortDir],
  );

  return (
    <div
      className="rounded-md border border-border bg-card overflow-hidden shadow-card"
      data-testid="location-linked-assets-panel"
    >
      {/* Table Top Bar */}
      <div className="flex flex-col gap-2.5 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <Boxes className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <h3 className="truncate text-xs font-semibold text-foreground">
            {selectedLocationName ? `Linked Assets — ${selectedLocationName}` : 'All Linked Assets'}
          </h3>
          <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
            {total.toLocaleString()}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-full sm:w-56">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search linked assets..."
              aria-label="Search linked assets"
              className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          {onRefresh && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRefresh}
              isLoading={isFetching}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Refresh
            </Button>
          )}
        </div>
      </div>

      {/* Table Body */}
      <div className="overflow-x-auto">
        <div className="max-h-[500px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-border bg-card font-mono text-[11px] font-semibold uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3 bg-card">Sl No</th>
                <th className="px-4 py-3 bg-card">
                  <SortableTableHeader
                    label="Asset Code"
                    active={sortField === 'asset_code'}
                    direction={sortDir}
                    onSort={() => handleSort('asset_code')}
                  />
                </th>
                <th className="px-4 py-3 bg-card">
                  <SortableTableHeader
                    label="Asset Name"
                    active={sortField === 'name'}
                    direction={sortDir}
                    onSort={() => handleSort('name')}
                  />
                </th>
                <th className="px-4 py-3 bg-card">
                  <SortableTableHeader
                    label="Category"
                    active={sortField === 'category'}
                    direction={sortDir}
                    onSort={() => handleSort('category')}
                  />
                </th>
                <th className="px-4 py-3 bg-card">
                  <SortableTableHeader
                    label="Level"
                    active={sortField === 'asset_level'}
                    direction={sortDir}
                    onSort={() => handleSort('asset_level')}
                  />
                </th>
                <th className="px-4 py-3 bg-card">
                  <SortableTableHeader
                    label="Model"
                    active={sortField === 'model'}
                    direction={sortDir}
                    onSort={() => handleSort('model')}
                  />
                </th>
                <th className="px-4 py-3 bg-card">
                  <SortableTableHeader
                    label="Status"
                    active={sortField === 'status'}
                    direction={sortDir}
                    onSort={() => handleSort('status')}
                  />
                </th>
                <th className="px-4 py-3 bg-card">
                  <SortableTableHeader
                    label="Criticality"
                    active={sortField === 'criticality'}
                    direction={sortDir}
                    onSort={() => handleSort('criticality')}
                  />
                </th>
                {!selectedLocationName && (
                  <th className="px-4 py-3 bg-card">
                    <SortableTableHeader
                      label="Location"
                      active={sortField === 'location'}
                      direction={sortDir}
                      onSort={() => handleSort('location')}
                    />
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                <tr>
                  <td
                    colSpan={selectedLocationName ? 8 : 9}
                    className="px-4 py-8 text-center text-muted-foreground"
                  >
                    Loading linked assets...
                  </td>
                </tr>
              ) : sortedItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={selectedLocationName ? 8 : 9}
                    className="px-4 py-10 text-center text-muted-foreground"
                  >
                    {selectedLocationName
                      ? 'No assets linked directly to this location.'
                      : 'No assets found.'}
                  </td>
                </tr>
              ) : (
                sortedItems.map((asset, index) => (
                  <tr key={asset.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3 font-mono text-muted-foreground">
                      {(page - 1) * pageSize + index + 1}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-foreground whitespace-nowrap">
                      {asset.asset_code}
                    </td>
                    <td className="px-4 py-3 font-medium text-foreground">
                      {asset.name}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {asset.category?.name ?? 'Unassigned'}
                    </td>
                    <td className="px-4 py-3">
                      <AssetLevelBadge level={asset.asset_level} />
                    </td>
                    <td className="px-4 py-3 font-mono text-muted-foreground">
                      {asset.model ? (
                        <div>
                          <div className="text-foreground">{asset.model}</div>
                          {asset.manufacturer && (
                            <div className="text-[10px] text-muted-foreground">
                              {asset.manufacturer}
                            </div>
                          )}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <AssetStatusBadge status={asset.status} />
                    </td>
                    <td className="px-4 py-3">
                      <AssetCriticalityBadge criticality={asset.criticality_rating} />
                    </td>
                    {!selectedLocationName && (
                      <td className="px-4 py-3 text-muted-foreground">
                        {asset.location ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>{asset.location.name}</span>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {total > 0 && (
        <TablePagination
          page={page}
          pageSize={pageSize}
          total={total}
          totalPages={totalPages}
          onPageChange={onPageChange}
          onPageSizeChange={(nextSize) => {
            onPageSizeChange(nextSize);
            onPageChange(1);
          }}
          selectAriaLabel="Assets per page"
        />
      )}
    </div>
  );
};

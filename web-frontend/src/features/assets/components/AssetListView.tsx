/**
 * List View (Display Mode 1): Responsive tabular Asset Master presentation with sorting and selection.
 */

import React, { useEffect, useRef } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Eye,
  MapPin,
  MapPinOff,
  Pencil,
} from 'lucide-react';
import { Tooltip } from '@/components/ui/Tooltip';
import {
  AssetArchivedBadge,
  AssetCriticalityBadge,
  AssetLevelBadge,
  AssetStatusBadge,
} from '@/features/assets/components/AssetStatusBadge';
import { formatAssetDate } from '@/features/assets/utils/asset-view.utils';
import type { AssetListItem, AssetSortField } from '@/features/assets/types/asset.types';

export interface AssetListViewProps {
  items: AssetListItem[];
  selectedIds: Set<string>;
  selectedOnPageCount?: number;
  onToggleSelect: (assetId: string) => void;
  onToggleSelectAllPage?: () => void;
  selectionDisabled?: boolean;
  sortBy: AssetSortField;
  sortDesc: boolean;
  onSort: (field: AssetSortField) => void;
  onInspectAsset: (asset: AssetListItem) => void;
  canUpdateAsset?: boolean;
  onEditAsset?: (asset: AssetListItem) => void;
  /** Open documents quick-view from the list (View icon). */
  onViewDocuments?: (asset: AssetListItem) => void;
  paginationFooter?: React.ReactNode;
}

export const AssetListView: React.FC<AssetListViewProps> = ({
  items,
  selectedIds,
  selectedOnPageCount = 0,
  onToggleSelect,
  onToggleSelectAllPage,
  selectionDisabled = false,
  sortBy,
  sortDesc,
  onSort,
  onInspectAsset,
  canUpdateAsset = false,
  onEditAsset,
  onViewDocuments,
  paginationFooter,
}) => {
  const selectAllRef = useRef<HTMLInputElement>(null);
  const allSelected = items.length > 0 && selectedOnPageCount === items.length;
  const someSelected = selectedOnPageCount > 0 && selectedOnPageCount < items.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);
  const renderSortIcon = (field: AssetSortField) => {
    if (sortBy !== field) {
      return <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />;
    }
    return sortDesc ? (
      <ArrowDown className="h-3 w-3 text-primary" aria-hidden="true" />
    ) : (
      <ArrowUp className="h-3 w-3 text-primary" aria-hidden="true" />
    );
  };

  const renderSortHeader = (label: string, field: AssetSortField) => (
    <button
      type="button"
      onClick={() => onSort(field)}
      className="inline-flex items-center gap-1 rounded font-semibold text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span>{label}</span>
      {renderSortIcon(field)}
    </button>
  );

  return (
    <div
      className="overflow-hidden rounded-lg border border-border bg-card shadow-card"
      data-testid="asset-list-view"
    >
      <div className="overflow-x-auto">
        <div className="max-h-[500px] overflow-y-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-card">
              <tr className="border-b border-border bg-card text-muted-foreground">
              <th className="w-10 px-3 py-2.5">
                {onToggleSelectAllPage ? (
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    checked={allSelected}
                    disabled={selectionDisabled || items.length === 0}
                    onChange={onToggleSelectAllPage}
                    aria-label="Select all on this page"
                    data-testid="select-all-page-checkbox"
                    className="h-4 w-4 rounded border-input text-primary focus:ring-ring disabled:opacity-50"
                  />
                ) : (
                  <span className="sr-only">Select</span>
                )}
              </th>
              <th className="whitespace-nowrap px-3 py-2.5">
                {renderSortHeader('Asset Code', 'asset_code')}
              </th>
              <th className="min-w-[200px] px-3 py-2.5">
                {renderSortHeader('Asset Name', 'name')}
              </th>
              <th className="whitespace-nowrap px-3 py-2.5 font-semibold text-foreground">
                Category
              </th>
              <th className="whitespace-nowrap px-3 py-2.5">
                {renderSortHeader('Level', 'asset_level')}
              </th>
              <th className="whitespace-nowrap px-3 py-2.5">
                {renderSortHeader('Status', 'status')}
              </th>
              <th className="whitespace-nowrap px-3 py-2.5">
                {renderSortHeader('Criticality', 'criticality_rating')}
              </th>
              <th className="whitespace-nowrap px-3 py-2.5 font-semibold text-foreground">
                Location
              </th>
              <th className="whitespace-nowrap px-3 py-2.5 font-semibold text-foreground">
                Manufacturer / Model
              </th>
              <th className="whitespace-nowrap px-3 py-2.5">
                {renderSortHeader('Created', 'created_at')}
              </th>
              <th className="w-px whitespace-nowrap px-3 py-2.5 text-left font-semibold text-foreground">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((asset) => {
              const isSelected = selectedIds.has(asset.id);
              return (
                <tr
                  key={asset.id}
                  data-testid={`asset-row-${asset.id}`}
                  className={`transition-colors ${
                    isSelected ? 'bg-primary/5' : 'hover:bg-muted/30'
                  }`}
                >
                  <td className="px-3 py-3 align-middle">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => onToggleSelect(asset.id)}
                      aria-label={`Select ${asset.name}`}
                      data-testid={`select-asset-${asset.id}`}
                      className="h-4 w-4 rounded border-input text-primary focus:ring-ring"
                    />
                  </td>

                  <td className="whitespace-nowrap px-3 py-3 align-middle">
                    <span className="font-mono text-xs font-medium tabular-nums text-foreground">
                      {asset.asset_code}
                    </span>
                  </td>

                  <td className="px-3 py-3 align-middle">
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        onClick={() => onInspectAsset(asset)}
                        className="text-left font-semibold text-foreground transition-colors hover:text-primary focus-visible:underline focus-visible:outline-none"
                      >
                        {asset.name}
                      </button>
                      {asset.parent && (
                        <span className="max-w-[240px] truncate text-[11px] text-muted-foreground">
                          Parent: <span className="font-mono">{asset.parent.asset_code}</span> (
                          {asset.parent.name})
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-3 py-3 align-middle">
                    {asset.category ? (
                      <span className="text-foreground">{asset.category.name}</span>
                    ) : (
                      <span className="italic text-muted-foreground">Unassigned</span>
                    )}
                  </td>

                  <td className="whitespace-nowrap px-3 py-3 align-middle">
                    <AssetLevelBadge level={asset.asset_level} />
                  </td>

                  <td className="whitespace-nowrap px-3 py-3 align-middle">
                    <div className="flex items-center gap-1.5">
                      <AssetStatusBadge status={asset.status} />
                      {asset.is_archived && <AssetArchivedBadge />}
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-3 py-3 align-middle">
                    <AssetCriticalityBadge criticality={asset.criticality_rating} />
                  </td>

                  <td className="px-3 py-3 align-middle">
                    {asset.location ? (
                      <div className="flex items-center gap-1.5 text-foreground">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <div className="min-w-0">
                          <div className="max-w-[160px] truncate font-medium">
                            {asset.location.name}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {asset.location.location_code}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <MapPinOff className="h-3.5 w-3.5 shrink-0" />
                        <span>No Location</span>
                      </span>
                    )}
                  </td>

                  <td className="px-3 py-3 align-middle">
                    {asset.manufacturer || asset.model ? (
                      <div className="min-w-0 max-w-[160px]">
                        <div className="truncate text-foreground">{asset.manufacturer ?? '—'}</div>
                        {asset.model && (
                          <div className="truncate text-[11px] text-muted-foreground">
                            {asset.model}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>

                  <td className="whitespace-nowrap px-3 py-3 align-middle font-mono text-[11px] tabular-nums text-muted-foreground">
                    {formatAssetDate(asset.created_at)}
                  </td>

                  <td className="w-px whitespace-nowrap px-3 py-3 text-left align-middle">
                    <div className="inline-flex items-center justify-start gap-1.5">
                      {onViewDocuments && (
                        <Tooltip title="View documents">
                          <button
                            type="button"
                            onClick={() => onViewDocuments(asset)}
                            aria-label={`View documents for ${asset.name}`}
                            data-testid={`view-docs-asset-${asset.id}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                      )}
                      {canUpdateAsset && onEditAsset && !asset.is_archived && (
                        <Tooltip title="Edit asset">
                          <button
                            type="button"
                            onClick={() => onEditAsset(asset)}
                            aria-label={`Edit ${asset.name}`}
                            data-testid={`edit-asset-${asset.id}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                      )}
                      <Tooltip title="Asset details">
                        <button
                          type="button"
                          onClick={() => onInspectAsset(asset)}
                          aria-label={`Inspect ${asset.name}`}
                          data-testid={`inspect-asset-${asset.id}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </Tooltip>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
      {paginationFooter}
    </div>
  );
};

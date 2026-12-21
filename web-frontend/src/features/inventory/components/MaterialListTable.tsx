/**
 * Tabular Material catalogue view and Category-grouped alternate view + server pagination bar.
 */

import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Flame,
  FolderOpen,
  Pencil,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  SortableTableHeader,
  TablePagination,
  sortTableItems,
  type SortDirection,
} from '@/components/ui/TablePagination';
import { StockStatusBadge } from '@/features/inventory/components/StockStatusBadge';
import {
  INVENTORY_TYPE_LABELS,
  MATERIAL_TYPE_LABELS,
  formatQuantity,
} from '@/features/inventory/utils/inventory.utils';
import type { MaterialListItem } from '@/features/inventory/types/inventory.types';

export interface MaterialCatalogueViewProps {
  items: MaterialListItem[];
  onOpenMaterial: (materialId: string) => void;
  page?: number;
  pageSize?: number;
  total?: number;
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  canEdit?: boolean;
  canDelete?: boolean;
  onEditMaterial?: (material: MaterialListItem) => void;
  onDeleteMaterial?: (material: MaterialListItem) => void;
}

export const MaterialListTable: React.FC<MaterialCatalogueViewProps> = ({
  items,
  onOpenMaterial,
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  canEdit = false,
  canDelete = false,
  onEditMaterial,
  onDeleteMaterial,
}) => {
  const showActions = canEdit || canDelete;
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
        material_code: (m) => m.material_code,
        material_name: (m) => m.material_name,
        material_type: (m) => MATERIAL_TYPE_LABELS[m.material_type],
        inventory_type: (m) => INVENTORY_TYPE_LABELS[m.inventory_type],
        category: (m) => m.category.name,
        on_hand_quantity: (m) => Number(m.on_hand_quantity),
        unit: (m) => m.unit_of_measure.code,
        stock_status: (m) => m.stock_status,
        is_active: (m) => m.is_active,
      }),
    [items, sortField, sortDir],
  );

  return (
    <div
      className="overflow-hidden rounded-lg border border-border bg-card shadow-card"
      data-testid="inventory-list-table"
    >
      <div className="max-h-[500px] overflow-auto" data-testid="inventory-table-scroll">
          <table className="w-full min-w-[860px] border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10 bg-sky-100">
              <tr className="bg-sky-100 text-xs font-semibold text-foreground">
                <th className="bg-sky-100 px-4 py-3">
                  <SortableTableHeader
                    label="Material Code"
                    active={sortField === 'material_code'}
                    direction={sortDir}
                    onSort={() => handleSort('material_code')}
                  />
                </th>
                <th className="bg-sky-100 px-4 py-3">
                  <SortableTableHeader
                    label="Material Name"
                    active={sortField === 'material_name'}
                    direction={sortDir}
                    onSort={() => handleSort('material_name')}
                  />
                </th>
                <th className="bg-sky-100 px-4 py-3">
                  <SortableTableHeader
                    label="Category"
                    active={sortField === 'category'}
                    direction={sortDir}
                    onSort={() => handleSort('category')}
                  />
                </th>
                <th className="bg-sky-100 px-4 py-3">
                  <SortableTableHeader
                    label="Qty"
                    active={sortField === 'on_hand_quantity'}
                    direction={sortDir}
                    onSort={() => handleSort('on_hand_quantity')}
                  />
                </th>
                <th className="bg-sky-100 px-4 py-3">
                  <SortableTableHeader
                    label="Unit"
                    active={sortField === 'unit'}
                    direction={sortDir}
                    onSort={() => handleSort('unit')}
                  />
                </th>
                <th className="bg-sky-100 px-4 py-3">
                  <SortableTableHeader
                    label="Stock Status"
                    active={sortField === 'stock_status'}
                    direction={sortDir}
                    onSort={() => handleSort('stock_status')}
                  />
                </th>
                <th className="bg-sky-100 px-4 py-3">Indicators</th>
                <th className="bg-sky-100 px-4 py-3">
                  <SortableTableHeader
                    label="Status"
                    active={sortField === 'is_active'}
                    direction={sortDir}
                    onSort={() => handleSort('is_active')}
                  />
                </th>
                {showActions && <th className="bg-sky-100 px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sortedItems.map((mat) => (
            <tr
              key={mat.id}
              onClick={() => onOpenMaterial(mat.id)}
              data-testid={`material-row-${mat.material_code}`}
              className="cursor-pointer transition-colors hover:bg-muted/40"
            >
              <td className="px-4 py-3 font-mono text-xs font-semibold tabular-nums text-primary">
                <Link
                  to={`/inventory/${encodeURIComponent(mat.material_code)}`}
                  onClick={(e) => e.stopPropagation()}
                  className="hover:underline"
                >
                  {mat.material_code}
                </Link>
              </td>
              <td className="px-4 py-3 font-medium text-foreground">{mat.material_name}</td>
              <td className="px-4 py-3 text-xs text-foreground">{mat.category.name}</td>
              <td
                className="px-4 py-3 font-mono text-xs font-semibold tabular-nums text-foreground"
                data-testid={`material-qty-${mat.material_code}`}
              >
                {formatQuantity(mat.on_hand_quantity, mat.unit_of_measure.decimal_precision)}
              </td>
              <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                {mat.unit_of_measure.code}
              </td>
              <td className="px-4 py-3">
                <StockStatusBadge status={mat.stock_status} />
              </td>
              <td className="px-4 py-3">
                <div className="flex items-center gap-1.5">
                  {mat.is_critical && (
                    <span
                      title="Critical Material"
                      data-testid={`badge-critical-${mat.material_code}`}
                      className="inline-flex items-center gap-1 rounded-md border border-warning/30 bg-warning/10 px-1.5 py-0.5 text-[11px] font-medium text-warning"
                    >
                      <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                      Critical
                    </span>
                  )}
                  {mat.is_hazardous && (
                    <span
                      title="Hazardous Material"
                      data-testid={`badge-hazardous-${mat.material_code}`}
                      className="inline-flex items-center gap-1 rounded-md border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-[11px] font-medium text-destructive"
                    >
                      <Flame className="h-3 w-3" aria-hidden="true" />
                      Hazardous
                    </span>
                  )}
                  {!mat.is_critical && !mat.is_hazardous && (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </div>
              </td>
              <td className="px-4 py-3">
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    mat.is_active
                      ? 'border-success/30 bg-success/10 text-success'
                      : 'border-border bg-muted text-muted-foreground'
                  }`}
                >
                  {mat.is_active ? 'Active' : 'Inactive'}
                </span>
              </td>
              {showActions && (
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end gap-1">
                    {canEdit && (
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-primary hover:bg-primary/10"
                        aria-label={`Edit ${mat.material_name}`}
                        data-testid={`edit-material-${mat.material_code}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditMaterial?.(mat);
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-destructive hover:bg-destructive/10"
                        aria-label={`Delete ${mat.material_name}`}
                        data-testid={`delete-material-${mat.material_code}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteMaterial?.(mat);
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
          </table>
      </div>
      {page && pageSize && onPageChange && onPageSizeChange ? (
        <InventoryPaginationBar
          page={page}
          pageSize={pageSize}
          total={total ?? items.length}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
        />
      ) : null}
    </div>
  );
};

export const MaterialCategoryView: React.FC<MaterialCatalogueViewProps> = ({
  items,
  onOpenMaterial,
}) => {
  const grouped = useMemo(() => {
    const map = new Map<string, { categoryName: string; materials: MaterialListItem[] }>();
    for (const item of items) {
      const existing = map.get(item.category.id);
      if (existing) {
        existing.materials.push(item);
      } else {
        map.set(item.category.id, {
          categoryName: item.category.name,
          materials: [item],
        });
      }
    }
    return Array.from(map.entries()).sort((a, b) =>
      a[1].categoryName.localeCompare(b[1].categoryName)
    );
  }, [items]);

  return (
    <div className="space-y-4" data-testid="inventory-category-view">
      {grouped.map(([catId, group]) => (
        <div
          key={catId}
          className="rounded-lg border border-border bg-card shadow-card"
          data-testid={`category-group-${group.categoryName}`}
        >
          <div className="flex items-center justify-between border-b border-border bg-muted/30 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <FolderOpen className="h-4 w-4 text-primary" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-foreground">{group.categoryName}</h3>
            </div>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {group.materials.length} material{group.materials.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2 xl:grid-cols-3">
            {group.materials.map((mat) => (
              <button
                key={mat.id}
                type="button"
                onClick={() => onOpenMaterial(mat.id)}
                className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-background p-3.5 text-left transition-all hover:border-primary/40 hover:shadow-card-hover"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-semibold tabular-nums text-primary">
                      {mat.material_code}
                    </div>
                    <div className="truncate text-sm font-semibold text-foreground">
                      {mat.material_name}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {MATERIAL_TYPE_LABELS[mat.material_type]} ·{' '}
                      {INVENTORY_TYPE_LABELS[mat.inventory_type]}
                    </div>
                  </div>
                  <StockStatusBadge status={mat.stock_status} />
                </div>

                <div className="flex items-center justify-between border-t border-border/60 pt-2.5 text-xs">
                  <div className="font-mono font-semibold tabular-nums text-foreground">
                    {formatQuantity(mat.on_hand_quantity, mat.unit_of_measure.decimal_precision)}{' '}
                    <span className="font-normal text-muted-foreground">
                      {mat.unit_of_measure.code}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {mat.is_critical && (
                      <span className="rounded bg-warning/10 px-1.5 py-0.5 text-[10px] font-medium text-warning">
                        Critical
                      </span>
                    )}
                    {mat.is_hazardous && (
                      <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive">
                        Hazardous
                      </span>
                    )}
                    {!mat.is_active && (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        Inactive
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

export interface InventoryPaginationBarProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

export const InventoryPaginationBar: React.FC<InventoryPaginationBarProps> = ({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}) => {
  return (
    <TablePagination
      page={page}
      pageSize={pageSize}
      total={total}
      onPageChange={onPageChange}
      onPageSizeChange={onPageSizeChange}
      selectAriaLabel="Rows per page"
      containerClassName="flex items-center justify-between border-t border-border px-4 py-3"
      containerTestId="inventory-pagination-bar"
      selectTestId="inventory-page-size-select"
      pageLabelTestId="inventory-page-indicator"
      prevTestId="inventory-prev-page-btn"
      nextTestId="inventory-next-page-btn"
    />
  );
};

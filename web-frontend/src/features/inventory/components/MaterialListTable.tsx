/**
 * Tabular Material catalogue view and Category-grouped alternate view + server pagination bar.
 */

import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Flame,
  FolderOpen,
  ShieldAlert,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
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
}

export const MaterialListTable: React.FC<MaterialCatalogueViewProps> = ({
  items,
  onOpenMaterial,
}) => {
  return (
    <div
      className="overflow-x-auto rounded-lg border border-border bg-card shadow-card"
      data-testid="inventory-list-table"
    >
      <table className="w-full min-w-[960px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/40 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <th className="px-4 py-3">Material Code</th>
            <th className="px-4 py-3">Material Name</th>
            <th className="px-4 py-3">Material Type</th>
            <th className="px-4 py-3">Inventory Type</th>
            <th className="px-4 py-3">Category</th>
            <th className="px-4 py-3 text-right">On-Hand</th>
            <th className="px-4 py-3">Unit</th>
            <th className="px-4 py-3">Stock Status</th>
            <th className="px-4 py-3">Indicators</th>
            <th className="px-4 py-3">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {items.map((mat) => (
            <tr
              key={mat.id}
              onClick={() => onOpenMaterial(mat.id)}
              data-testid={`material-row-${mat.material_code}`}
              className="cursor-pointer transition-colors hover:bg-muted/40"
            >
              <td className="px-4 py-3 font-mono text-xs font-semibold tabular-nums text-primary">
                <Link
                  to={`/inventory/${mat.id}`}
                  onClick={(e) => e.stopPropagation()}
                  className="hover:underline"
                >
                  {mat.material_code}
                </Link>
              </td>
              <td className="px-4 py-3 font-medium text-foreground">{mat.material_name}</td>
              <td className="px-4 py-3 text-xs text-muted-foreground">
                {MATERIAL_TYPE_LABELS[mat.material_type]}
              </td>
              <td className="px-4 py-3 text-xs text-muted-foreground">
                {INVENTORY_TYPE_LABELS[mat.inventory_type]}
              </td>
              <td className="px-4 py-3 text-xs text-foreground">{mat.category.name}</td>
              <td className="px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-foreground">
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
            </tr>
          ))}
        </tbody>
      </table>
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
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  return (
    <div
      className="flex flex-col items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2.5 text-xs text-muted-foreground sm:flex-row"
      data-testid="inventory-pagination-bar"
    >
      <div className="font-mono tabular-nums">
        Showing {start}–{end} of {total.toLocaleString()} materials
      </div>

      <div className="flex items-center gap-3">
        <label className="flex items-center gap-1.5">
          <span>Rows:</span>
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            aria-label="Rows per page"
            data-testid="inventory-page-size-select"
            className="h-8 rounded-md border border-input bg-background px-2 font-mono text-xs text-foreground"
          >
            {[10, 25, 50, 100].map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            aria-label="Previous page"
            data-testid="inventory-prev-page-btn"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <span className="px-2 font-mono tabular-nums text-foreground" data-testid="inventory-page-indicator">
            Page {page} / {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            aria-label="Next page"
            data-testid="inventory-next-page-btn"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
};

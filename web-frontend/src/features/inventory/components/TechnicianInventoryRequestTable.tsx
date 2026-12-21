/**
 * Technician tool request table matching the inventory request catalogue layout.
 */

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import {
  SortableTableHeader,
  sortTableItems,
  type SortDirection,
} from '@/components/ui/TablePagination';
import { InventoryPaginationBar } from '@/features/inventory/components/MaterialListTable';
import {
  MATERIAL_TYPE_LABELS,
  formatQuantity,
} from '@/features/inventory/utils/inventory.utils';
import type { MaterialListItem } from '@/features/inventory/types/inventory.types';

export interface TechnicianInventoryRequestTableProps {
  items: MaterialListItem[];
  page: number;
  pageSize: number;
  total: number;
  pendingMaterialIds: Set<string>;
  onRequest: (material: MaterialListItem) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

function availableQuantity(material: MaterialListItem): number {
  const qty = Number(material.on_hand_quantity);
  return Number.isFinite(qty) ? qty : 0;
}

export function TechnicianInventoryRequestTable({
  items,
  page,
  pageSize,
  total,
  pendingMaterialIds,
  onRequest,
  onPageChange,
  onPageSizeChange,
}: TechnicianInventoryRequestTableProps) {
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
        material_name: (m) => m.material_name,
        dimensions: (m) => m.dimensions,
        material_code: (m) => m.material_code,
        category: (m) => m.category.name,
        on_hand_quantity: (m) => Number(m.on_hand_quantity),
        material_type: (m) => MATERIAL_TYPE_LABELS[m.material_type],
      }),
    [items, sortField, sortDir]
  );

  return (
    <div
      className="overflow-hidden rounded-lg border border-border bg-card shadow-card"
      data-testid="technician-inventory-request-table"
    >
      <div className="max-h-[500px] overflow-auto" data-testid="technician-inventory-table-scroll">
        <table className="w-full min-w-[860px] border-collapse text-left text-sm">
          <thead className="sticky top-0 z-10 bg-sky-100">
            <tr className="bg-sky-100 text-xs font-semibold text-foreground">
              <th className="bg-sky-100 px-4 py-3">Sl No</th>
              <th className="bg-sky-100 px-4 py-3">
                <SortableTableHeader
                  label="Item Description"
                  active={sortField === 'material_name'}
                  direction={sortDir}
                  onSort={() => handleSort('material_name')}
                />
              </th>
              <th className="bg-sky-100 px-4 py-3">
                <SortableTableHeader
                  label="Range / Size"
                  active={sortField === 'dimensions'}
                  direction={sortDir}
                  onSort={() => handleSort('dimensions')}
                />
              </th>
              <th className="bg-sky-100 px-4 py-3">
                <SortableTableHeader
                  label="ID Code"
                  active={sortField === 'material_code'}
                  direction={sortDir}
                  onSort={() => handleSort('material_code')}
                />
              </th>
              <th className="bg-sky-100 px-4 py-3">
                <SortableTableHeader
                  label="Make"
                  active={sortField === 'category'}
                  direction={sortDir}
                  onSort={() => handleSort('category')}
                />
              </th>
              <th className="bg-sky-100 px-4 py-3">
                <SortableTableHeader
                  label="Available"
                  active={sortField === 'on_hand_quantity'}
                  direction={sortDir}
                  onSort={() => handleSort('on_hand_quantity')}
                />
              </th>
              <th className="bg-sky-100 px-4 py-3">
                <SortableTableHeader
                  label="Type"
                  active={sortField === 'material_type'}
                  direction={sortDir}
                  onSort={() => handleSort('material_type')}
                />
              </th>
              <th className="bg-sky-100 px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {sortedItems.map((material, index) => {
              const available = availableQuantity(material);
              const pending = pendingMaterialIds.has(material.id);
              const canRequest = available >= 1 && !pending;
              const typeLabel =
                MATERIAL_TYPE_LABELS[material.material_type]?.toUpperCase() ??
                material.material_type;
              return (
                <tr
                  key={material.id}
                  data-testid={`technician-request-row-${material.material_code}`}
                  className={index % 2 === 1 ? 'bg-muted/40' : 'bg-card'}
                >
                  <td className="px-4 py-3 text-muted-foreground">
                    {(page - 1) * pageSize + index + 1}
                  </td>
                  <td className="px-4 py-3 font-medium text-foreground">{material.material_name}</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {material.dimensions?.trim() ? material.dimensions : '---'}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-foreground">
                    {material.material_code || '---'}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {material.category?.name?.trim() ? material.category.name : '---'}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-foreground">
                    {formatQuantity(material.on_hand_quantity, material.unit_of_measure.decimal_precision)}
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold tracking-wide text-foreground">
                    {typeLabel}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button
                      type="button"
                      variant={canRequest ? 'primary' : 'secondary'}
                      size="sm"
                      disabled={!canRequest}
                      onClick={() => onRequest(material)}
                      data-testid={`request-btn-${material.material_code}`}
                      aria-label={
                        available < 1
                          ? `Request ${material.material_name} unavailable`
                          : pending
                            ? `${material.material_name} request pending`
                            : `Request ${material.material_name}`
                      }
                    >
                      {pending ? 'Pending' : 'Request'}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <InventoryPaginationBar
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
      />
    </div>
  );
}

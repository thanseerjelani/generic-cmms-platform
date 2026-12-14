/**
 * Technician tool request table matching the inventory request catalogue layout.
 */

import { Button } from '@/components/ui/Button';
import {
  MATERIAL_TYPE_LABELS,
  formatQuantity,
} from '@/features/inventory/utils/inventory.utils';
import type { MaterialListItem } from '@/features/inventory/types/inventory.types';

export interface TechnicianInventoryRequestTableProps {
  items: MaterialListItem[];
  page: number;
  pageSize: number;
  pendingMaterialIds: Set<string>;
  onRequest: (material: MaterialListItem) => void;
}

function availableQuantity(material: MaterialListItem): number {
  const qty = Number(material.on_hand_quantity);
  return Number.isFinite(qty) ? qty : 0;
}

export function TechnicianInventoryRequestTable({
  items,
  page,
  pageSize,
  pendingMaterialIds,
  onRequest,
}: TechnicianInventoryRequestTableProps) {
  return (
    <div
      className="overflow-hidden rounded-lg border border-border bg-card shadow-card"
      data-testid="technician-inventory-request-table"
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse text-left text-sm">
          <thead>
            <tr className="bg-sky-100 text-xs font-semibold text-foreground">
              <th className="px-4 py-3">Sl No</th>
              <th className="px-4 py-3">Item Description</th>
              <th className="px-4 py-3">Range / Size</th>
              <th className="px-4 py-3">ID Code</th>
              <th className="px-4 py-3">Make</th>
              <th className="px-4 py-3">Available</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((material, index) => {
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
    </div>
  );
}

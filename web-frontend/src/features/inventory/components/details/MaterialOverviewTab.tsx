/**
 * Overview Tab for Material Details page (Stage I-6).
 */

import React from 'react';
import { Flame, ShieldAlert, Wrench } from 'lucide-react';
import { StockStatusBadge } from '@/features/inventory/components/StockStatusBadge';
import {
  INVENTORY_TYPE_LABELS,
  MATERIAL_TYPE_LABELS,
  formatDateTime,
  formatQuantity,
} from '@/features/inventory/utils/inventory.utils';
import type { MaterialDetail } from '@/features/inventory/types/inventory.types';

export interface MaterialOverviewTabProps {
  material: MaterialDetail;
}

export const MaterialOverviewTab: React.FC<MaterialOverviewTabProps> = ({ material }) => {
  const precision = material.unit_of_measure.decimal_precision;
  const specEntries = material.technical_specifications
    ? Object.entries(material.technical_specifications)
    : [];

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-3" data-testid="material-tab-overview">
      {/* Left 2 columns: Identity, Physical, Supply Chain, Tech Specs */}
      <div className="space-y-5 lg:col-span-2">
        <section className="rounded-lg border border-border bg-card p-5 shadow-card">
          <h3 className="mb-3 border-b border-border pb-2 font-display text-sm font-semibold text-foreground">
            Material Identity &amp; Classification
          </h3>
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Material Code</dt>
              <dd className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
                {material.material_code}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Material Name</dt>
              <dd className="mt-0.5 font-medium text-foreground">{material.material_name}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Inventory Type</dt>
              <dd className="mt-0.5 text-foreground">
                {INVENTORY_TYPE_LABELS[material.inventory_type]}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Material Type</dt>
              <dd className="mt-0.5 text-foreground">
                {MATERIAL_TYPE_LABELS[material.material_type]}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Category</dt>
              <dd className="mt-0.5 text-foreground">{material.category.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Base Unit of Measure</dt>
              <dd className="mt-0.5 font-mono text-foreground">
                {material.unit_of_measure.code} ({material.unit_of_measure.name})
              </dd>
            </div>
            {material.description && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-muted-foreground">Description</dt>
                <dd className="mt-0.5 whitespace-pre-wrap text-foreground">
                  {material.description}
                </dd>
              </div>
            )}
          </dl>
        </section>

        <section className="rounded-lg border border-border bg-card p-5 shadow-card">
          <h3 className="mb-3 border-b border-border pb-2 font-display text-sm font-semibold text-foreground">
            Physical Properties &amp; Supply Chain
          </h3>
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs text-muted-foreground">Weight</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-foreground">
                {material.weight !== null
                  ? `${formatQuantity(material.weight, material.weight_unit.decimal_precision)} ${material.weight_unit.code}`
                  : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Dimensions</dt>
              <dd className="mt-0.5 text-foreground">{material.dimensions ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Lead Time</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-foreground">
                {material.lead_time_days !== null ? `${material.lead_time_days} days` : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Min Order Qty</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-foreground">
                {material.minimum_order_quantity !== null
                  ? `${formatQuantity(material.minimum_order_quantity, precision)} ${material.unit_of_measure.code}`
                  : '—'}
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-lg border border-border bg-card p-5 shadow-card">
          <h3 className="mb-3 border-b border-border pb-2 font-display text-sm font-semibold text-foreground">
            Technical Specifications
          </h3>
          {specEntries.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No technical specifications recorded for this material.
            </p>
          ) : (
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              {specEntries.map(([key, val]) => (
                <div key={key} className="rounded-md border border-border/70 bg-muted/30 px-3 py-2">
                  <dt className="text-xs text-muted-foreground">{key}</dt>
                  <dd className="mt-0.5 font-mono text-xs font-medium text-foreground">
                    {val === null || val === undefined ? '—' : String(val)}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      </div>

      {/* Right column: Stock Summary & Properties */}
      <div className="space-y-5">
        <section className="rounded-lg border border-border bg-card p-5 shadow-card">
          <div className="mb-3 flex items-center justify-between border-b border-border pb-2">
            <h3 className="font-display text-sm font-semibold text-foreground">Global Stock</h3>
            <StockStatusBadge status={material.stock_status} />
          </div>
          <div className="mb-4 rounded-md border border-border bg-muted/40 p-3 text-center">
            <div className="text-xs text-muted-foreground">On-Hand Quantity</div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-foreground">
              {formatQuantity(material.on_hand_quantity, precision)}{' '}
              <span className="text-sm font-normal text-muted-foreground">
                {material.unit_of_measure.code}
              </span>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <dt className="text-muted-foreground">Minimum Stock</dt>
              <dd className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
                {formatQuantity(material.minimum_quantity, precision)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Maximum Stock</dt>
              <dd className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
                {formatQuantity(material.maximum_quantity, precision)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Reorder Point</dt>
              <dd className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
                {formatQuantity(material.reorder_point, precision)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Safety Stock</dt>
              <dd className="mt-0.5 font-mono font-semibold tabular-nums text-foreground">
                {formatQuantity(material.safety_stock, precision)}
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-lg border border-border bg-card p-5 shadow-card">
          <h3 className="mb-3 border-b border-border pb-2 font-display text-sm font-semibold text-foreground">
            Operational Properties
          </h3>
          <div className="flex flex-wrap gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium ${
                material.is_active
                  ? 'border-success/30 bg-success/10 text-success'
                  : 'border-border bg-muted text-muted-foreground'
              }`}
            >
              {material.is_active ? 'Active' : 'Inactive'}
            </span>
            {material.is_critical && (
              <span className="inline-flex items-center gap-1 rounded-md border border-warning/30 bg-warning/10 px-2 py-1 text-xs font-medium text-warning">
                <ShieldAlert className="h-3.5 w-3.5" />
                Critical
              </span>
            )}
            {material.is_repairable && (
              <span className="inline-flex items-center gap-1 rounded-md border border-info/30 bg-info/10 px-2 py-1 text-xs font-medium text-info">
                <Wrench className="h-3.5 w-3.5" />
                Repairable
              </span>
            )}
            {material.is_hazardous && (
              <span className="inline-flex items-center gap-1 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-1 text-xs font-medium text-destructive">
                <Flame className="h-3.5 w-3.5" />
                Hazardous
              </span>
            )}
          </div>
          <div className="mt-4 space-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
            <div>Created: {formatDateTime(material.created_at)}</div>
            <div>Last updated: {formatDateTime(material.updated_at)}</div>
          </div>
        </section>
      </div>
    </div>
  );
};

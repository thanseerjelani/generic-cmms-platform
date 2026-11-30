/**
 * Section 4 Card: Maintenance Information (Scope E).
 * Repository inspection confirmed no Maintenance Type classification master data exists in V1.
 * Per V1.1 specification, no synthetic/invented dropdown values are exposed in this increment.
 */

import React from 'react';
import { Info, Wrench } from 'lucide-react';

export interface MaintenanceInfoCardProps {
  existingMaintenanceType?: string | null;
}

export const MaintenanceInfoCard: React.FC<MaintenanceInfoCardProps> = ({
  existingMaintenanceType,
}) => {
  return (
    <section
      className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card"
      data-testid="card-maintenance-information"
    >
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md border border-border bg-muted/60 text-foreground">
            <Wrench className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="font-display text-base font-bold tracking-tight text-foreground">
            Maintenance Information
          </h2>
        </div>

        <span className="rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-[10px] font-medium uppercase text-muted-foreground">
          Pending Master Taxonomy
        </span>
      </div>

      <div className="flex items-start gap-3 rounded-md border border-border/80 bg-muted/30 p-3.5 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-medium text-foreground">
            Maintenance Type selection is not yet configured in this V1 release
          </p>
          <p className="leading-relaxed">
            No standardized Maintenance Type master classification exists in Work Orders or
            Preventive Maintenance yet. Per V1.1 rules, this selector remains unavailable until an
            authoritative classification source is approved.
          </p>
          {existingMaintenanceType && (
            <p className="pt-1 font-mono text-[11px] text-foreground">
              Existing stored value (preserved): {existingMaintenanceType}
            </p>
          )}
        </div>
      </div>
    </section>
  );
};
